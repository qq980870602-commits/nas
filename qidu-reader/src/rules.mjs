import {isSudugu} from './source-types.mjs';
import {isDahuilang} from './dahuilang.mjs';

export function isSupportedXPath(raw = '') {
  const cleaned = String(raw || '').replace(/^@XPath:/i, '').trim();
  if (!cleaned.startsWith('/')) return false;
  // Allow following-sibling:: and following:: axes; reject other complex axes or unsupported functions
  if (/(?<!following-sibling|following)::|\b(?:ancestor|descendant|preceding|parent|count|position|substring|concat|starts-with)\b/.test(cleaned)) {
    return false;
  }
  return /^\/\/?(?:(?:following-sibling|following)::)?[\w*.-]+(?:\[[^\]]+\])*(?:\/\/?(?:(?:following-sibling|following)::)?[\w*.-]+(?:\[[^\]]+\])*)*(?:(?:\/)?@[\w:-]+|\/text\(\))?$/.test(cleaned);
}

export function splitSafePostJs(raw = '') {
  const text = String(raw || '');
  const idx = text.indexOf('@js:');
  if (idx < 0) return null;
  const baseRule = text.slice(0, idx).trim();
  const jsCode = text.slice(idx + 4).trim();
  // Safely recognize only simple pure-transform patterns (never eval arbitrary JS)
  const isMatchExtract = /^(?:result\s*=\s*)?result\.match\(\/[^/\n]+\/[gimsuy]*\)\[\d+\]\s*;?$/.test(jsCode);
  const isReplaceChain = /^(?:result\s*=\s*)?result(?:\.replace\(\/(?:\\\/|[^/\n])+\/[gimsuy]*\s*,\s*(?:'[^']*'|"[^"]*")\))+\s*;?$/.test(jsCode);
  const isOriginConcat = /^(?:result\s*=\s*)?book\.origin\s*\+\s*result\s*;?(?:\s*result\s*;?)?$/.test(jsCode);
  const isPrefixConcat = /^(?:result\s*=\s*)?['"]https?:\/\/[^'"]+['"]\s*\+\s*result(?:\s*\+\s*['"][^'"]*['"])?\s*;?$/.test(jsCode);
  if (isMatchExtract || isReplaceChain || isOriginConcat || isPrefixConcat) {
    return {baseRule, jsCode};
  }
  return null;
}

export function isSupportedTemplateRule(raw = '') {
  const text = String(raw || '').trim();
  if (!text.includes('{{')) return false;
  if (/<js>|java\./i.test(text)) return false;
  const postJs = splitSafePostJs(text);
  const core = postJs ? postJs.baseRule : text;
  if (/@js:/i.test(core)) return false;
  const tokens = [...core.matchAll(/\{\{([\s\S]*?)\}\}/g)];
  if (!tokens.length) return false;
  return tokens.every(m => {
    const inner = m[1].trim();
    return /^\$[\w.\[\]*-]+$/.test(inner) || /^@@[\s\S]+$/.test(inner) || /^(?:key|page|baseUrl)$/.test(inner);
  });
}

// Reject unsupported dynamic/complex XPath rules instead of silently returning the wrong book.
export function assertRule(rule = '') {
  const text = String(rule || '');
  const safePost = splitSafePostJs(text);
  const checkTarget = safePost ? safePost.baseRule : text;
  if (isSupportedTemplateRule(checkTarget)) return;
  if (/@js:|<js>|java\.|\{\{/.test(checkTarget)) {
    throw new Error('此书源包含尚未兼容的 JS 或动态模板规则');
  }
  if (/^@XPath:|^\/\//i.test(checkTarget.trim())) {
    const core = checkTarget.split('##')[0].trim();
    for (const branch of core.split(/\|\||&&/).map(x => x.trim()).filter(Boolean)) {
      if (/^@XPath:|^\/\//i.test(branch) && !isSupportedXPath(branch)) {
        throw new Error('此书源包含尚未兼容的复杂 XPath 规则');
      }
    }
  }
}

export function jsonValues(input, path) {
  assertRule(path);
  if (!/^\$?(?:\.?[\w-]+|\[\d+\]|\[\*\])*$/.test(path)) throw new Error('暂不支持此 JSONPath 表达式：' + path);
  const parts = path.replace(/^\$\.?/, '').replace(/\[(\d+|\*)\]/g, '.$1').split('.').filter(Boolean);
  return parts.reduce((items, key) => items.flatMap(value => key === '*' ? (Array.isArray(value) ? value : Object.values(value ?? {})) : value?.[key] === undefined ? [] : [value[key]]), [input]);
}

function normalizeSourceItem(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('条目不是有效的书源对象');
  if (typeof s.bookSourceName !== 'string' || !s.bookSourceName.trim() || typeof s.bookSourceUrl !== 'string' || !s.bookSourceUrl.trim()) {
    throw new Error('书源缺少名称或标识');
  }
  if (isSudugu(s) || isDahuilang(s)) return {...s, warnings: []};
  const warnings = [];
  const rawBlob = JSON.stringify({
    searchUrl: s.searchUrl,
    ruleSearch: s.ruleSearch,
    ruleBookInfo: s.ruleBookInfo,
    ruleToc: s.ruleToc,
    ruleContent: s.ruleContent
  });
  if (/Just a moment|人机验证|startBrowserAwait/i.test(rawBlob) || /人机/.test(s.bookSourceGroup || '')) {
    warnings.push('此书源需要网页人机验证，暂不支持');
  }
  const coreFields = {
    ruleSearch: ['bookList', 'name', 'bookUrl'],
    ruleBookInfo: ['tocUrl'],
    ruleToc: ['chapterList', 'chapterName', 'chapterUrl'],
    ruleContent: ['content']
  };
  for (const [group, keys] of Object.entries(coreFields)) {
    for (const key of keys) {
      const rule = s[group]?.[key];
      if (typeof rule === 'string' && rule.trim()) {
        try { assertRule(rule); } catch (e) { warnings.push(e.message); }
      }
    }
  }
  if (typeof s.searchUrl === 'string' && s.searchUrl.trim()) {
    try {
      parseSearchRequest(s, '测试', 1);
    } catch {
      const cleaned = s.searchUrl.replace(/\{\{(?:key|page)\}\}/g, '');
      try { assertRule(cleaned); } catch { warnings.push('搜索地址依赖 JS 或不支持的模板，当前无法搜索'); }
    }
  }
  if (s.jsLib) warnings.push('包含共享 JS 库，当前版本尚未执行');
  if (s.loginUrl || s.loginUi) warnings.push('此书源需要登录，当前版本未实现登录');
  return {...s, warnings: [...new Set(warnings)]};
}

function parseJsonFlexible(raw) {
  const cleaned = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) throw new Error('书源内容为空');
  try {
    return JSON.parse(cleaned);
  } catch (firstErr) {
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      try { return JSON.parse(cleaned.slice(startArr, endArr + 1)); } catch {}
    }
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      try { return JSON.parse(cleaned.slice(startObj, endObj + 1)); } catch {}
    }
    throw firstErr;
  }
}

export function importSources(text) {
  const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  const sources = Array.isArray(parsed) ? parsed : [parsed];
  if (!sources.length) throw new Error('书源列表为空');
  return sources.map(normalizeSourceItem);
}

export function previewImportSources(text, existingSources = []) {
  const parsed = parseJsonFlexible(text);
  const rawList = Array.isArray(parsed) ? parsed : [parsed];
  if (!rawList.length) throw new Error('书源列表为空');

  const existingSet = new Set((existingSources || []).map(x => x.bookSourceUrl));
  const validMap = new Map();
  const invalid = [];

  rawList.forEach((entry, index) => {
    try {
      const source = normalizeSourceItem(entry);
      const status = existingSet.has(source.bookSourceUrl) ? 'update' : 'new';
      const compatibility = (isDahuilang(source) || isSudugu(source))
        ? 'dedicated'
        : (source.warnings?.length ? 'partial' : 'ready');
      validMap.set(source.bookSourceUrl, {source, status, compatibility});
    } catch (e) {
      invalid.push({
        index,
        name: typeof entry?.bookSourceName === 'string' && entry.bookSourceName.trim() ? entry.bookSourceName.trim() : `第 ${index + 1} 条`,
        reason: e.message || '格式无效'
      });
    }
  });

  const items = [...validMap.values()];
  if (!items.length) throw new Error(invalid[0]?.reason || '没有可导入的有效书源');

  const added = items.filter(x => x.status === 'new').length;
  const updated = items.filter(x => x.status === 'update').length;
  return {
    items,
    invalid,
    summary: {
      total: rawList.length,
      valid: items.length,
      added,
      updated,
      skipped: invalid.length
    }
  };
}

function replaceSearchVars(text, source, keyword, page, {jsonValue = false} = {}) {
  const base = String(source?.bookSourceUrl || '').replace(/\/+$/, '');
  const encodedKey = jsonValue ? JSON.stringify(String(keyword)).slice(1, -1) : encodeURIComponent(keyword);
  return String(text || '')
    .replace(/\{\{\s*(?:baseUrl|source\.bookSourceUrl)\s*\}\}/g, base)
    .replace(/\{\{\s*(?:java\.)?encodeURI\(\s*key\s*\)\s*\}\}/g, encodedKey)
    .replace(/\{\{\s*key\s*\}\}/g, encodedKey)
    .replace(/\{\{\s*page\s*\}\}/g, String(page));
}

function parseLooseJson(raw) {
  const text = String(raw || '').trim();
  try { return JSON.parse(text); } catch {}
  // Normalize common Legado relaxed JSON (single quotes, unquoted keys, trailing commas) without eval
  const normalized = text
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/([{,]\s*)([A-Za-z_$][\w$-]*)(\s*:)/g, '$1"$2"$3')
    .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, inner) => JSON.stringify(inner.replace(/\\'/g, "'")));
  return JSON.parse(normalized);
}

export function searchAddress(source, keyword, page = 1) {
  const rule = source.searchUrl;
  if (!rule || /,\s*\{/.test(rule)) throw new Error('当前仅支持 GET 搜索地址');
  const replaced = replaceSearchVars(rule, source, keyword, page);
  assertRule(replaced);
  try { return /^https?:\/\//.test(source.bookSourceUrl) ? new URL(replaced, source.bookSourceUrl).href : new URL(replaced).href; }
  catch { throw new Error('此书源使用自定义标识，搜索规则必须解析出完整 HTTP/HTTPS 地址'); }
}

export function parseSearchRequest(source, keyword, page = 1) {
  const rule = source.searchUrl;
  if (!rule || typeof rule !== 'string') throw new Error('书源缺少搜索地址');
  // Safely extract static POST/GET search patterns written inside simple @js blocks (never eval scripts)
  if (/^@js:|^<js>/i.test(rule.trim())) {
    const baseMatch = /['"](https?:\/\/[^'"\s]+)['"]/.exec(rule);
    const baseUrl = baseMatch?.[1] || (/^https?:\/\//.test(source.bookSourceUrl || '') ? source.bookSourceUrl : '');
    const pathMatch = /['"](\/[^'",\s]+),?['"]/.exec(rule);
    const methodMatch = /['"]?method['"]?\s*:\s*['"](POST|GET)['"]/i.exec(rule);
    const bodyKeyMatch = /['"]?body['"]?\s*:\s*['"]([a-zA-Z0-9_.-]+=)['"]\s*\+/.exec(rule);
    if (baseUrl && pathMatch && methodMatch && bodyKeyMatch) {
      const targetUrl = new URL(pathMatch[1], baseUrl).href;
      return {
        url: targetUrl,
        method: methodMatch[1].toUpperCase(),
        headers: {'Content-Type': 'application/x-www-form-urlencoded', Referer: baseUrl.replace(/\/+$/, '') + '/'},
        body: bodyKeyMatch[1] + encodeURIComponent(keyword)
      };
    }
    const getPathMatch = /['"](\/[^'"\s]*\?[^'"\s]*=)['"]\s*\+\s*(?:(?:java\.)?encodeURI(?:Component)?\(\s*key\s*\)|key)/.exec(rule);
    if (baseUrl && getPathMatch) {
      return {
        url: new URL(getPathMatch[1] + encodeURIComponent(keyword), baseUrl).href,
        method: 'GET',
        headers: {Referer: baseUrl.replace(/\/+$/, '') + '/'},
        body: undefined
      };
    }
  }
  const splitMatch = /^([\s\S]+?),\s*(\{[\s\S]*\})\s*$/.exec(rule.trim());
  if (!splitMatch) {
    return {url: searchAddress(source, keyword, page), method: 'GET', headers: {}, body: undefined};
  }
  const urlPart = replaceSearchVars(splitMatch[1].trim(), source, keyword, page);
  assertRule(urlPart);
  let url;
  try { url = /^https?:\/\//.test(source.bookSourceUrl) ? new URL(urlPart, source.bookSourceUrl).href : new URL(urlPart).href; }
  catch { throw new Error('搜索地址格式无效'); }

  let opts;
  try { opts = parseLooseJson(splitMatch[2]); } catch { throw new Error('搜索请求参数 JSON 无法解析'); }
  const method = String(opts.method || 'GET').toUpperCase();
  if (!['GET', 'POST'].includes(method)) throw new Error('暂不支持此搜索请求方法：' + method);
  const headers = opts.headers && typeof opts.headers === 'object' ? {...opts.headers} : {};
  let body;
  if (opts.body !== undefined && opts.body !== null) {
    const rawBody = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    const isJson = /json/i.test(headers['Content-Type'] || headers['content-type'] || '') || rawBody.trim().startsWith('{');
    body = replaceSearchVars(rawBody, source, keyword, page, {jsonValue: isJson});
    assertRule(body);
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = isJson ? 'application/json' : 'application/x-www-form-urlencoded';
    }
  }
  return {url, method, headers, body};
}

export function splitChapters(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const chapters = []; let chapter = {title: '正文', content: ''};
  for (const line of lines) {
    if (/^\s*(第[\d一二三四五六七八九十百千万零两]+[章回节卷].{0,50}|chapter\s+\d+.*)\s*$/i.test(line)) {
      if (chapter.content.trim()) chapters.push(chapter);
      chapter = {title: line.trim(), content: ''};
    } else chapter.content += line + '\n';
  }
  if (chapter.content.trim() || !chapters.length) chapters.push(chapter);
  return chapters;
}

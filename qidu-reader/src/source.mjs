import {parseDocument} from 'htmlparser2';
import {selectAll} from 'css-select';
import {textContent, getInnerHTML} from 'domutils';
import {assertRule, isSupportedTemplateRule, isSupportedXPath, jsonValues, parseSearchRequest, splitSafePostJs} from './rules.mjs';
import {isDahuilang, dahuilangClient} from './dahuilang.mjs';
import {isSudugu, isShuhaiGe} from './source-types.mjs';
import {suduguClient} from './sudugu.mjs';
import {
  createCloudflareChallengeError,
  extractCssSelectorForWait,
  hasDynamicHtmlRenderer,
  isCloudflareChallengeHtml,
  isOriginWebViewVerified,
  renderDynamicHtml
} from './web-extract.mjs';

const SHUHAIGE_EXPLORE = [
  {title: '全部书库', url: '/book/bookclass.html?page={{page}}', group: '书海阁分类'},
  {title: '玄幻奇幻', url: '/book/bookclass.html?c=1&page={{page}}', group: '书海阁分类'},
  {title: '武侠仙侠', url: '/book/bookclass.html?c=2&page={{page}}', group: '书海阁分类'},
  {title: '都市言情', url: '/book/bookclass.html?c=3&page={{page}}', group: '书海阁分类'},
  {title: '历史军事', url: '/book/bookclass.html?c=4&page={{page}}', group: '书海阁分类'},
  {title: '科幻灵异', url: '/book/bookclass.html?c=5&page={{page}}', group: '书海阁分类'},
  {title: '网游竞技', url: '/book/bookclass.html?c=6&page={{page}}', group: '书海阁分类'},
  {title: '女生频道', url: '/book/bookclass.html?c=7&page={{page}}', group: '书海阁分类'},
  {title: '次元同人', url: '/book/bookclass.html?c=8&page={{page}}', group: '书海阁分类'}
];

function htmlToPlainParagraphs(rawHtml) {
  const cleaned = String(rawHtml || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, '\n\n');
  return textContent(parseDocument(cleaned))
    .split(/\r?\n+/)
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n\n');
}

export function parseExploreEntries(source) {
  if (!source) return [];
  const raw = typeof source.exploreUrl === 'string' ? source.exploreUrl.trim() : '';
  const entries = [];
  const seen = new Set();

  if (raw && !/^<js>|^@js:/i.test(raw)) {
    if (raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        let group = '分类推荐';
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (!item || typeof item.title !== 'string') continue;
            const title = item.title.trim();
            const url = typeof item.url === 'string' ? item.url.trim() : '';
            if (!url) { if (title) group = title; continue; }
            if (/^<js>|^@js:/i.test(url)) continue;
            const key = title + '::' + url;
            if (!seen.has(key)) { seen.add(key); entries.push({title, url, group}); }
          }
        }
      } catch {}
    } else {
      let group = '分类推荐';
      for (const line of raw.split(/\r?\n|&&/)) {
        const clean = line.trim();
        if (!clean) continue;
        const sep = clean.indexOf('::');
        if (sep < 0) continue;
        const title = clean.slice(0, sep).trim();
        const url = clean.slice(sep + 2).trim();
        if (!url) { if (title) group = title; continue; }
        if (/^<js>|^@js:/i.test(url)) continue;
        const key = title + '::' + url;
        if (!seen.has(key)) { seen.add(key); entries.push({title: title || '推荐', url, group}); }
      }
    }
  }

  if (!entries.length && isShuhaiGe(source) && source.ruleSearch?.bookList) {
    return SHUHAIGE_EXPLORE.map(x => ({...x}));
  }
  return entries;
}

export function hasDiscovery(source) {
  if (!source) return false;
  if (isDahuilang(source) || isSudugu(source)) return true;
  if (isShuhaiGe(source) && !!source.ruleSearch?.bookList) return true;
  const hasRule = !!(source.ruleExplore?.bookList || source.ruleSearch?.bookList);
  return hasRule && parseExploreEntries(source).length > 0;
}

const dynamicContentOrigins = new Set();
export function isDynamicContentSource(source) {
  try { return dynamicContentOrigins.has(new URL(source?.bookSourceUrl || '').origin); } catch { return false; }
}

function context(body) {
  try { return {json: JSON.parse(body)}; } catch { return {html: parseDocument(body)}; }
}

function applyRegexParts(items, regexExpr) {
  if (!regexExpr) return items;
  const parts = regexExpr.split('##');
  const pattern = parts[0];
  if (!pattern) return items;
  const replacement = parts[1] ?? '';
  const onlyFirst = parts.length >= 3;
  let re;
  try { re = new RegExp(pattern, onlyFirst ? '' : 'g'); } catch { throw new Error('书源正则规则无效：' + pattern); }
  return items.map(v => String(v ?? '').replace(re, replacement));
}

function ownText(node) {
  return (node?.children || []).filter(c => c.type === 'text').map(c => c.data || '').join('').trim();
}

function textNodes(node) {
  return (node?.children || []).filter(c => c.type === 'text' && (c.data || '').trim()).map(c => c.data.trim()).join('\n');
}

function normalizeSpace(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

function walkDescendants(node, out = []) {
  for (const child of node?.children || []) {
    if (child.type === 'tag') {
      out.push(child);
      walkDescendants(child, out);
    }
  }
  return out;
}

function matchXPathPredicate(nodes, predicate) {
  const p = predicate.trim();
  if (/\s+or\s+/i.test(p)) {
    const branches = p.split(/\s+or\s+/i).map(s => s.trim()).filter(Boolean);
    const hitSet = new Set();
    for (const b of branches) {
      for (const n of matchXPathPredicate(nodes, b)) hitSet.add(n);
    }
    return nodes.filter(n => hitSet.has(n));
  }
  if (/^\d+$/.test(p)) {
    const idx = Number(p) - 1;
    return idx >= 0 && idx < nodes.length ? [nodes[idx]] : [];
  }
  if (p === 'last()') {
    return nodes.length ? [nodes[nodes.length - 1]] : [];
  }
  const attrEq = /^@([\w:-]+)\s*=\s*(['"])([\s\S]*?)\2$/.exec(p);
  if (attrEq) {
    const [, attr, , val] = attrEq;
    return nodes.filter(n => (n.attribs?.[attr] ?? '') === val);
  }
  const attrHas = /^@([\w:-]+)$/.exec(p);
  if (attrHas) {
    return nodes.filter(n => n.attribs && attrHas[1] in n.attribs);
  }
  const attrContains = /^contains\(\s*@([\w:-]+)\s*,\s*(['"])([\s\S]*?)\2\s*\)$/.exec(p);
  if (attrContains) {
    const [, attr, , val] = attrContains;
    return nodes.filter(n => String(n.attribs?.[attr] ?? '').includes(val));
  }
  const normEq = /^normalize-space\(\s*(?:\.|text\(\))\s*\)\s*=\s*(['"])([\s\S]*?)\1$/.exec(p);
  if (normEq) {
    const val = normalizeSpace(normEq[2]);
    return nodes.filter(n => normalizeSpace(textContent(n)) === val);
  }
  const textEq = /^(?:\.|text\(\))\s*=\s*(['"])([\s\S]*?)\1$/.exec(p);
  if (textEq) {
    const val = textEq[2];
    return nodes.filter(n => textContent(n).trim() === val.trim());
  }
  const textContains = /^contains\(\s*(?:\.|text\(\)|normalize-space\(\s*\.\s*\))\s*,\s*(['"])([\s\S]*?)\1\s*\)$/.exec(p);
  if (textContains) {
    const val = textContains[2];
    return nodes.filter(n => normalizeSpace(textContent(n)).includes(val));
  }
  throw new Error('暂不支持此 XPath 条件：' + predicate);
}

function evalXPath(root, rawXPath, list = false) {
  let expr = rawXPath.replace(/^@XPath:/i, '').trim();
  if (!isSupportedXPath(expr)) throw new Error('此书源包含尚未兼容的复杂 XPath 规则');
  let extract = 'text';
  const attrTail = /(?:\/)?@([\w:-]+)$/.exec(expr);
  if (attrTail && !expr.slice(attrTail.index).includes(']')) {
    extract = attrTail[1];
    expr = expr.slice(0, attrTail.index);
  } else if (expr.endsWith('/text()')) {
    extract = 'text';
    expr = expr.slice(0, -7);
  }

  const steps = [];
  let i = 0;
  while (i < expr.length) {
    let deep = false;
    if (expr.startsWith('//', i)) { deep = true; i += 2; }
    else if (expr[i] === '/') { deep = false; i += 1; }
    let tagStart = i;
    while (i < expr.length && expr[i] !== '/' && expr[i] !== '[') i++;
    let axis = 'child';
    let tag = expr.slice(tagStart, i).trim();
    if (/^following-sibling::/i.test(tag)) {
      axis = 'following-sibling';
      tag = tag.slice('following-sibling::'.length);
    } else if (/^following::/i.test(tag)) {
      axis = 'following';
      tag = tag.slice('following::'.length);
    }
    tag = tag.toLowerCase();
    const predicates = [];
    while (i < expr.length && expr[i] === '[') {
      let depth = 0, quote = null, start = i + 1;
      for (; i < expr.length; i++) {
        const ch = expr[i];
        if (quote) { if (ch === quote) quote = null; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '[') depth++;
        else if (ch === ']') { depth--; if (depth === 0) { predicates.push(expr.slice(start, i)); i++; break; } }
      }
    }
    if (tag) steps.push({deep, axis, tag, predicates});
  }

  let nodes = [root];
  for (const step of steps) {
    const nextNodes = [];
    const seen = new Set();
    for (const parent of nodes) {
      let candidates;
      if (step.axis === 'following-sibling') {
        candidates = [];
        let sib = parent.next;
        while (sib) {
          if (sib.type === 'tag') candidates.push(sib);
          sib = sib.next;
        }
      } else if (step.axis === 'following') {
        candidates = [];
        let cur = parent;
        while (cur) {
          let sib = cur.next;
          while (sib) {
            if (sib.type === 'tag') {
              candidates.push(sib);
              walkDescendants(sib, candidates);
            }
            sib = sib.next;
          }
          cur = cur.parent;
        }
      } else {
        candidates = step.deep
          ? walkDescendants(parent)
          : (parent.children || []).filter(c => c.type === 'tag');
      }
      if (step.tag !== '*') candidates = candidates.filter(n => n.name?.toLowerCase() === step.tag);
      for (const pred of step.predicates) candidates = matchXPathPredicate(candidates, pred);
      for (const hit of candidates) {
        if (!seen.has(hit)) { seen.add(hit); nextNodes.push(hit); }
      }
    }
    nodes = nextNodes;
  }

  if (list) return nodes.map(html => ({html}));
  return nodes.map(node => {
    if (extract === 'text') return textContent(node).trim();
    if (extract === 'ownText') return ownText(node);
    if (extract === 'textNodes') return textNodes(node);
    if (extract === 'html') return getInnerHTML(node);
    return node.attribs?.[extract] ?? '';
  });
}

function applySafePostJs(items, jsCode, source) {
  const code = String(jsCode || '').trim();
  const origin = (() => { try { return new URL(source?.bookSourceUrl || '').origin; } catch { return ''; } })();

  const matchExec = /^(?:result\s*=\s*)?result\.match\(\/([^/\n]+)\/([gimsuy]*)\)\[(\d+)\]\s*;?$/.exec(code);
  if (matchExec) {
    const re = new RegExp(matchExec[1], matchExec[2]);
    const groupIdx = Number(matchExec[3]);
    return items.map(v => {
      const m = re.exec(String(v ?? ''));
      return m ? (m[groupIdx] ?? '') : '';
    });
  }

  if (/^(?:result\s*=\s*)?result(?:\.replace\(\/(?:\\\/|[^/\n])+\/[gimsuy]*\s*,\s*(?:'[^']*'|"[^"]*")\))+\s*;?$/.test(code)) {
    const ops = [];
    const stepRe = /\.replace\(\/((?:\\\/|[^/\n])+)\/([gimsuy]*)\s*,\s*(?:'([^']*)'|"([^"]*)")\)/g;
    let m;
    while ((m = stepRe.exec(code)) !== null) {
      ops.push({re: new RegExp(m[1], m[2]), rep: m[3] !== undefined ? m[3] : (m[4] ?? '')});
    }
    return items.map(v => ops.reduce((acc, op) => acc.replace(op.re, op.rep), String(v ?? '')));
  }

  if (/^(?:result\s*=\s*)?book\.origin\s*\+\s*result\s*;?(?:\s*result\s*;?)?$/.test(code)) {
    return items.map(v => {
      const s = String(v ?? '');
      if (!s || /^https?:\/\//i.test(s) || !origin) return s;
      return origin + (s.startsWith('/') ? s : '/' + s);
    });
  }

  const prefixConcat = /^(?:result\s*=\s*)?['"](https?:\/\/[^'"]+)['"]\s*\+\s*result(?:\s*\+\s*['"]([^'"]*)['"])?\s*;?$/.exec(code);
  if (prefixConcat) {
    const pre = prefixConcat[1], suf = prefixConcat[2] || '';
    return items.map(v => (v ? pre + String(v) + suf : ''));
  }

  return items;
}

function applyLegadoSlice(found, spec) {
  if (!spec || !found.length) return found;
  const clean = spec.trim();
  const isExclude = clean.startsWith('!');
  const body = isExclude ? clean.slice(1) : clean;
  const len = found.length;
  const normIdx = n => (n < 0 ? len + n : n);

  // Slice syntax: start:end (supports reverse like -1:0)
  if (body.includes(':')) {
    const [rawA, rawB] = body.split(':');
    let a = rawA === '' ? 0 : normIdx(Number(rawA));
    let b = rawB === '' ? len - 1 : normIdx(Number(rawB));
    if (!Number.isFinite(a) || !Number.isFinite(b)) return found;
    a = Math.max(0, Math.min(len - 1, a));
    b = Math.max(0, Math.min(len - 1, b));
    const indices = [];
    if (a <= b) {
      for (let i = a; i <= b; i++) indices.push(i);
    } else {
      for (let i = a; i >= b; i--) indices.push(i);
    }
    if (isExclude) {
      const skip = new Set(indices);
      return found.filter((_, idx) => !skip.has(idx));
    }
    return indices.map(i => found[i]).filter(Boolean);
  }

  const idx = normIdx(Number(body));
  if (!Number.isFinite(idx)) return found;
  if (isExclude) return found.filter((_, i) => i !== idx);
  return idx >= 0 && idx < len ? [found[idx]] : [];
}

function parseLegadoSelector(rawSelector) {
  let sel = rawSelector.trim();
  let sliceSpec = '';

  // Bracket slice: tag.a[-1:0] or .item[0:5]
  const bracketMatch = /^([\s\S]+?)\[(!?-?\d*(?::-?\d*)?)\]$/.exec(sel);
  if (bracketMatch) {
    sel = bracketMatch[1].trim();
    sliceSpec = bracketMatch[2];
  } else {
    // Exclamation index without dot: tr!0 or tr!-1
    const bangMatch = /^([\s\S]+?)(!-?\d+(?::-?\d*)?)$/.exec(sel);
    if (bangMatch && !bangMatch[1].endsWith('.')) {
      sel = bangMatch[1].trim();
      sliceSpec = bangMatch[2];
    } else {
      // Dot suffix index/slice/exclude: class.x.0, tag.p.!-1, a.0, .face-info span.1:3, p.-1
      const dotMatch = /^([\s\S]+?)\.(!?-?\d+(?::-?\d*)?)$/.exec(sel);
      if (dotMatch) {
        sel = dotMatch[1].trim();
        sliceSpec = dotMatch[2];
      }
    }
  }

  if (/^(class|id|tag)\./.test(sel)) {
    const match = /^(class|id|tag)\.([\w-]+)$/.exec(sel);
    if (!match) throw new Error('暂不支持此阅读专用选择器：' + rawSelector);
    sel = ({class: '.', id: '#', tag: ''})[match[1]] + match[2];
  }
  return {css: sel, sliceSpec};
}

function evalTemplateRule(ctx, rawRule, source) {
  const safePost = splitSafePostJs(rawRule);
  const core = safePost ? safePost.baseRule : rawRule;
  const regexSplit = core.indexOf('##');
  const tmpl = (regexSplit >= 0 ? core.slice(0, regexSplit) : core).trim();
  const regexExpr = regexSplit >= 0 ? core.slice(regexSplit + 2) : '';

  const rendered = tmpl.replace(/\{\{([\s\S]*?)\}\}/g, (_, expr) => {
    const inner = expr.trim();
    if (inner.startsWith('@@')) {
      return String(values(ctx, inner.slice(2).trim(), false, source)[0] ?? '');
    }
    if (inner.startsWith('$') && 'json' in ctx) {
      return String(jsonValues(ctx.json, inner)[0] ?? '');
    }
    if (inner === 'baseUrl') return String(source?.bookSourceUrl || '');
    return '';
  });
  let out = [rendered];
  if (regexExpr) out = applyRegexParts(out, regexExpr);
  if (safePost) out = applySafePostJs(out, safePost.jsCode, source);
  return out;
}

function evalSingleRule(ctx, rawRule, list = false, source = null) {
  if (!rawRule) return [];
  const safePost = splitSafePostJs(rawRule);
  const ruleWithoutJs = safePost ? safePost.baseRule : rawRule;

  if (!list && isSupportedTemplateRule(ruleWithoutJs)) {
    return evalTemplateRule(ctx, rawRule, source);
  }

  const regexSplit = ruleWithoutJs.indexOf('##');
  const rule = (regexSplit >= 0 ? ruleWithoutJs.slice(0, regexSplit) : ruleWithoutJs).trim();
  const regexExpr = regexSplit >= 0 ? ruleWithoutJs.slice(regexSplit + 2) : '';
  if (!rule) return [];
  assertRule(rule);

  let result;
  if ('json' in ctx) {
    const found = jsonValues(ctx.json, rule.replace(/^@Json:/i, ''));
    result = list ? found : applyRegexParts(found, regexExpr);
  } else if (/^@XPath:|^\/\//i.test(rule)) {
    const found = evalXPath(ctx.html, rule, list);
    result = list ? found : applyRegexParts(found, regexExpr);
  } else {
    const trimmedRule = rule.replace(/^@css:/i, '').trim();
    const DIRECT_FIELDS = new Set(['text', 'html', 'ownText', 'textNodes', 'href', 'src', 'title', 'alt', 'content', 'onclick', 'data-original', 'data-src']);
    let parts, field;
    if (trimmedRule.startsWith('@')) {
      parts = [];
      field = trimmedRule.slice(1).trim() || 'text';
    } else if (!list && !trimmedRule.includes('@') && DIRECT_FIELDS.has(trimmedRule)) {
      parts = [];
      field = trimmedRule;
    } else {
      parts = trimmedRule.split('@');
      if (list) {
        field = 'text';
      } else {
        const last = parts[parts.length - 1]?.trim() || '';
        const looksLikeSelector = /^(class|id|tag)\.|[.#\[\s>:]/.test(last);
        field = parts.length > 1 && !looksLikeSelector ? parts.pop() : 'text';
      }
    }
    let nodes = [ctx.html];
    for (const rawPart of parts) {
      const part = rawPart.trim();
      if (!part) continue;
      const {css, sliceSpec} = parseLegadoSelector(part);
      nodes = nodes.flatMap(node => {
        const found = selectAll(css, node);
        return sliceSpec ? applyLegadoSlice(found, sliceSpec) : found;
      });
    }
    if (list) return nodes.map(html => ({html}));
    const extracted = nodes.map(node => {
      if (field === 'text') return textContent(node).trim();
      if (field === 'ownText') return ownText(node);
      if (field === 'textNodes') return textNodes(node);
      if (field === 'html') return getInnerHTML(node);
      return node.attribs?.[field] ?? '';
    });
    result = applyRegexParts(extracted, regexExpr);
  }

  if (!list && safePost) {
    result = applySafePostJs(result, safePost.jsCode, source);
  }
  return result;
}

function values(ctx, rule, list = false, source = null) {
  if (!rule) return [];
  assertRule(rule);
  if (!isSupportedTemplateRule(rule) && rule.includes('||')) {
    for (const branch of rule.split('||').map(x => x.trim()).filter(Boolean)) {
      const found = values(ctx, branch, list, source);
      if (found.length && (list || found.some(v => String(v ?? '').trim()))) return found;
    }
    return [];
  }
  if (!isSupportedTemplateRule(rule) && rule.includes('&&')) {
    return rule.split('&&').map(x => x.trim()).filter(Boolean).flatMap(branch => evalSingleRule(ctx, branch, list, source));
  }
  return evalSingleRule(ctx, rule, list, source);
}

const first = (ctx, rule, source = null) => String(values(ctx, rule, false, source)[0] ?? '');
const safeFirst = (ctx, rule, source = null) => {
  if (!rule) return '';
  try { return first(ctx, rule, source); } catch { return ''; }
};

function stripUrlOptions(rawUrl) {
  const s = String(rawUrl || '').trim();
  const m = /^([\s\S]+?),\s*(\{[\s\S]*\})\s*$/.exec(s);
  if (!m) return {url: s, webView: false};
  return {url: m[1].trim(), webView: /webView['"]?\s*:\s*true/i.test(m[2])};
}

function applyInitContext(ctx, initRule, source) {
  if (!initRule || typeof initRule !== 'string' || !initRule.trim()) return ctx;
  try {
    if ('json' in ctx) {
      const sub = values(ctx, initRule, false, source)[0];
      if (sub && typeof sub === 'object') return {json: sub, finalUrl: ctx.finalUrl};
    } else if ('html' in ctx) {
      const sub = values(ctx, initRule, true, source)[0];
      if (sub?.html) return {html: sub.html, finalUrl: ctx.finalUrl};
    }
  } catch {}
  return ctx;
}

function applyContentReplaceRegex(text, replaceRegex, chapterTitle = '') {
  if (!replaceRegex || typeof replaceRegex !== 'string') return text;
  let out = String(text || '');
  const safeTitle = String(chapterTitle || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const rawLine of replaceRegex.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
    const cleaned = rawLine.replace(/\{\{book\.durChapterTitle\}\}/g, safeTitle);
    if (!cleaned.includes('##')) continue;
    const parts = cleaned.replace(/^##/, '').split('##');
    const pattern = parts[0];
    if (!pattern || /\{\{/.test(pattern)) continue;
    const replacement = parts[1] ?? '';
    try {
      out = out.replace(new RegExp(pattern, 'gm'), replacement);
    } catch {}
  }
  return out.replace(/\n{3,}/g, '\n\n');
}

async function decodeResponseBody(response, source) {
  const contentType = String(response.headers?.get?.('content-type') || '');
  const rawBuf = await response.arrayBuffer();
  const bytes = new Uint8Array(rawBuf);
  const headAscii = Array.from(bytes.slice(0, 1024), b => (b < 128 ? String.fromCharCode(b) : ' ')).join('');
  const isGbk = /charset\s*=\s*['"]?(?:gbk|gb2312|gb18030)/i.test(contentType)
    || /charset\s*=\s*['"]?(?:gbk|gb2312|gb18030)/i.test(headAscii)
    || /['"]?charset['"]?\s*:\s*['"](?:gbk|gb2312|gb18030)['"]/i.test(String(source?.searchUrl || ''));
  if (isGbk) {
    for (const enc of ['gb18030', 'gbk']) {
      try { return new TextDecoder(enc).decode(bytes); } catch {}
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function defaultUserAgentFor(url, source) {
  try {
    const host = new URL(url || source?.bookSourceUrl || '').hostname.toLowerCase();
    if (/^(?:m|wap|mobile)\./.test(host)) return MOBILE_UA;
    if (/^www\./.test(host)) return DESKTOP_UA;
  } catch {}
  return MOBILE_UA;
}

function normalizeRenderedResult(rendered, fallbackUrl) {
  if (!rendered) return null;
  if (typeof rendered === 'string') return {html: rendered, finalUrl: fallbackUrl};
  if (typeof rendered === 'object' && typeof rendered.html === 'string') {
    return {html: rendered.html, finalUrl: rendered.finalUrl || fallbackUrl};
  }
  return null;
}

async function load(url, source, {method = 'GET', headers: extraHeaders = {}, body, waitSelector = '', skipWebView = false} = {}) {
  if (!/^https?:\/\//.test(url)) throw new Error('仅支持 HTTP/HTTPS 地址');

  // If the user has manually completed a web verification challenge for this site in the visible WebView,
  // reuse the native WebView session (which holds the HttpOnly clearance cookie and matching TLS/UA).
  if (!skipWebView && isOriginWebViewVerified(url) && hasDynamicHtmlRenderer()) {
    try {
      const rendered = normalizeRenderedResult(
        await renderDynamicHtml(url, {method, body, headers: extraHeaders, waitSelector, userAgent: ''}),
        url
      );
      if (rendered) {
        if (isCloudflareChallengeHtml(rendered.html)) {
          throw createCloudflareChallengeError(rendered.finalUrl || url, 403);
        }
        const parsed = context(rendered.html);
        parsed.finalUrl = rendered.finalUrl || url;
        return parsed;
      }
    } catch (err) {
      // Only fall back to direct fetch on WebView render timeout; propagate Cloudflare / HTTP errors directly.
      if (!/渲染超时/.test(String(err?.message || ''))) throw err;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    let baseHeaders = {};
    if (typeof source.header === 'string' && source.header.trim()) {
      try { baseHeaders = JSON.parse(source.header); } catch {}
    } else if (source.header && typeof source.header === 'object') {
      baseHeaders = source.header;
    }
    const defaultReferer = (() => {
      try { return new URL(url).origin + '/'; } catch { return ''; }
    })();
    const headers = {
      'User-Agent': defaultUserAgentFor(url, source),
      ...(defaultReferer ? {Referer: defaultReferer} : {}),
      ...baseHeaders,
      ...extraHeaders
    };
    const response = await fetch(url, {method, headers, body, signal: controller.signal});
    if (response.status === 429) throw new Error('站点请求过于频繁（HTTP 429），请稍等几秒再试');
    if (!response.ok) {
      let snippet = '';
      try { snippet = (await response.text()).slice(0, 1600); } catch {}
      if ((response.status === 403 || response.status === 503) && isCloudflareChallengeHtml(snippet)) {
        throw createCloudflareChallengeError(response.url || url, response.status);
      }
      throw new Error('请求失败 HTTP ' + response.status);
    }
    const text = await decodeResponseBody(response, source);
    if (isCloudflareChallengeHtml(text)) {
      throw createCloudflareChallengeError(response.url || url, 403);
    }
    const parsed = context(text);
    parsed.finalUrl = response.url || url;
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

function rows(ctx, rule, source = null) {
  return 'json' in ctx
    ? values(ctx, rule, false, source).flatMap(value => Array.isArray(value) ? value : [value]).map(json => ({json}))
    : values(ctx, rule, true, source);
}

function absolute(value, base) {
  const {url: cleaned} = stripUrlOptions(value);
  if (!cleaned) throw new Error('书源没有解析出链接');
  return new URL(cleaned, base).href;
}

function sameOrigin(nextUrl, baseUrl) {
  try { return new URL(nextUrl).origin === new URL(baseUrl).origin; } catch { return false; }
}

export async function bookInfo(source, book) {
  if (!source) return {...book, wordCount: book.wordCount || String((book.chapters || []).reduce((n, c) => n + (c.content?.length || 0), 0)), originName: '本地导入'};
  if (isSudugu(source)) return suduguClient.bookInfo(source, book);
  if (isDahuilang(source)) return dahuilangClient.bookInfo(source, book);
  const url = book.url || book.originUrl;
  if (!url || !source.ruleBookInfo) return book;
  const rawCtx = await load(url, source), r = source.ruleBookInfo, details = {...book};
  const ctx = applyInitContext(rawCtx, r.init, source);
  for (const [key, rule] of Object.entries({title: r.name, author: r.author, intro: r.intro, coverUrl: r.coverUrl, category: r.kind, wordCount: r.wordCount, latestChapter: r.lastChapter, tocUrl: r.tocUrl})) {
    if (rule) {
      const value = safeFirst(ctx, rule, source);
      if (value) {
        if (key === 'coverUrl' || key === 'tocUrl') {
          try { details[key] = absolute(value, url); } catch {}
        } else if (key === 'intro' && /<(?:p|br|div)\b/i.test(value)) {
          details[key] = htmlToPlainParagraphs(value);
        } else {
          details[key] = value;
        }
      }
    }
  }
  return {...details, infoFetchedAt: Date.now()};
}

export async function search(source, keyword) {
  if (isSudugu(source)) return suduguClient.search(source, keyword);
  if (isDahuilang(source)) return dahuilangClient.search(source, keyword);
  const req = parseSearchRequest(source, keyword);
  let ctx;
  try {
    ctx = await load(req.url, source, req);
  } catch (err) {
    if (/429/.test(String(err?.message || ''))) {
      await new Promise(resolve => setTimeout(resolve, 2500));
      ctx = await load(req.url, source, req);
    } else {
      throw err;
    }
  }
  const r = source.ruleSearch;
  if (!r?.bookList || !r.name || !r.bookUrl) throw new Error('缺少搜索列表、书名或书籍链接规则');
  const baseUrl = ctx.finalUrl || req.url;
  const fallbackAuthorRule = source.ruleExplore?.author || '';
  const list = [];
  const seen = new Set();
  for (const item of rows(ctx, r.bookList, source)) {
    const title = first(item, r.name, source);
    const rawUrl = first(item, r.bookUrl, source);
    if (!title || !rawUrl) continue;
    let url;
    try { url = absolute(rawUrl, baseUrl); } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    let author = safeFirst(item, r.author, source);
    if (!author && 'html' in item) {
      author = safeFirst(item, 'div.btm@ownText', source) || safeFirst(item, fallbackAuthorRule, source);
    }
    list.push({
      title,
      author,
      intro: safeFirst(item, r.intro, source),
      category: safeFirst(item, r.kind, source),
      wordCount: safeFirst(item, r.wordCount, source),
      latestChapter: safeFirst(item, r.lastChapter, source),
      coverUrl: r.coverUrl ? (() => { try { return absolute(safeFirst(item, r.coverUrl, source), baseUrl); } catch { return ''; } })() : '',
      url
    });
  }
  // Some novel sites redirect exact-title searches straight to the book detail page (302)
  if (!list.length && ctx.finalUrl && ctx.finalUrl !== req.url && source.ruleBookInfo?.name) {
    const info = source.ruleBookInfo;
    const infoCtx = applyInitContext(ctx, info.init, source);
    const directTitle = safeFirst(infoCtx, info.name, source);
    if (directTitle) {
      list.push({
        title: directTitle,
        author: safeFirst(infoCtx, info.author, source),
        intro: safeFirst(infoCtx, info.intro, source),
        category: safeFirst(infoCtx, info.kind, source),
        wordCount: safeFirst(infoCtx, info.wordCount, source),
        latestChapter: safeFirst(infoCtx, info.lastChapter, source),
        coverUrl: info.coverUrl ? (() => { try { return absolute(safeFirst(infoCtx, info.coverUrl, source), ctx.finalUrl); } catch { return ''; } })() : '',
        url: ctx.finalUrl
      });
    }
  }
  return list;
}

function extractChaptersFromCtx(ctx, r, pageUrl, source, seenChapters, outChapters) {
  let added = 0;
  const pageSeen = new Set();
  for (const item of rows(ctx, r.chapterList, source)) {
    const title = first(item, r.chapterName, source);
    const rawHref = first(item, r.chapterUrl, source);
    if (!title || !rawHref) continue;
    const {url: cleanHref, webView} = stripUrlOptions(rawHref);
    if (!cleanHref) continue;
    const chapterUrl = absolute(cleanHref, pageUrl);
    if (seenChapters.has(chapterUrl)) {
      // Classic novel pages often put "最新9章" at the top of #list and repeat them in order at the bottom.
      // When the same URL repeats within the SAME page, move the earlier preview entry to its canonical bottom slot.
      if (pageSeen.has(chapterUrl)) {
        const prevIdx = outChapters.findIndex(c => c.url === chapterUrl);
        if (prevIdx >= 0) {
          outChapters.splice(prevIdx, 1);
          outChapters.push(webView ? {title, url: chapterUrl, webView: true} : {title, url: chapterUrl});
        }
      }
      continue;
    }
    seenChapters.add(chapterUrl);
    pageSeen.add(chapterUrl);
    outChapters.push(webView ? {title, url: chapterUrl, webView: true} : {title, url: chapterUrl});
    added++;
  }
  return added;
}

function findFoldedTocLink(ctx, baseUrl) {
  if (!ctx || !('html' in ctx)) return '';
  for (const node of selectAll('a[href]', ctx.html)) {
    const label = normalizeSpace(textContent(node));
    const href = String(node.attribs?.href || '').trim();
    if (!href || href === '#' || /^javascript:/i.test(href)) continue;
    if (/^(?:全部章节|查看全部章节|全部目录|查看全部目录|完整目录|章节目录|点击查看全部目录|展开全部章节)/.test(label)) {
      try {
        const abs = absolute(href, baseUrl);
        if (sameOrigin(abs, baseUrl) && abs !== baseUrl) return abs;
      } catch {}
    }
  }
  return '';
}

function extractFallbackFollowingChapters(ctx, r, pageUrl, source, seenChapters, outChapters) {
  if (!ctx || !('html' in ctx)) return 0;
  const rawList = String(r.chapterList || '');
  const tailMatch = /\/(?:following|following-sibling)::([\s\S]+)$/.exec(rawList);
  if (!tailMatch) return 0;
  const fallbackRule = '//' + tailMatch[1].trim();
  let added = 0;
  try {
    let items = rows(ctx, fallbackRule, source);
    if (!items.length) return 0;

    // Try to locate a heading/section anchor such as "全部章节 / 章节目录 / 正文卷" even if its tag changed
    const allNodes = walkDescendants(ctx.html);
    const nodePos = new Map();
    allNodes.forEach((n, idx) => nodePos.set(n, idx));
    const anchorKeywordMatch = /contains\(\s*(?:text\(\)|\.)\s*,\s*['"]([^'"]+)['"]\s*\)/.exec(rawList);
    const anchorKeyword = anchorKeywordMatch ? anchorKeywordMatch[1].trim() : '';
    let anchorIdx = -1;
    for (let i = 0; i < allNodes.length; i++) {
      const n = allNodes[i];
      if (!/^(?:h[1-6]|div|span|p|dt|section|header|strong|b)$/i.test(n.name || '')) continue;
      if (n.name === 'a') continue;
      const txt = normalizeSpace(textContent(n));
      if (!txt || txt.length > 32) continue;
      if ((anchorKeyword && txt.includes(anchorKeyword)) || /^(?:全部章节|全部目录|章节列表|章节目录|完整目录|正文卷|正文目录)/.test(txt)) {
        anchorIdx = i;
      }
    }
    if (anchorIdx >= 0) {
      const afterAnchor = items.filter(it => (nodePos.get(it?.html) ?? -1) > anchorIdx);
      if (afterAnchor.length >= 3) items = afterAnchor;
    }

    for (const item of items) {
      const title = safeFirst(item, r.chapterName, source);
      const rawHref = safeFirst(item, r.chapterUrl, source);
      if (!title || !rawHref || title.length < 2) continue;
      if (/^(?:开始阅读|立即阅读|继续阅读|加入书架|上一页|下一页|首页|尾页)$/.test(title)) continue;
      const {url: cleanHref, webView} = stripUrlOptions(rawHref);
      if (!cleanHref) continue;
      let chapterUrl;
      try { chapterUrl = absolute(cleanHref, pageUrl); } catch { continue; }
      // If a chapter URL appeared earlier in a top "最新章节" preview list and reappears here in the full ordered list,
      // move it to this later canonical position so the TOC stays in proper reading order (Ch.1 -> latest).
      if (seenChapters.has(chapterUrl)) {
        const prevIdx = outChapters.findIndex(c => c.url === chapterUrl);
        if (prevIdx >= 0) outChapters.splice(prevIdx, 1);
      } else {
        seenChapters.add(chapterUrl);
        added++;
      }
      outChapters.push(webView ? {title, url: chapterUrl, webView: true} : {title, url: chapterUrl});
    }
  } catch {}
  return added;
}

const FALLBACK_CONTENT_SELECTORS = [
  '.readChapterAppendBody',
  '#showReading',
  'article',
  '#content',
  '#chaptercontent',
  '#chapter-content',
  '#booktxt',
  '#nr',
  '#nr1',
  '#txt',
  '#TextContent',
  '.read-content',
  '.chapter-content',
  '.chapter_content',
  '.txtnav',
  '.showtxt',
  '.readArea',
  '.novel-content',
  '.prose',
  '.content'
];

function cleanNodeToParagraphs(node) {
  if (!node) return '';
  const raw = getInnerHTML(node);
  if (!raw) return '';
  const stripped = raw
    .replace(/<(script|style|noscript|nav|header|footer|aside|form|button|h1)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const plain = htmlToPlainParagraphs(stripped);
  if (!plain) return '';
  const compactTotal = plain.replace(/\s+/g, '').length;
  if (!compactTotal) return '';
  // Reject link-heavy navigation/catalog blocks
  const doc = parseDocument(stripped);
  let linkChars = 0;
  for (const a of selectAll('a', doc)) {
    linkChars += normalizeSpace(textContent(a)).replace(/\s+/g, '').length;
  }
  if (linkChars / compactTotal > 0.45) return '';
  return plain;
}

function isLikelyNovelBody(text, minLen = 60) {
  const compact = String(text || '').replace(/\s+/g, '');
  if (compact.length < minLen) return false;
  if (/[，。！？、“”：；]/.test(compact)) return true;
  return compact.length >= 120;
}

function extractFallbackContent(ctx, rawRule, source = null) {
  if (!ctx || !('html' in ctx)) return '';
  const firstBranch = String(rawRule || '').split('||')[0].split('##')[0].trim();

  // Strategy 1: Relax direct-child XPath like "//article/p@text" -> "//article//p@text"
  if (/^@XPath:|^\/\//i.test(firstBranch)) {
    const directChildTail = /^([\s\S]*?[^/])\/([a-zA-Z0-9_]+(?:\[[^\]]+\])?)(@(?:text|textNodes|ownText|html))?$/i.exec(firstBranch);
    if (directChildTail) {
      const relaxed = `${directChildTail[1]}//${directChildTail[2]}${directChildTail[3] || ''}`;
      try {
        const relaxedPart = values(ctx, relaxed, false, source).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
        if (relaxedPart && relaxedPart.replace(/\s+/g, '').length >= 16) return relaxedPart;
      } catch {}
    }

    // Strategy 2: Extract cleaned text from the parent XPath container (e.g. "//article/p@text" -> "//article")
    const containerMatch = /^([\s\S]*?)(?:\/\/?)(?:p|div|span)(?:\[[^\]]+\])?(?:@(?:text|textNodes|ownText|html))?$/i.exec(firstBranch);
    if (containerMatch && containerMatch[1] && /^@XPath:|^\/\//i.test(containerMatch[1])) {
      try {
        const containers = rows(ctx, containerMatch[1], source);
        let bestParent = '';
        for (const c of containers) {
          const text = cleanNodeToParagraphs(c?.html);
          if (text.length > bestParent.length) bestParent = text;
        }
        if (isLikelyNovelBody(bestParent, 20)) return bestParent;
      } catch {}
    }
  }

  // Strategy 3: Semantic novel body container fallback (strict length + punctuation guard so empty JS skeletons still trigger WebView)
  let best = '';
  for (const sel of FALLBACK_CONTENT_SELECTORS) {
    let nodes = [];
    try { nodes = selectAll(sel, ctx.html); } catch { continue; }
    for (const node of nodes) {
      const text = cleanNodeToParagraphs(node);
      if (isLikelyNovelBody(text, 60) && text.length > best.length) best = text;
    }
  }
  if (best) return best;

  try {
    for (const node of selectAll('main', ctx.html)) {
      const text = cleanNodeToParagraphs(node);
      if (isLikelyNovelBody(text, 80) && text.length > best.length) best = text;
    }
  } catch {}
  if (best) return best;

  // Strategy 4: Cluster <p> paragraphs by parent container (handles Tailwind / hashed class names)
  try {
    const groups = new Map();
    for (const p of selectAll('p', ctx.html)) {
      let cur = p.parent;
      let inChrome = false;
      while (cur) {
        if (/^(?:header|footer|nav|aside|form)$/i.test(cur.name || '')) { inChrome = true; break; }
        cur = cur.parent;
      }
      if (inChrome || !p.parent) continue;
      const txt = normalizeSpace(textContent(p));
      if (!txt || txt.length < 4) continue;
      const linkChars = selectAll('a', p).reduce((sum, a) => sum + normalizeSpace(textContent(a)).replace(/\s+/g, '').length, 0);
      if (linkChars / Math.max(1, txt.replace(/\s+/g, '').length) > 0.5) continue;
      const arr = groups.get(p.parent) || [];
      arr.push(txt);
      groups.set(p.parent, arr);
    }
    let bestCluster = '';
    for (const paras of groups.values()) {
      if (paras.length < 3) continue;
      const joined = paras.join('\n\n');
      if (isLikelyNovelBody(joined, 100) && joined.length > bestCluster.length) bestCluster = joined;
    }
    if (bestCluster) return bestCluster;
  } catch {}
  return '';
}

export async function catalog(source, book, {maxPages: maxPagesOverride} = {}) {
  if (isSudugu(source)) return suduguClient.catalog(source, book);
  if (isDahuilang(source)) return dahuilangClient.catalog(source, book);
  let url = book.tocUrl || book.url;
  if (!book.tocUrl && source.ruleBookInfo?.tocUrl) {
    const rawInfoCtx = await load(url, source);
    const infoCtx = applyInitContext(rawInfoCtx, source.ruleBookInfo.init, source);
    const tocLink = first(infoCtx, source.ruleBookInfo.tocUrl, source);
    if (tocLink) url = absolute(tocLink, url);
  }
  const r = source.ruleToc;
  if (!r?.chapterList || !r.chapterName || !r.chapterUrl) throw new Error('目录规则不完整');

  const chapters = [];
  const seenChapters = new Set();
  const seenPages = new Set();
  let pageUrl = url;
  // Cap each paginated TOC batch so huge books (e.g. 7,000+ chapters across 70 pages on book.washai.net)
  // open quickly without tripping HTTP 429, while normal 400-500 chapter books load completely in one pass
  // and longer books automatically continue via nextTocUrl in the background.
  const verifiedOrigin = isOriginWebViewVerified(url);
  const maxPages = Number.isInteger(maxPagesOverride) && maxPagesOverride > 0
    ? maxPagesOverride
    : (verifiedOrigin ? 5 : 10);
  const startedAt = Date.now();
  const timeBudgetMs = verifiedOrigin ? 12000 : 8500;
  let firstCtx = null;
  let firstPageUrl = url;
  let lastFetchedPageUrl = '';
  let pendingNextTocUrl = '';

  while (pageUrl) {
    if (seenPages.has(pageUrl)) break;
    if (seenPages.size >= maxPages) {
      pendingNextTocUrl = pageUrl;
      break;
    }
    if (seenPages.size > 0 && chapters.length > 0 && Date.now() - startedAt > timeBudgetMs) {
      pendingNextTocUrl = pageUrl;
      break;
    }
    if (seenPages.size > 0) await new Promise(resolve => setTimeout(resolve, 180));
    seenPages.add(pageUrl);

    let ctx;
    try {
      ctx = await load(pageUrl, source);
    } catch (err) {
      if (/429/.test(String(err?.message || '')) && chapters.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 1800));
        ctx = await load(pageUrl, source);
      } else if (chapters.length > 0) {
        // Already collected earlier catalog pages: keep them instead of discarding everything on page 2+ failure!
        pendingNextTocUrl = pageUrl;
        break;
      } else {
        throw err;
      }
    }
    const effectiveUrl = ctx.finalUrl || pageUrl;
    if (!firstCtx) { firstCtx = ctx; firstPageUrl = effectiveUrl; }
    lastFetchedPageUrl = effectiveUrl;
    extractChaptersFromCtx(ctx, r, effectiveUrl, source, seenChapters, chapters);

    if (!r.nextTocUrl) break;
    const rawNext = safeFirst(ctx, r.nextTocUrl, source).trim();
    if (!rawNext || rawNext === '#') break;
    let nextUrl;
    try { nextUrl = absolute(rawNext, effectiveUrl); } catch { break; }
    if (!sameOrigin(nextUrl, effectiveUrl) && !sameOrigin(nextUrl, url)) {
      if (chapters.length > 0) break;
      throw new Error('目录分页链接超出当前站点范围');
    }
    if (seenPages.has(nextUrl)) break;
    pageUrl = nextUrl;
  }

  // Fallback 1: If a desktop www. source was redirected to m. or used mobile page, retry www. with Desktop UA
  if (!chapters.length) {
    try {
      const srcHost = new URL(source.bookSourceUrl).hostname;
      const curUrl = new URL(firstPageUrl);
      if (/^www\./i.test(srcHost) && curUrl.hostname !== srcHost) {
        const desktopUrl = `${curUrl.protocol}//${srcHost}${curUrl.pathname}${curUrl.search}`;
        const desktopCtx = await load(desktopUrl, source, {headers: {'User-Agent': DESKTOP_UA}});
        extractChaptersFromCtx(desktopCtx, r, desktopCtx.finalUrl || desktopUrl, source, seenChapters, chapters);
        if (!chapters.length) firstCtx = desktopCtx;
        firstPageUrl = desktopCtx.finalUrl || desktopUrl;
      }
    } catch {}
  }

  // Fallback 2: Follow common "全部章节 / 完整目录" link on mobile detail pages
  if (!chapters.length && firstCtx) {
    const foldedUrl = findFoldedTocLink(firstCtx, firstPageUrl);
    if (foldedUrl) {
      try {
        const foldedCtx = await load(foldedUrl, source);
        const eff = foldedCtx.finalUrl || foldedUrl;
        extractChaptersFromCtx(foldedCtx, r, eff, source, seenChapters, chapters);
        if (!chapters.length) extractFallbackFollowingChapters(foldedCtx, r, eff, source, seenChapters, chapters);
      } catch {}
    }
  }

  // Fallback 3: Relax following:: anchor when heading tag/text differs between mobile & desktop templates
  if (!chapters.length && firstCtx) {
    extractFallbackFollowingChapters(firstCtx, r, firstPageUrl, source, seenChapters, chapters);
  }

  // Fallback 4: Dynamic JS-rendered catalog via native hidden WebView
  if (!chapters.length && hasDynamicHtmlRenderer() && firstCtx && 'html' in firstCtx) {
    try {
      const ua = isOriginWebViewVerified(firstPageUrl) ? '' : (defaultUserAgentFor(firstPageUrl, source) === DESKTOP_UA ? DESKTOP_UA : '');
      const rendered = normalizeRenderedResult(await renderDynamicHtml(firstPageUrl, {userAgent: ua}), firstPageUrl);
      if (rendered && !isCloudflareChallengeHtml(rendered.html)) {
        const dynCtx = context(rendered.html);
        const eff = rendered.finalUrl || firstPageUrl;
        extractChaptersFromCtx(dynCtx, r, eff, source, seenChapters, chapters);
        if (!chapters.length) extractFallbackFollowingChapters(dynCtx, r, eff, source, seenChapters, chapters);
      }
    } catch {}
  }

  if (!chapters.length) throw new Error('目录为空，请检查规则或登录限制');
  if (pendingNextTocUrl) {
    try { Object.defineProperty(chapters, 'nextTocUrl', {value: pendingNextTocUrl, enumerable: false}); } catch {}
  }
  if (lastFetchedPageUrl && (seenPages.size > 1 || !!pendingNextTocUrl)) {
    try { Object.defineProperty(chapters, 'lastTocPageUrl', {value: lastFetchedPageUrl, enumerable: false}); } catch {}
  }
  return chapters;
}

function extractChapterPart(ctx, rawRule, source) {
  let ruleError = null;
  let part = '';
  try {
    part = values(ctx, rawRule, false, source).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
  } catch (err) {
    ruleError = err;
    // Never execute arbitrary JS from a source rule. If the rule has a static CSS/XPath prefix before @js:/<js>, try it safely.
    const staticPrefix = String(rawRule || '').replace(/(?:@js:|<js>)[\s\S]*$/i, '').trim();
    if (staticPrefix && staticPrefix !== String(rawRule || '').trim()) {
      try {
        part = values(ctx, staticPrefix, false, source).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
      } catch {}
    }
  }
  if (!part && isShuhaiGe(source) && ctx && 'html' in ctx) {
    try {
      part = values(ctx, '@css:.readChapterAppendBody > p@text', false, source).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
    } catch {}
    if (!part) {
      try {
        part = values(ctx, '@css:.readChapterAppendBody@html', false, source).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
      } catch {}
    }
    if (!part) {
      try {
        part = values(ctx, '@css:#showReading p@text', false, source).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
      } catch {}
    }
  }
  if (!part) {
    part = extractFallbackContent(ctx, rawRule, source);
  }
  return {part, ruleError};
}

export async function chapterText(source, chapter) {
  if (isSudugu(source)) return suduguClient.chapterText(source, chapter);
  if (isDahuilang(source)) return dahuilangClient.chapterText(source, chapter);
  const r = source.ruleContent;
  if (!r?.content) throw new Error('缺少正文规则');

  const chunks = [];
  const seenPages = new Set();
  const initialStripped = stripUrlOptions(chapter.url);
  let pageUrl = initialStripped.url;
  const forceWebView = !!(chapter.webView || initialStripped.webView);
  const maxPages = 30;
  let origin = '';
  try { origin = new URL(pageUrl).origin; } catch {}
  const waitSelector = extractCssSelectorForWait(r.content)
    || (isShuhaiGe(source) ? '.readChapterAppendBody > p, .readChapterAppendBody, #showReading p' : '');
  let lastRuleError = null;
  let lastCtx = null;

  while (pageUrl) {
    if (seenPages.has(pageUrl)) throw new Error('正文分页出现循环链接');
    if (seenPages.size >= maxPages) throw new Error('正文分页超出最大页数限制');
    if (seenPages.size > 0) await new Promise(resolve => setTimeout(resolve, 220));
    seenPages.add(pageUrl);

    let ctx = null;
    let part = '';
    const verifiedSession = isOriginWebViewVerified(pageUrl);
    const preferDynamic = (forceWebView || verifiedSession || (origin && dynamicContentOrigins.has(origin))) && hasDynamicHtmlRenderer();
    const dynamicUa = verifiedSession ? '' : (defaultUserAgentFor(pageUrl, source) === DESKTOP_UA ? DESKTOP_UA : '');

    let dynamicTimeoutErr = null;
    if (preferDynamic) {
      try {
        const rendered = normalizeRenderedResult(await renderDynamicHtml(pageUrl, {waitSelector, userAgent: dynamicUa}), pageUrl);
        if (rendered) {
          if (isCloudflareChallengeHtml(rendered.html)) {
            throw createCloudflareChallengeError(rendered.finalUrl || pageUrl, 403);
          }
          ctx = context(rendered.html);
          ctx.finalUrl = rendered.finalUrl || pageUrl;
          const extracted = extractChapterPart(ctx, r.content, source);
          part = extracted.part;
          if (extracted.ruleError) lastRuleError = extracted.ruleError;
        }
      } catch (err) {
        if (!/渲染超时/.test(String(err?.message || ''))) throw err;
        dynamicTimeoutErr = err;
      }
    }

    if (!part && (!verifiedSession || dynamicTimeoutErr)) {
      ctx = await load(pageUrl, source, {skipWebView: !!dynamicTimeoutErr});
      const extracted = extractChapterPart(ctx, r.content, source);
      part = extracted.part;
      if (extracted.ruleError) lastRuleError = extracted.ruleError;
    }

    // Fallback to real native WebView rendering when static HTML returns an empty JS skeleton (e.g. book.washai.net)
    if (!part && !preferDynamic && hasDynamicHtmlRenderer() && ctx && 'html' in ctx) {
      const rendered = normalizeRenderedResult(await renderDynamicHtml(pageUrl, {waitSelector, userAgent: dynamicUa}), pageUrl);
      if (rendered) {
        if (isCloudflareChallengeHtml(rendered.html)) {
          throw createCloudflareChallengeError(rendered.finalUrl || pageUrl, 403);
        }
        const dynamicCtx = context(rendered.html);
        dynamicCtx.finalUrl = rendered.finalUrl || pageUrl;
        const extracted = extractChapterPart(dynamicCtx, r.content, source);
        if (extracted.ruleError) lastRuleError = extracted.ruleError;
        if (extracted.part) {
          ctx = dynamicCtx;
          part = extracted.part;
          if (origin) dynamicContentOrigins.add(origin);
        } else {
          ctx = dynamicCtx;
        }
      }
    }

    if (ctx) lastCtx = ctx;
    if (part) chunks.push(part);

    if (!r.nextContentUrl) break;
    const rawNext = safeFirst(ctx, r.nextContentUrl, source).trim();
    if (!rawNext || rawNext === '#') break;
    const {url: cleanNext} = stripUrlOptions(rawNext);
    if (!cleanNext || cleanNext === '#') break;
    let nextUrl;
    try { nextUrl = absolute(cleanNext, pageUrl); } catch { break; }
    if (!sameOrigin(nextUrl, initialStripped.url)) throw new Error('正文分页链接超出当前站点范围');
    if (nextUrl === pageUrl || seenPages.has(nextUrl)) throw new Error('正文分页出现循环链接');
    pageUrl = nextUrl;
  }

  let content = chunks
    .map(chunk => /<(?:p|br|div)\b/i.test(chunk) ? htmlToPlainParagraphs(chunk) : chunk)
    .join('\n\n')
    .trim();
  if (r.replaceRegex) {
    content = applyContentReplaceRegex(content, r.replaceRegex, chapter.title).trim();
  }
  if (!content) {
    if (lastCtx && 'html' in lastCtx && isCloudflareChallengeHtml(lastCtx.html)) {
      throw createCloudflareChallengeError(lastCtx.finalUrl || pageUrl, 403);
    }
    if (isShuhaiGe(source) && lastCtx && 'html' in lastCtx) {
      const vipNode = selectAll('#vipPanel', lastCtx.html)[0];
      const vipCls = String(vipNode?.attribs?.class || '');
      if (vipNode && !/\bis-initially-hidden\b/.test(vipCls)) {
        const vipErr = new Error('本章为书海阁需登录/VIP章节，请点「打开网页验证」登录书海阁账号或「一键换源」');
        try { vipErr.challengeUrl = new URL('/user/login.html', lastCtx.finalUrl || pageUrl).toString(); } catch { vipErr.challengeUrl = lastCtx.finalUrl || pageUrl; }
        throw vipErr;
      }
    }
    if (lastRuleError) throw lastRuleError;
    const emptyErr = new Error('正文为空，请检查登录状态、直连网络或书源规则');
    if (isShuhaiGe(source)) {
      emptyErr.challengeUrl = lastCtx?.finalUrl || pageUrl;
    }
    throw emptyErr;
  }
  return content;
}

function mapBookCards(ctx, rule, baseUrl, source = null) {
  if (!rule?.bookList || !rule.name || !rule.bookUrl) throw new Error('缺少列表、书名或书籍链接规则');
  const seen = new Set();
  const list = [];
  for (const item of rows(ctx, rule.bookList, source)) {
    const title = first(item, rule.name, source);
    const rawUrl = first(item, rule.bookUrl, source);
    if (!title || !rawUrl) continue;
    let url;
    try { url = absolute(rawUrl, baseUrl); } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    list.push({
      title,
      author: safeFirst(item, rule.author, source),
      intro: safeFirst(item, rule.intro, source),
      category: safeFirst(item, rule.kind, source),
      wordCount: safeFirst(item, rule.wordCount, source),
      latestChapter: safeFirst(item, rule.lastChapter, source),
      coverUrl: rule.coverUrl ? (() => { try { return absolute(safeFirst(item, rule.coverUrl, source), baseUrl); } catch { return ''; } })() : '',
      url
    });
  }
  return list;
}

export async function discoveryCategories(source, options = {}) {
  if (isDahuilang(source)) return dahuilangClient.discoveryCategories(source, options);
  if (isSudugu(source)) return suduguClient.discoveryCategories(source, options);
  return parseExploreEntries(source);
}

export async function discover(source, entry, page = 1) {
  if (isDahuilang(source)) return dahuilangClient.discover(source, entry, page);
  if (isSudugu(source)) return suduguClient.discover(source, entry, page);
  if (!entry?.url) throw new Error('缺少发现分类地址');
  const rawUrl = String(entry.url).replace(/\{\{page\}\}/g, String(page));
  if (page > 1 && !String(entry.url).includes('{{page}}')) return [];
  const targetUrl = /^https?:\/\//.test(rawUrl) ? rawUrl : absolute(rawUrl, source.bookSourceUrl);
  const ctx = await load(targetUrl, source);
  const rule = source.ruleExplore?.bookList ? source.ruleExplore : source.ruleSearch;
  return mapBookCards(ctx, rule, targetUrl, source);
}

export async function chapterData(source, chapter) {
  if (isDahuilang(source)) return dahuilangClient.chapterData(source, chapter);
  return {content: await chapterText(source, chapter), communityReviews: [], communityLoaded: true};
}

export async function communityPageRequest(source, url) {
  if (!isDahuilang(source)) throw Error('此书源尚未提供段评接口');
  return dahuilangClient.communityPage(source, url);
}

import {parseDocument} from 'htmlparser2';
import {selectAll} from 'css-select';
import {textContent, getInnerHTML} from 'domutils';
import {assertRule, isSupportedXPath, jsonValues, parseSearchRequest} from './rules.mjs';
import {isDahuilang, dahuilangClient} from './dahuilang.mjs';
import {isSudugu, isShuhaiGe} from './source-types.mjs';
import {suduguClient} from './sudugu.mjs';
import {extractCssSelectorForWait, hasDynamicHtmlRenderer, renderDynamicHtml} from './web-extract.mjs';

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
  const attrTail = /\/@([\w:-]+)$/.exec(expr);
  if (attrTail) {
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
    const tag = expr.slice(tagStart, i).trim().toLowerCase();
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
    if (tag) steps.push({deep, tag, predicates});
  }

  let nodes = [root];
  for (const step of steps) {
    const nextNodes = [];
    const seen = new Set();
    for (const parent of nodes) {
      let candidates = step.deep
        ? walkDescendants(parent)
        : (parent.children || []).filter(c => c.type === 'tag');
      if (step.tag !== '*') candidates = candidates.filter(n => n.name?.toLowerCase() === step.tag);
      for (const pred of step.predicates) candidates = matchXPathPredicate(candidates, pred);
      for (const hit of candidates) {
        if (!seen.has(hit)) { seen.add(hit); nextNodes.push(hit); }
      }
    }
    nodes = nextNodes;
  }

  if (list) return nodes.map(html => ({html}));
  return nodes.map(node => extract === 'text' ? textContent(node).trim() : (node.attribs?.[extract] ?? ''));
}

function evalSingleRule(ctx, rawRule, list = false) {
  if (!rawRule) return [];
  const regexSplit = rawRule.indexOf('##');
  const rule = (regexSplit >= 0 ? rawRule.slice(0, regexSplit) : rawRule).trim();
  const regexExpr = regexSplit >= 0 ? rawRule.slice(regexSplit + 2) : '';
  if (!rule) return [];
  assertRule(rule);

  if ('json' in ctx) {
    const found = jsonValues(ctx.json, rule.replace(/^@Json:/i, ''));
    return list ? found : applyRegexParts(found, regexExpr);
  }

  if (/^@XPath:|^\/\//i.test(rule)) {
    const found = evalXPath(ctx.html, rule, list);
    return list ? found : applyRegexParts(found, regexExpr);
  }

  const trimmedRule = rule.replace(/^@css:/i, '').trim();
  const DIRECT_FIELDS = new Set(['text', 'html', 'ownText', 'textNodes', 'href', 'src', 'title', 'alt', 'content', 'data-original', 'data-src']);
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
      field = parts.length > 1 && !/^(class|id|tag)\./.test(last) ? parts.pop() : 'text';
    }
  }
  let nodes = [ctx.html];
  for (let selector of parts) {
    selector = selector.trim();
    if (!selector) continue;
    let index;
    if (/^(class|id|tag)\./.test(selector)) {
      const match = /^(class|id|tag)\.([\w-]+)(?:\.(-?\d+))?$/.exec(selector);
      if (!match) throw new Error('暂不支持此阅读专用选择器：' + selector);
      selector = ({class: '.', id: '#', tag: ''})[match[1]] + match[2];
      if (match[3] !== undefined) index = Number(match[3]);
    }
    nodes = nodes.flatMap(node => {
      const found = selectAll(selector, node);
      if (index === undefined) return found;
      const selected = found.at(index);
      return selected ? [selected] : [];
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
  return applyRegexParts(extracted, regexExpr);
}

function values(ctx, rule, list = false) {
  if (!rule) return [];
  assertRule(rule);
  if (rule.includes('||')) {
    for (const branch of rule.split('||').map(x => x.trim()).filter(Boolean)) {
      const found = values(ctx, branch, list);
      if (found.length && (list || found.some(v => String(v ?? '').trim()))) return found;
    }
    return [];
  }
  if (rule.includes('&&')) {
    return rule.split('&&').map(x => x.trim()).filter(Boolean).flatMap(branch => evalSingleRule(ctx, branch, list));
  }
  return evalSingleRule(ctx, rule, list);
}

const first = (ctx, rule) => String(values(ctx, rule)[0] ?? '');

async function load(url, source, {method = 'GET', headers: extraHeaders = {}, body} = {}) {
  if (!/^https?:\/\//.test(url)) throw new Error('仅支持 HTTP/HTTPS 地址');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    let baseHeaders = {};
    if (typeof source.header === 'string' && source.header.trim()) {
      try { baseHeaders = JSON.parse(source.header); } catch {}
    } else if (source.header && typeof source.header === 'object') {
      baseHeaders = source.header;
    }
    const headers = {'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36', ...baseHeaders, ...extraHeaders};
    const response = await fetch(url, {method, headers, body, signal: controller.signal});
    if (response.status === 429) throw new Error('站点请求过于频繁（HTTP 429），请稍等几秒再试');
    if (!response.ok) throw new Error('请求失败 HTTP ' + response.status);
    const parsed = context(await response.text());
    parsed.finalUrl = response.url || url;
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

function rows(ctx, rule) {
  return 'json' in ctx
    ? values(ctx, rule).flatMap(value => Array.isArray(value) ? value : [value]).map(json => ({json}))
    : values(ctx, rule, true);
}

function absolute(value, base) {
  if (!value) throw new Error('书源没有解析出链接');
  return new URL(value, base).href;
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
  const ctx = await load(url, source), r = source.ruleBookInfo, details = {...book};
  for (const [key, rule] of Object.entries({title: r.name, author: r.author, intro: r.intro, coverUrl: r.coverUrl, category: r.kind, wordCount: r.wordCount, latestChapter: r.lastChapter})) {
    if (rule) {
      const value = first(ctx, rule);
      if (value) details[key] = key === 'coverUrl' ? absolute(value, url) : value;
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
  for (const item of rows(ctx, r.bookList)) {
    const title = first(item, r.name);
    const rawUrl = first(item, r.bookUrl);
    if (!title || !rawUrl) continue;
    let url;
    try { url = absolute(rawUrl, baseUrl); } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    let author = r.author ? first(item, r.author) : '';
    if (!author && 'html' in item) {
      author = first(item, 'div.btm@ownText') || (fallbackAuthorRule ? first(item, fallbackAuthorRule) : '');
    }
    list.push({
      title,
      author,
      intro: r.intro ? first(item, r.intro) : '',
      category: r.kind ? first(item, r.kind) : '',
      wordCount: r.wordCount ? first(item, r.wordCount) : '',
      latestChapter: r.lastChapter ? first(item, r.lastChapter) : '',
      coverUrl: r.coverUrl ? (() => { try { return absolute(first(item, r.coverUrl), baseUrl); } catch { return ''; } })() : '',
      url
    });
  }
  // Some novel sites redirect exact-title searches straight to the book detail page (302)
  if (!list.length && ctx.finalUrl && ctx.finalUrl !== req.url && source.ruleBookInfo?.name) {
    const info = source.ruleBookInfo;
    const directTitle = first(ctx, info.name);
    if (directTitle) {
      list.push({
        title: directTitle,
        author: info.author ? first(ctx, info.author) : '',
        intro: info.intro ? first(ctx, info.intro) : '',
        category: info.kind ? first(ctx, info.kind) : '',
        wordCount: info.wordCount ? first(ctx, info.wordCount) : '',
        latestChapter: info.lastChapter ? first(ctx, info.lastChapter) : '',
        coverUrl: info.coverUrl ? (() => { try { return absolute(first(ctx, info.coverUrl), ctx.finalUrl); } catch { return ''; } })() : '',
        url: ctx.finalUrl
      });
    }
  }
  return list;
}

export async function catalog(source, book) {
  if (isSudugu(source)) return suduguClient.catalog(source, book);
  if (isDahuilang(source)) return dahuilangClient.catalog(source, book);
  let url = book.url;
  if (source.ruleBookInfo?.tocUrl) {
    const tocLink = first(await load(url, source), source.ruleBookInfo.tocUrl);
    if (tocLink) url = absolute(tocLink, url);
  }
  const r = source.ruleToc;
  if (!r?.chapterList || !r.chapterName || !r.chapterUrl) throw new Error('目录规则不完整');

  const chapters = [];
  const seenChapters = new Set();
  const seenPages = new Set();
  let pageUrl = url;
  const maxPages = 50;

  while (pageUrl) {
    if (seenPages.has(pageUrl)) break;
    if (seenPages.size >= maxPages) break;
    if (seenPages.size > 0) await new Promise(resolve => setTimeout(resolve, 220));
    seenPages.add(pageUrl);

    let ctx;
    try {
      ctx = await load(pageUrl, source);
    } catch (err) {
      if (/429/.test(String(err?.message || ''))) {
        await new Promise(resolve => setTimeout(resolve, 2200));
        ctx = await load(pageUrl, source);
      } else {
        throw err;
      }
    }
    for (const item of rows(ctx, r.chapterList)) {
      const title = first(item, r.chapterName);
      const rawHref = first(item, r.chapterUrl);
      if (!title || !rawHref) continue;
      const chapterUrl = absolute(rawHref, pageUrl);
      if (seenChapters.has(chapterUrl)) continue;
      seenChapters.add(chapterUrl);
      chapters.push({title, url: chapterUrl});
    }

    if (!r.nextTocUrl) break;
    const rawNext = first(ctx, r.nextTocUrl).trim();
    if (!rawNext || rawNext === '#') break;
    let nextUrl;
    try { nextUrl = absolute(rawNext, pageUrl); } catch { break; }
    if (!sameOrigin(nextUrl, url)) throw new Error('目录分页链接超出当前站点范围');
    if (seenPages.has(nextUrl)) break;
    pageUrl = nextUrl;
  }

  if (!chapters.length) throw new Error('目录为空，请检查规则或登录限制');
  return chapters;
}

export async function chapterText(source, chapter) {
  if (isSudugu(source)) return suduguClient.chapterText(source, chapter);
  if (isDahuilang(source)) return dahuilangClient.chapterText(source, chapter);
  const r = source.ruleContent;
  if (!r?.content) throw new Error('缺少正文规则');

  const chunks = [];
  const seenPages = new Set();
  let pageUrl = chapter.url;
  const maxPages = 30;
  let origin = '';
  try { origin = new URL(chapter.url).origin; } catch {}
  const waitSelector = extractCssSelectorForWait(r.content);

  while (pageUrl) {
    if (seenPages.has(pageUrl)) throw new Error('正文分页出现循环链接');
    if (seenPages.size >= maxPages) throw new Error('正文分页超出最大页数限制');
    if (seenPages.size > 0) await new Promise(resolve => setTimeout(resolve, 220));
    seenPages.add(pageUrl);

    let ctx = null;
    let part = '';
    const preferDynamic = origin && dynamicContentOrigins.has(origin) && hasDynamicHtmlRenderer();

    if (preferDynamic) {
      const renderedHtml = await renderDynamicHtml(pageUrl, {waitSelector});
      if (renderedHtml) {
        ctx = context(renderedHtml);
        part = values(ctx, r.content).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
      }
    }

    if (!part) {
      ctx = await load(pageUrl, source);
      part = values(ctx, r.content).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
    }

    // Fallback to real native WebView rendering when static HTML returns an empty JS skeleton (e.g. book.washai.net)
    if (!part && !preferDynamic && hasDynamicHtmlRenderer() && ctx && 'html' in ctx) {
      const renderedHtml = await renderDynamicHtml(pageUrl, {waitSelector});
      if (renderedHtml) {
        const dynamicCtx = context(renderedHtml);
        const dynamicPart = values(dynamicCtx, r.content).map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
        if (dynamicPart) {
          ctx = dynamicCtx;
          part = dynamicPart;
          if (origin) dynamicContentOrigins.add(origin);
        }
      }
    }

    if (part) chunks.push(part);

    if (!r.nextContentUrl) break;
    const rawNext = first(ctx, r.nextContentUrl).trim();
    if (!rawNext || rawNext === '#') break;
    let nextUrl;
    try { nextUrl = absolute(rawNext, pageUrl); } catch { break; }
    if (!sameOrigin(nextUrl, chapter.url)) throw new Error('正文分页链接超出当前站点范围');
    if (nextUrl === pageUrl || seenPages.has(nextUrl)) throw new Error('正文分页出现循环链接');
    pageUrl = nextUrl;
  }

  const content = chunks
    .map(chunk => /<(?:p|br|div)\b/i.test(chunk) ? htmlToPlainParagraphs(chunk) : chunk)
    .join('\n\n')
    .trim();
  if (!content) throw new Error('正文为空，请检查书源规则');
  return content;
}

function mapBookCards(ctx, rule, baseUrl) {
  if (!rule?.bookList || !rule.name || !rule.bookUrl) throw new Error('缺少列表、书名或书籍链接规则');
  const seen = new Set();
  const list = [];
  for (const item of rows(ctx, rule.bookList)) {
    const title = first(item, rule.name);
    const rawUrl = first(item, rule.bookUrl);
    if (!title || !rawUrl) continue;
    let url;
    try { url = absolute(rawUrl, baseUrl); } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    list.push({
      title,
      author: rule.author ? first(item, rule.author) : '',
      intro: rule.intro ? first(item, rule.intro) : '',
      category: rule.kind ? first(item, rule.kind) : '',
      wordCount: rule.wordCount ? first(item, rule.wordCount) : '',
      latestChapter: rule.lastChapter ? first(item, rule.lastChapter) : '',
      coverUrl: rule.coverUrl ? (() => { try { return absolute(first(item, rule.coverUrl), baseUrl); } catch { return ''; } })() : '',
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
  return mapBookCards(ctx, rule, targetUrl);
}

export async function chapterData(source, chapter) {
  if (isDahuilang(source)) return dahuilangClient.chapterData(source, chapter);
  return {content: await chapterText(source, chapter), communityReviews: [], communityLoaded: true};
}

export async function communityPageRequest(source, url) {
  if (!isDahuilang(source)) throw Error('此书源尚未提供段评接口');
  return dahuilangClient.communityPage(source, url);
}

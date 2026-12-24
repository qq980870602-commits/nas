// Lightweight queue & bridge for rendering JS-driven or user-verified book pages in a real native WebView.

let renderer = null;
const verifiedSiteRoots = new Set();

export function configureDynamicHtmlRenderer(fn) {
  renderer = typeof fn === 'function' ? fn : null;
}

export function hasDynamicHtmlRenderer() {
  return typeof renderer === 'function';
}

export async function renderDynamicHtml(url, options = {}) {
  if (!renderer) return null;
  return renderer(url, options);
}

export function isCloudflareChallengeHtml(html = '') {
  const s = String(html || '');
  if (!s) return false;
  if (/challenges\.cloudflare\.com|cf_chl_opt|cf-challenge|cf-turnstile|Checking your browser before accessing/i.test(s)) {
    return true;
  }
  if (/<title[^>]*>\s*(?:Just a moment|Attention Required!?\s*\|\s*Cloudflare|请稍候)[\s\S]*?<\/title>/i.test(s)) {
    return true;
  }
  // Recognize rendered in-page slider/guard challenge modals (e.g. book.washai.net front-guard-overlay)
  if (/class=["'][^"']*front-guard-overlay|id=["']frontGuardTitle["']|data-front-guard-canvas|浏览器验证未完成|请完成安全验证后重试/i.test(s)) {
    return true;
  }
  return false;
}

export function createCloudflareChallengeError(url = '', status = 403) {
  const err = new Error(
    `该站点触发了 Cloudflare 人机验证或站内安全验证（HTTP ${status}），请点击「打开网页验证」在页面中手动完成验证后重试`
  );
  err.code = 'CLOUDFLARE_CHALLENGE';
  err.challengeUrl = String(url || '');
  err.status = status;
  return err;
}

export function isCloudflareChallengeError(err) {
  return !!(err && (err.code === 'CLOUDFLARE_CHALLENGE' || /Cloudflare 人机验证|人机\/安全验证/.test(String(err.message || ''))));
}

const TRUSTED_AUTH_ROOTS = new Set([
  'cloudflare.com', 'cloudflareinsights.com', 'hcaptcha.com',
  'recaptcha.net', 'google.com', 'gstatic.com', 'geetest.com',
  'github.com', 'qq.com'
]);

// Prevent third-party popup/ad redirect domains (such as 2.s9191hu.cc) from hijacking the WebView main frame
// while keeping same-site navigation and legitimate verification/login providers working smoothly.
export function isAllowedSiteNavigationUrl(targetUrl = '', baseUrl = '', {isTopFrame = true} = {}) {
  const raw = String(targetUrl || '').trim();
  if (!raw) return false;
  if (/^(?:about:|blob:|data:)/i.test(raw)) return true;
  if (!/^https?:\/\//i.test(raw)) return false;
  if (isTopFrame === false) return true;
  const baseRoot = siteRootForUrl(baseUrl);
  const targetRoot = siteRootForUrl(raw);
  if (!baseRoot || !targetRoot) return true;
  if (targetRoot === baseRoot) return true;
  if (TRUSTED_AUTH_ROOTS.has(targetRoot)) return true;
  return false;
}

const MULTI_PART_TLDS = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
  'co.uk', 'org.uk', 'co.jp', 'com.tw', 'com.hk', 'com.au'
]);

export function siteRootForUrl(rawUrl = '') {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (!host || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host === 'localhost') return host;
    const parts = host.split('.').filter(Boolean);
    if (parts.length <= 2) return host;
    const lastTwo = parts.slice(-2).join('.');
    if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  } catch {
    return '';
  }
}

export function markOriginWebViewVerified(rawUrl = '') {
  const root = siteRootForUrl(rawUrl);
  if (root) verifiedSiteRoots.add(root);
  return root;
}

export function isOriginWebViewVerified(rawUrl = '') {
  const root = siteRootForUrl(rawUrl);
  return !!root && verifiedSiteRoots.has(root);
}

export function clearVerifiedWebViewOrigins() {
  verifiedSiteRoots.clear();
}

export function getVerifiedWebViewOrigins() {
  return [...verifiedSiteRoots];
}

export function hydrateVerifiedWebViewOrigins(roots = []) {
  if (!Array.isArray(roots)) return;
  for (const item of roots) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean) verifiedSiteRoots.add(clean);
  }
}

function xpathToWaitCss(raw) {
  let expr = String(raw || '').trim().replace(/^@XPath:/i, '').trim();
  // Strip trailing Legado attribute/text extractor such as @text, @html, @href outside brackets
  expr = expr.replace(/@(?:text|textNodes|ownText|html|all|href|src)$/i, '').trim();
  if (!expr || /(?:following|preceding|ancestor|parent)::/i.test(expr)) return '';
  const parts = [];
  const rawSteps = expr.split(/\/+/).filter(Boolean);
  for (const step of rawSteps) {
    if (step === '.' || step === '..') continue;
    const tagMatch = /^([a-zA-Z0-9_*:-]+)/.exec(step);
    const tag = tagMatch ? tagMatch[1] : '';
    if (!tag) return '';
    let css = tag === '*' ? '' : tag;
    const preds = [];
    const predRe = /\[([^\]]+)\]/g;
    let m;
    while ((m = predRe.exec(step))) preds.push(m[1].trim());
    for (const p of preds) {
      if (/^\d+$|^last\(\)$/i.test(p)) continue;
      const idEq = /^@id\s*=\s*['"]([^'"]+)['"]$/.exec(p);
      if (idEq) { css = '#' + idEq[1]; continue; }
      const clsEq = /^@class\s*=\s*['"]([^'"]+)['"]$/.exec(p);
      if (clsEq) {
        const cls = clsEq[1].trim().split(/\s+/).filter(Boolean).map(c => '.' + c).join('');
        css = (css || '') + cls;
        continue;
      }
      const containsAttr = /^contains\(\s*@(id|class)\s*,\s*['"]([^'"]+)['"]\s*\)$/.exec(p);
      if (containsAttr) {
        css = (css || '*') + `[${containsAttr[1]}*="${containsAttr[2]}"]`;
      }
    }
    if (css) parts.push(css);
  }
  if (!parts.length) return '';
  const exact = parts.join(' ');
  if (parts.length > 1 && /^(?:p|div|span)$/i.test(parts[parts.length - 1])) {
    const parent = parts.slice(0, -1).join(' ');
    return `${exact}, ${parent}`;
  }
  return exact;
}

// Extract a plain CSS selector from a Legado rule like "@css:.readChapterAppendBody > p@text##..." or "//article/p@text"
export function extractCssSelectorForWait(rule = '') {
  const withoutJs = String(rule || '').replace(/(?:@js:|<js>)[\s\S]*$/i, '').trim();
  const firstBranch = withoutJs.split('||')[0].split('&&')[0].split('##')[0].trim();
  if (!firstBranch || /^\$/.test(firstBranch)) return '';
  if (/^@XPath:|^\/\//i.test(firstBranch)) return xpathToWaitCss(firstBranch);
  const cleaned = firstBranch.replace(/^@css:/i, '');
  const parts = cleaned.split('@');
  if (parts.length > 1) parts.pop();
  const rawSel = parts.join(' ').trim();
  if (!rawSel) return '';
  if (/^id\.([^\s.@]+)/.test(rawSel)) return '#' + rawSel.replace(/^id\./, '').split('.')[0];
  if (/^class\.([^\s.@]+)/.test(rawSel)) return '.' + rawSel.replace(/^class\./, '').split('.')[0];
  if (/^tag\./.test(rawSel)) return '';
  return rawSel;
}

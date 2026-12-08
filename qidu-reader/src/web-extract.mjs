// Lightweight queue & bridge for rendering JS-driven book pages in a real native WebView
// when static HTML fetch returns an empty skeleton (e.g. ShuhaiGe / book.washai.net).

let renderer = null;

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
  const firstBranch = String(rule || '').split('||')[0].split('&&')[0].split('##')[0].trim();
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

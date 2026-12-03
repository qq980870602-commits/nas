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

// Extract a plain CSS selector from a Legado rule like "@css:.readChapterAppendBody > p@text##..."
export function extractCssSelectorForWait(rule = '') {
  const firstBranch = String(rule || '').split('||')[0].split('&&')[0].split('##')[0].trim();
  if (!firstBranch || /^@XPath:|^\/\/|^\$/i.test(firstBranch)) return '';
  const cleaned = firstBranch.replace(/^@css:/i, '');
  const parts = cleaned.split('@');
  if (parts.length > 1) parts.pop();
  const selector = parts.join(' ').trim();
  if (!selector || /^(class|id|tag)\./.test(selector)) return '';
  return selector;
}

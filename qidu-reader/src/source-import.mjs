import {importSources, previewImportSources} from './rules.mjs';

export function extractSourceUrl(raw) {
  const input = String(raw || '').trim();
  if (!input) return null;

  // Support Legado / Yuedu deep-link import URLs: legado://import/bookSource?src=...
  const schemeMatch = /(?:legado|yuedu):\/\/[^\s]+/i.exec(input);
  if (schemeMatch) {
    try {
      const parsed = new URL(schemeMatch[0]);
      const src = parsed.searchParams.get('src') || parsed.searchParams.get('url');
      if (src) return extractSourceUrl(src);
    } catch {}
  }

  // Exact URL first
  try {
    const direct = new URL(input);
    if (['https:', 'http:'].includes(direct.protocol) && !direct.username && !direct.password) return direct.href;
    return null;
  } catch {}

  // Extract first http(s) URL embedded in share text
  const embedded = /https?:\/\/[^\s"'<>]+/i.exec(input);
  if (embedded) {
    const candidate = embedded[0].replace(/[),.;，。；）】》]+$/, '');
    try {
      const parsed = new URL(candidate);
      if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) return parsed.href;
    } catch {}
  }
  return null;
}

export function classifyImportInput(raw) {
  const trimmed = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) throw new Error('请输入书源链接或粘贴书源 JSON 内容');
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return {kind: 'json', text: trimmed};
  }
  const url = extractSourceUrl(trimmed);
  if (url) return {kind: 'url', url};
  if (trimmed.includes('"bookSourceUrl"') || trimmed.includes('"bookSourceName"')) {
    return {kind: 'json', text: trimmed};
  }
  throw new Error('未识别出有效的书源链接或 JSON 内容，请检查后重试');
}

export async function downloadSourceText(input, {fetcher = fetch, timeout = 15000, maxBytes = 4 * 1024 * 1024, allowPartial = false} = {}) {
  const normalized = extractSourceUrl(input);
  let url;
  try { url = new URL(normalized || String(input || '').trim()); } catch { throw new Error('请输入完整的书源链接'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('书源链接须为 HTTP 或 HTTPS 地址，且不能包含账号密码');
  }
  const maxMB = Math.round(maxBytes / (1024 * 1024));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetcher(url.href, {signal: controller.signal, headers: {Accept: 'application/json, text/plain, */*'}});
    if (!response.ok) throw new Error('下载书源失败：HTTP ' + response.status);
    if (Number(response.headers.get('content-length')) > maxBytes) {
      throw new Error(`书源文件超过当前 ${maxMB} MB 限制，请拆分后导入`);
    }
    const text = (await response.text()).replace(/^\uFEFF/, '').trim();
    if (!text) throw new Error('服务器返回了空文件');
    if (text.length > maxBytes) throw new Error('书源内容过大，请拆分后导入');
    if (text.startsWith('<')) throw new Error('链接返回的是网页，可能需要登录或验证码；请下载 JSON 文件后导入');
    if (allowPartial) previewImportSources(text);
    else importSources(text);
    return text;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('书源下载超时，请稍后重试或从文件导入');
    if (error instanceof TypeError) throw new Error('无法连接书源地址，请检查网络、HTTPS 证书，或从文件导入');
    if (error instanceof SyntaxError) throw new Error('链接返回的内容不是有效的书源 JSON');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

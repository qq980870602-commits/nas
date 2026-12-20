function isLocalOrLanHost(hostname = '') {
  const h = String(hostname || '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,2})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function isAllowedTtsUrl(urlObj) {
  if (urlObj.username || urlObj.password) return false;
  if (urlObj.protocol === 'https:') return true;
  if (urlObj.protocol === 'http:' && isLocalOrLanHost(urlObj.hostname)) return true;
  return false;
}

function splitLegadoTtsUrl(rawUrl = '') {
  const str = String(rawUrl || '').trim();
  const commaIdx = str.indexOf(',{');
  if (commaIdx > 0) {
    const base = str.slice(0, commaIdx).trim();
    try {
      const opts = JSON.parse(str.slice(commaIdx + 1).trim());
      return {url: base, opts: opts && typeof opts === 'object' ? opts : null};
    } catch {}
  }
  return {url: str, opts: null};
}

function hasTextPlaceholder(str = '') {
  return /\{\{\s*(?:text|speakText|java\.encodeURI\(\s*speakText\s*\))\s*\}\}/.test(String(str || ''));
}

export function parseTtsSources(text) {
  const input = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
  const list = Array.isArray(input) ? input : input.sources || [input];
  if (!list.length || list.length > 50) throw Error('每次导入 1～50 个朗读源');
  return list.map(raw => {
    const item = raw && typeof raw === 'object' ? raw : {};
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name) throw Error('朗读源缺少名称');

    const {url: cleanUrl, opts: urlOpts} = splitLegadoTtsUrl(item.url);
    const url = new URL(cleanUrl);
    if (!isAllowedTtsUrl(url)) {
      throw Error('朗读接口必须为 HTTPS 地址，或本机/局域网 HTTP 地址（不含账号密码）');
    }

    const method = (item.method || urlOpts?.method || 'GET').toUpperCase();
    if (!['GET', 'POST'].includes(method)) throw Error('朗读接口仅支持 GET / POST');

    const body = item.body !== undefined ? item.body : urlOpts?.body;
    if (body !== undefined && typeof body !== 'string' && (typeof body !== 'object' || body === null)) {
      throw Error('请求体格式错误');
    }

    let headers = {};
    const rawHeaders = item.headers ?? item.header ?? urlOpts?.headers;
    if (typeof rawHeaders === 'string' && rawHeaders.trim()) {
      try { headers = JSON.parse(rawHeaders); } catch { throw Error('请求头 JSON 格式错误'); }
    } else if (rawHeaders && typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) {
      headers = rawHeaders;
    } else if (rawHeaders !== undefined) {
      throw Error('请求头格式不支持');
    }
    if (!Object.values(headers).every(v => typeof v === 'string') || Object.keys(headers).some(k => /cookie|host|content-length/i.test(k))) {
      throw Error('请求头格式不支持');
    }
    if (item.contentType && typeof item.contentType === 'string' && !headers['Content-Type']) {
      headers = {...headers, 'Content-Type': item.contentType};
    }

    const templateBlob = cleanUrl + (method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body || '')) : '');
    if (!hasTextPlaceholder(templateBlob)) {
      throw Error('接口需要 {{text}} 或 {{speakText}} 占位符');
    }

    return {
      id: item.id || 'tts-' + Date.now() + '-' + Math.random().toString(36).slice(2),
      name,
      url: cleanUrl,
      method,
      headers,
      body,
      responseType: item.responseType === 'json' ? 'json' : 'audio',
      audioPath: item.audioPath || 'url',
      voice: typeof item.voice === 'string' ? item.voice : ''
    };
  });
}

function replaceVars(value, vars, encode = false) {
  return String(value).replace(/\{\{\s*(text|speakText|java\.encodeURI\(\s*speakText\s*\)|speakSpeed|rate|voice)\s*\}\}/g, (_, key) => {
    if (/^java\.encodeURI/.test(key)) return encodeURIComponent(vars.text);
    const mapped = key === 'speakText' ? vars.text : key === 'rate' ? vars.speakSpeed : vars[key];
    return encode ? encodeURIComponent(mapped) : String(mapped);
  });
}

export function ttsRequest(source, text, {rate = 1, voice = source.voice || ''} = {}) {
  const vars = {text: String(text || ''), speakSpeed: rate, voice};
  const url = replaceVars(source.url, vars, true);
  const init = {method: source.method || 'GET', headers: {...source.headers}};
  if (init.method === 'POST') {
    if (source.body && typeof source.body === 'object') {
      const visit = value => typeof value === 'string'
        ? replaceVars(value, vars, false)
        : Array.isArray(value)
          ? value.map(visit)
          : value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v)]))
            : value;
      init.body = JSON.stringify(visit(source.body));
      init.headers['Content-Type'] ??= 'application/json';
    } else {
      init.body = replaceVars(source.body || '', vars, false);
    }
  }
  return {url, init};
}

export async function requestTtsAudio(source, text, options = {}, fetcher = fetch) {
  const abort = new AbortController();
  const onAbort = () => abort.abort();
  if (options.signal?.aborted) abort.abort();
  else options.signal?.addEventListener('abort', onAbort, {once: true});
  let expired = false;
  const timer = setTimeout(() => { expired = true; abort.abort(); }, options.timeoutMs ?? 25000);
  try {
    const {url, init} = ttsRequest(source, text, options);
    let response = await fetcher(url, {...init, signal: abort.signal});
    if (!response.ok) throw Error('朗读接口 HTTP ' + response.status);
    if (source.responseType === 'json') {
      const data = await response.json();
      const audio = source.audioPath.split('.').reduce((v, k) => v?.[k], data);
      if (typeof audio !== 'string') throw Error('朗读接口未返回音频地址');
      const target = new URL(audio, url);
      if (!isAllowedTtsUrl(target)) throw Error('音频地址必须为 HTTPS 或本机/局域网 HTTP');
      response = await fetcher(target.href, {signal: abort.signal});
      if (!response.ok) throw Error('音频 HTTP ' + response.status);
    }
    const type = response.headers.get('content-type') || '';
    if (!/audio|octet-stream/i.test(type)) throw Error('接口未返回音频，请检查配置和权限');
    const length = Number(response.headers.get('content-length'));
    if (length > 15 * 1024 * 1024) throw Error('单段音频超过 15MB');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 15 * 1024 * 1024) throw Error('音频为空或超过 15MB');
    return {bytes, mime: type};
  } catch (error) {
    if (expired) throw Error('朗读接口请求超时');
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export function speechSegments(content) {
  const paragraphs = Array.isArray(content)
    ? content
    : String(content || '').split(/\r?\n+/).filter(x => x.trim()).map((text, index) => ({text, index}));
  return paragraphs.flatMap(p => {
    let offset = 0;
    const parts = [];
    const text = String(p?.text || '').trim();
    while (offset < text.length) {
      let end = Math.min(text.length, offset + 400);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) end--;
      parts.push({text: text.slice(offset, end), paragraph: p.index, offset});
      offset = end;
    }
    return parts;
  });
}

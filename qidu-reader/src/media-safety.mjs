export const FONT_MAX_BYTES = 25 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 12 * 1024 * 1024;

export function inferAssetExtension(name = '', mimeType = '', kind = 'image') {
  const cleanName = String(name || '').trim();
  const extMatch = /\.([a-z0-9]+)$/i.exec(cleanName);
  const rawExt = extMatch ? extMatch[1].toLowerCase() : '';
  const mime = String(mimeType || '').toLowerCase();

  if (kind === 'font') {
    if (rawExt === 'ttf' || rawExt === 'otf') return rawExt;
    if (rawExt === 'ttc') return 'ttc';
    if (mime.includes('otf') || mime.includes('opentype')) return 'otf';
    if (mime.includes('ttf') || mime.includes('truetype')) return 'ttf';
    return '';
  }

  if (['png', 'jpg', 'jpeg', 'webp'].includes(rawExt)) return rawExt === 'jpeg' ? 'jpg' : rawExt;
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  return '';
}

export function validateFontHeaderBytes(bytes) {
  if (!bytes || bytes.length < 4) return {ok: false, reason: '字体文件为空或已损坏'};
  const b0 = bytes[0], b1 = bytes[1], b2 = bytes[2], b3 = bytes[3];
  const tag = String.fromCharCode(b0, b1, b2, b3);
  // TrueType: 0x00010000 or 'true' or 'typ1'; OpenType CFF: 'OTTO'
  if ((b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) || tag === 'OTTO' || tag === 'true' || tag === 'typ1') {
    return {ok: true, format: tag === 'OTTO' ? 'otf' : 'ttf'};
  }
  if (tag === 'ttcf') {
    return {ok: false, reason: '暂不支持 .ttc 字体合集，请导入单个 .ttf 或 .otf 字体文件'};
  }
  if (tag === 'wOFF' || tag === 'wOF2') {
    return {ok: false, reason: '暂不支持网页字体（WOFF/WOFF2），请导入 .ttf 或 .otf 字体文件'};
  }
  return {ok: false, reason: '文件不是有效的 TTF / OTF 字体，请重新选择'};
}

export function toSafeFileUri(uri = '') {
  const raw = String(uri || '').trim();
  if (!raw) return '';
  if (/^(?:data:|https?:|file:)/i.test(raw)) {
    try { return encodeURI(decodeURI(raw)); } catch { return raw; }
  }
  if (raw.startsWith('/')) {
    try { return 'file://' + encodeURI(decodeURI(raw)); } catch { return 'file://' + raw; }
  }
  return raw;
}

export function resolveUiFontFamily(settings, fontReady) {
  if (!settings?.uiFont) return null;
  if (!settings?.font?.name) return null;
  return fontReady || null;
}

export function fontMimeFormat(uri = '') {
  const clean = String(uri || '').split(/[?#]/)[0].toLowerCase();
  return clean.endsWith('.otf') ? 'opentype' : 'truetype';
}

export function fontCssFamilyName(font) {
  if (!font?.name) return '';
  const safe = String(font.name).replace(/[^a-zA-Z0-9_-]/g, '');
  return safe ? `QiduFont_${safe}` : 'Imported';
}

export function rebaseDocumentUri(uri = '', documentDirectory = '') {
  const raw = String(uri || '').trim();
  const base = String(documentDirectory || '').trim();
  if (!raw || !base || /^(?:data:|https?:)/i.test(raw)) return raw;
  const normalizedBase = base.endsWith('/') ? base : base + '/';
  if (raw.startsWith(normalizedBase)) return raw;
  const marker = '/Documents/';
  const idx = raw.lastIndexOf(marker);
  if (idx >= 0 && normalizedBase.includes(marker)) {
    const rel = raw.slice(idx + marker.length).replace(/^\/+/, '');
    if (rel && !rel.includes('..')) return normalizedBase + rel;
  }
  return raw;
}

export function relativeAssetPath(uri = '', baseDir = '') {
  const raw = String(uri || '').trim();
  const base = String(baseDir || '').trim();
  if (!raw || !base || /^(?:data:|https?:)/i.test(raw)) return raw;
  const normalizedBase = base.endsWith('/') ? base : base + '/';
  if (raw.startsWith(normalizedBase)) {
    const rel = raw.slice(normalizedBase.length).replace(/^\/+/, '');
    if (rel && !rel.includes('..')) {
      try { return './' + encodeURI(decodeURI(rel)); } catch { return './' + rel; }
    }
  }
  return toSafeFileUri(raw);
}

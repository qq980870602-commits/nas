import {unzipSync, strFromU8} from 'fflate';
import {cleanTheme} from './appearance.mjs';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function isZipBytes(bytes) {
  return bytes instanceof Uint8Array && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function base64ToUint8Array(base64) {
  const clean = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((len * 3) / 4 - padding);
  const lookup = new Uint8Array(128);
  for (let i = 0; i < B64_CHARS.length; i++) lookup[B64_CHARS.charCodeAt(i)] = i;
  let o = 0;
  for (let i = 0; i < len; i += 4) {
    const a = lookup[clean.charCodeAt(i)];
    const b = lookup[clean.charCodeAt(i + 1)];
    const c = clean.charCodeAt(i + 2) === 61 ? 0 : lookup[clean.charCodeAt(i + 2)];
    const d = clean.charCodeAt(i + 3) === 61 ? 0 : lookup[clean.charCodeAt(i + 3)];
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function uint8ArrayToBase64(bytes) {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(n >> 18) & 63]
      + B64_CHARS[(n >> 12) & 63]
      + (i + 1 < len ? B64_CHARS[(n >> 6) & 63] : '=')
      + (i + 2 < len ? B64_CHARS[n & 63] : '=');
  }
  return out;
}

function toHexColor(raw) {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(clean)) return '#' + clean.toUpperCase();
  if (/^[0-9a-f]{8}$/i.test(clean)) return '#' + clean.slice(0, 6).toUpperCase();
  return undefined;
}

function clamp(v, min, max, integer = false) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.max(min, Math.min(max, v));
  return integer ? Math.round(n) : n;
}

function safeEntryPath(name) {
  if (!name || name.includes('..') || name.startsWith('/')) return false;
  return true;
}

export function mapQithemeManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw new Error('主题包缺少有效的 manifest.json');
  const card = manifest.cardBackground || {};
  const bg = manifest.defaultBackground || {};
  const candidate = {};

  const assign = (k, v) => { if (v !== undefined) candidate[k] = v; };
  assign('accent', toHexColor(manifest.accentColorHex));
  assign('appBackground', toHexColor(bg.lightPrimaryColorHex));
  assign('appDarkBackground', toHexColor(bg.darkPrimaryColorHex));
  assign('uiInk', toHexColor(manifest.primaryTextColorHex));
  assign('appDarkInk', toHexColor(manifest.darkPrimaryTextColorHex));

  if (typeof card.isEnabled === 'boolean') candidate.cardEnabled = card.isEnabled;
  assign('cardColor', toHexColor(card.lightBackgroundColorHex));
  assign('darkCardColor', toHexColor(card.darkBackgroundColorHex));
  assign('borderColor', toHexColor(card.lightBorderColorHex));
  if (typeof card.backgroundOpacity === 'number') assign('cardOpacity', clamp(card.backgroundOpacity <= 1 ? card.backgroundOpacity * 100 : card.backgroundOpacity, 0, 100));
  if (typeof card.borderOpacity === 'number') assign('borderOpacity', clamp(card.borderOpacity <= 1 ? card.borderOpacity * 100 : card.borderOpacity, 0, 100));
  if (typeof card.borderWidth === 'number') assign('borderWidth', clamp(card.borderWidth, 0, 4));
  if (typeof card.cornerRadius === 'number') assign('cardRadius', clamp(card.cornerRadius, 0, 40));

  assign('shelfColumns', clamp(manifest.bookshelfGridColumnCount, 2, 6, true));
  assign('shelfSize', clamp(manifest.bookshelfListCardHeight, 90, 180));
  if (typeof manifest.bookshelfShowsTags === 'boolean') candidate.showTags = manifest.bookshelfShowsTags;
  assign('tagColor', toHexColor(manifest.bookshelfTagCustomTextColorHex));
  if (manifest.bookshelfTagTextColorMode) {
    assign('tagMode', ({colorful: '彩色', text: '文字色', custom: '自定义'})[manifest.bookshelfTagTextColorMode]);
  }
  if (manifest.bookshelfHeaderStyle) {
    assign('shelfTop', ({groupSearch: '分组与搜索', search: '仅搜索', minimal: '简洁'})[manifest.bookshelfHeaderStyle]);
  }
  if (typeof manifest.hideTabText === 'boolean') candidate.tabLabels = !manifest.hideTabText;
  if (typeof manifest.forceDefaultCover === 'boolean') candidate.forceDefaultCover = manifest.forceDefaultCover;
  if (typeof manifest.disableGlassEffect === 'boolean') candidate.glass = !manifest.disableGlassEffect;
  if (typeof manifest.glowIntensity === 'number') assign('glow', clamp(manifest.glowIntensity <= 1 ? manifest.glowIntensity * 100 : manifest.glowIntensity, 0, 100));
  if (manifest.readerBottomToolbarStyle) {
    assign('readerStyle', manifest.readerBottomToolbarStyle === 'minimal' ? '极简' : '经典');
  }
  if (typeof manifest.progressBarsFollowAppearance === 'boolean') candidate.progressFollowAppearance = manifest.progressBarsFollowAppearance;
  if (typeof manifest.readerToolbarCardsFollowAppearance === 'boolean') candidate.flipFollowAppearance = manifest.readerToolbarCardsFollowAppearance;
  if (manifest.fontFamily) candidate.uiFont = true;

  return cleanTheme(candidate);
}

export function parseQithemeArchive(zipBytes) {
  if (!isZipBytes(zipBytes)) throw new Error('不是有效的 .qitheme 压缩包');

  // First pass: extract only manifest.json to discover referenced assets cleanly.
  const manifestOnly = unzipSync(zipBytes, {
    filter: file => safeEntryPath(file.name) && /(?:^|\/)manifest\.json$/i.test(file.name)
  });
  const manifestEntryName = Object.keys(manifestOnly)[0];
  if (!manifestEntryName) throw new Error('主题包缺少 manifest.json');

  const prefix = manifestEntryName.slice(0, manifestEntryName.lastIndexOf('manifest.json'));
  const manifest = JSON.parse(strFromU8(manifestOnly[manifestEntryName]).replace(/^\uFEFF/, ''));
  const settings = mapQithemeManifest(manifest);

  const bgRel = manifest.defaultBackground?.backgroundImageFile || '';
  const fontRel = Array.isArray(manifest.fontFiles) ? manifest.fontFiles[0] || '' : '';
  const coverRel = Array.isArray(manifest.coverImageFiles) ? manifest.coverImageFiles[0] || '' : '';

  const wanted = new Set();
  if (bgRel && safeEntryPath(bgRel)) wanted.add(prefix + bgRel);
  if (fontRel && safeEntryPath(fontRel)) wanted.add(prefix + fontRel);
  if (coverRel && safeEntryPath(coverRel)) wanted.add(prefix + coverRel);

  const extracted = unzipSync(zipBytes, {
    filter: file => {
      if (!safeEntryPath(file.name) || file.name.endsWith('/')) return false;
      if (wanted.has(file.name)) return true;
      // Fallback matching when zip filename encoding differs (e.g. CJK font names in GBK/UTF8 headers)
      if (bgRel && file.name.startsWith(prefix + 'backgrounds/') && /\.(png|jpe?g|webp)$/i.test(file.name)) return true;
      if (fontRel && file.name.startsWith(prefix + 'fonts/') && /\.(ttf|otf)$/i.test(file.name)) return true;
      return false;
    }
  });

  const findAsset = (exactRel, folder, extRe, maxBytes) => {
    const key = (exactRel && extracted[prefix + exactRel] ? prefix + exactRel : null)
      || Object.keys(extracted).find(k => k.startsWith(prefix + folder + '/') && extRe.test(k));
    if (!key) return null;
    const bytes = extracted[key];
    if (!bytes?.length || bytes.length > maxBytes) return null;
    const ext = key.split('.').pop().toLowerCase();
    const fallbackName = key.split('/').pop();
    const manifestName = exactRel ? exactRel.split('/').pop() : '';
    return {ext, label: manifestName || fallbackName, bytes};
  };

  const backgroundAsset = findAsset(bgRel, 'backgrounds', /\.(png|jpe?g|webp)$/i, 10 * 1024 * 1024);
  const fontAsset = findAsset(fontRel, 'fonts', /\.(ttf|otf)$/i, 32 * 1024 * 1024);
  const coverAsset = findAsset(coverRel, 'covers', /\.(png|jpe?g|webp)$/i, 6 * 1024 * 1024);

  return {
    name: String(manifest.name || '导入主题').trim() || '导入主题',
    fontFamily: typeof manifest.fontFamily === 'string' ? manifest.fontFamily : '',
    settings,
    backgroundAsset,
    fontAsset,
    coverAsset
  };
}

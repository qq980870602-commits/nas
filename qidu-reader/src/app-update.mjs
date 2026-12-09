export const APP_VERSION = '0.12.11';
export const APP_VERSION_CODE = 36;
export const RELEASE_REPO = 'qq980870602-commits/nas';
export const DEFAULT_UPDATE_URL = `https://github.com/${RELEASE_REPO}/releases/latest/download/latest.json`;
export const DEFAULT_ESIGN_SOURCE_URL = `https://github.com/${RELEASE_REPO}/releases/latest/download/esign-source.json`;
export const DEFAULT_RELEASES_PAGE_URL = `https://github.com/${RELEASE_REPO}/releases`;

export function parseSemver(version = '') {
  const clean = String(version || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map(x => Number.parseInt(x, 10));
  if (!parts.length || parts.some(n => !Number.isFinite(n) || n < 0)) return [0, 0, 0];
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function normalizeMirrorPrefix(prefix = '') {
  const clean = String(prefix || '').trim();
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) return '';
  return clean.endsWith('/') ? clean : clean + '/';
}

export function applyMirrorPrefix(url, mirrorPrefix = '') {
  const raw = String(url || '').trim();
  if (!raw) return '';
  const prefix = normalizeMirrorPrefix(mirrorPrefix);
  if (!prefix) return raw;
  if (!/^https:\/\/(?:github\.com|raw\.githubusercontent\.com|objects\.githubusercontent\.com)\//i.test(raw)) {
    return raw;
  }
  if (raw.startsWith(prefix)) return raw;
  return prefix + raw;
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
  return n + ' B';
}

export async function checkAppUpdate({
  currentVersion = APP_VERSION,
  currentVersionCode = APP_VERSION_CODE,
  updateUrl = DEFAULT_UPDATE_URL,
  mirrorPrefix = '',
  fetchFn = globalThis.fetch,
  timeoutMs = 12000
} = {}) {
  if (typeof fetchFn !== 'function') throw new Error('当前运行环境不支持网络请求');
  const targetUrl = applyMirrorPrefix(updateUrl || DEFAULT_UPDATE_URL, mirrorPrefix);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const sep = targetUrl.includes('?') ? '&' : '?';
    const res = await fetchFn(`${targetUrl}${sep}t=${Date.now()}`, {
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache'
      },
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`检查更新失败（HTTP ${res.status}）`);
    const manifest = await res.json();
    if (!manifest || typeof manifest.version !== 'string' || !manifest.version.trim()) {
      throw new Error('更新清单格式无效');
    }
    const verCmp = compareSemver(manifest.version, currentVersion);
    const codeHigher = Number.isFinite(Number(manifest.versionCode))
      && Number(manifest.versionCode) > Number(currentVersionCode || 0);
    const hasUpdate = verCmp > 0 || (verCmp === 0 && codeHigher);

    return {
      hasUpdate,
      currentVersion,
      currentVersionCode,
      version: manifest.version.trim(),
      versionCode: Number(manifest.versionCode || 0),
      publishedAt: manifest.publishedAt || '',
      notes: manifest.notes || '',
      androidApkUrl: applyMirrorPrefix(manifest.androidApkUrl || '', mirrorPrefix),
      androidApkSize: Number(manifest.androidApkSize || 0),
      androidApkSha256: manifest.androidApkSha256 || '',
      iosIpaUrl: applyMirrorPrefix(manifest.iosIpaUrl || '', mirrorPrefix),
      iosIpaSize: Number(manifest.iosIpaSize || 0),
      iosIpaSha256: manifest.iosIpaSha256 || '',
      webZipUrl: applyMirrorPrefix(manifest.webZipUrl || '', mirrorPrefix),
      appSourceUrl: applyMirrorPrefix(manifest.appSourceUrl || DEFAULT_ESIGN_SOURCE_URL, mirrorPrefix),
      rawAppSourceUrl: manifest.appSourceUrl || DEFAULT_ESIGN_SOURCE_URL,
      releaseUrl: manifest.releaseUrl || DEFAULT_RELEASES_PAGE_URL
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('检查更新超时，请检查网络连接或在下方设置加速镜像');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function buildReleaseManifests({
  repo = 'qq980870602-commits/nas',
  version,
  versionCode,
  notes = '',
  publishedAt = new Date().toISOString(),
  apkFileName = '',
  apkSize = 0,
  apkSha256 = '',
  ipaFileName = '',
  ipaSize = 0,
  ipaSha256 = '',
  webZipFileName = ''
}) {
  if (!version) throw new Error('version is required');
  const tag = `qidu-v${version}`;
  const baseDownload = `https://github.com/${repo}/releases/download/${tag}`;
  const latestBase = `https://github.com/${repo}/releases/latest/download`;
  const iconURL = `${latestBase}/zhongyue-icon.png`;
  const apkUrl = apkFileName ? `${baseDownload}/${apkFileName}` : '';
  const ipaUrl = ipaFileName ? `${baseDownload}/${ipaFileName}` : '';
  const webZipUrl = webZipFileName ? `${baseDownload}/${webZipFileName}` : '';
  const appSourceUrl = `${latestBase}/esign-source.json`;
  const releaseUrl = `https://github.com/${repo}/releases/tag/${tag}`;
  const cleanNotes = String(notes || `众阅 v${version} 自动构建发布`).trim();
  const dateOnly = publishedAt.slice(0, 10);

  const latestJson = {
    name: '众阅',
    bundleId: 'com.qidu.reader',
    version,
    versionCode: Number(versionCode || 1),
    tag,
    publishedAt,
    notes: cleanNotes,
    androidApkUrl: apkUrl,
    androidApkSize: Number(apkSize || 0),
    androidApkSha256: apkSha256 || '',
    iosIpaUrl: ipaUrl,
    iosIpaSize: Number(ipaSize || 0),
    iosIpaSha256: ipaSha256 || '',
    webZipUrl,
    appSourceUrl,
    releaseUrl
  };

  // Compatible with ESign (轻松签), GBox (全能签), AltStore, SideStore, Scarlet
  const esignSourceJson = {
    name: '众阅官方软件源',
    identifier: 'com.qidu.reader.source',
    subtitle: '众阅跨平台阅读器自动更新源（支持轻松签 / 全能签 / AltStore）',
    description: '每次发布新版本自动更新，添加一次即可在签名工具内一键升级。',
    iconURL,
    sourceURL: appSourceUrl,
    apps: [
      {
        name: '众阅',
        bundleIdentifier: 'com.qidu.reader',
        developerName: '众阅',
        subtitle: '跨平台自定义书源阅读器',
        version,
        versionDate: dateOnly,
        versionDescription: cleanNotes,
        downloadURL: ipaUrl,
        localizedDescription: cleanNotes,
        iconURL,
        tintColor: '#199A6E',
        size: Number(ipaSize || 0),
        versions: [
          {
            version,
            date: dateOnly,
            localizedDescription: cleanNotes,
            downloadURL: ipaUrl,
            size: Number(ipaSize || 0)
          }
        ]
      }
    ],
    news: [
      {
        title: `众阅 v${version} 已发布`,
        identifier: `zhongyue-${version}`,
        caption: cleanNotes.slice(0, 120),
        date: dateOnly,
        tintColor: '#199A6E',
        notify: true
      }
    ]
  };

  return {latestJson, esignSourceJson};
}

function fileInfo(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return {name: '', size: 0, sha256: ''};
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
  return {name: path.basename(filePath), size: buf.length, sha256};
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isCli) {
  const args = {};
  for (let i = 2; i < process.argv.length; i++) {
    const token = process.argv[i];
    if (token.startsWith('--')) {
      args[token.slice(2)] = process.argv[i + 1] ?? '';
      i++;
    }
  }
  const rootDir = path.resolve(args.root || '.');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const appCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'app.json'), 'utf8'));
  const version = args.version || pkg.version;
  const versionCode = Number(args.versionCode || appCfg.expo?.android?.versionCode || 1);
  const apk = fileInfo(args.apk);
  const ipa = fileInfo(args.ipa);
  const webZip = fileInfo(args.webZip);
  const notesText = args.notesFile && fs.existsSync(args.notesFile)
    ? fs.readFileSync(args.notesFile, 'utf8').trim()
    : (args.notes || `众阅 v${version}`);
  const {latestJson, esignSourceJson} = buildReleaseManifests({
    repo: args.repo || 'qq980870602-commits/nas',
    version,
    versionCode,
    notes: notesText,
    apkFileName: apk.name,
    apkSize: apk.size,
    apkSha256: apk.sha256,
    ipaFileName: ipa.name,
    ipaSize: ipa.size,
    ipaSha256: ipa.sha256,
    webZipFileName: webZip.name
  });
  const outDir = path.resolve(args.outDir || '.');
  fs.mkdirSync(outDir, {recursive: true});
  fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(latestJson, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, 'esign-source.json'), JSON.stringify(esignSourceJson, null, 2) + '\n', 'utf8');
  console.log(`Generated latest.json and esign-source.json for v${version} in ${outDir}`);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSemver,
  applyMirrorPrefix,
  checkAppUpdate,
  DEFAULT_ESIGN_SOURCE_URL
} from '../src/app-update.mjs';
import {buildReleaseManifests} from '../scripts/generate-release-manifests.mjs';

test('版本号比较与 GitHub 镜像加速前缀拼接正确', () => {
  assert.equal(compareSemver('0.12.0', '0.11.5'), 1);
  assert.equal(compareSemver('1.0.0', '0.12.9'), 1);
  assert.equal(compareSemver('0.12.0', '0.12.0'), 0);
  assert.equal(compareSemver('0.11.5', '0.12.0'), -1);

  const ghUrl = 'https://github.com/qq980870602-commits/nas/releases/latest/download/latest.json';
  assert.equal(
    applyMirrorPrefix(ghUrl, 'https://gh-proxy.com'),
    'https://gh-proxy.com/' + ghUrl
  );
  assert.equal(applyMirrorPrefix(ghUrl, ''), ghUrl);
  assert.equal(applyMirrorPrefix('https://example.com/a.apk', 'https://gh-proxy.com/'), 'https://example.com/a.apk');
});

test('checkAppUpdate 识别新版、同版更高 buildCode 以及无更新状态', async () => {
  const mockFetch = payload => async () => ({
    ok: true,
    status: 200,
    json: async () => payload
  });

  const newer = await checkAppUpdate({
    currentVersion: '0.12.0',
    currentVersionCode: 25,
    mirrorPrefix: 'https://gh-proxy.com/',
    fetchFn: mockFetch({
      version: '0.12.1',
      versionCode: 26,
      notes: '修复若干问题',
      androidApkUrl: 'https://github.com/qq980870602-commits/nas/releases/download/qidu-v0.12.1/Zhongyue-v0.12.1-android.apk',
      iosIpaUrl: 'https://github.com/qq980870602-commits/nas/releases/download/qidu-v0.12.1/Zhongyue-v0.12.1-unsigned.ipa',
      appSourceUrl: DEFAULT_ESIGN_SOURCE_URL
    })
  });
  assert.equal(newer.hasUpdate, true);
  assert.equal(newer.version, '0.12.1');
  assert.match(newer.androidApkUrl, /^https:\/\/gh-proxy\.com\/https:\/\/github\.com\//);
  assert.match(newer.appSourceUrl, /esign-source\.json$/);

  const same = await checkAppUpdate({
    currentVersion: '0.12.0',
    currentVersionCode: 25,
    fetchFn: mockFetch({version: '0.12.0', versionCode: 25, notes: '同版本'})
  });
  assert.equal(same.hasUpdate, false);
});

test('buildReleaseManifests 生成标准 latest.json 与轻松签/全能签/AltStore 软件源清单', () => {
  const {latestJson, esignSourceJson} = buildReleaseManifests({
    repo: 'qq980870602-commits/nas',
    version: '0.12.0',
    versionCode: 25,
    notes: '测试更新日志',
    publishedAt: '2026-12-07T02:00:00Z',
    apkFileName: 'Zhongyue-v0.12.0-android.apk',
    apkSize: 58000000,
    apkSha256: 'AABB',
    ipaFileName: 'Zhongyue-v0.12.0-unsigned.ipa',
    ipaSize: 29000000,
    ipaSha256: 'CCDD',
    webZipFileName: 'Zhongyue-v0.12.0-web.zip'
  });

  assert.equal(latestJson.version, '0.12.0');
  assert.equal(latestJson.versionCode, 25);
  assert.equal(latestJson.androidApkUrl, 'https://github.com/qq980870602-commits/nas/releases/download/qidu-v0.12.0/Zhongyue-v0.12.0-android.apk');
  assert.equal(latestJson.appSourceUrl, 'https://github.com/qq980870602-commits/nas/releases/latest/download/esign-source.json');

  assert.equal(esignSourceJson.identifier, 'com.qidu.reader.source');
  assert.equal(esignSourceJson.apps.length, 1);
  assert.equal(esignSourceJson.apps[0].bundleIdentifier, 'com.qidu.reader');
  assert.equal(esignSourceJson.apps[0].version, '0.12.0');
  assert.equal(esignSourceJson.apps[0].downloadURL, latestJson.iosIpaUrl);
  assert.equal(esignSourceJson.apps[0].size, 29000000);
  assert.equal(esignSourceJson.apps[0].versions[0].version, '0.12.0');
});

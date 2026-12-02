import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync, strToU8} from 'fflate';
import {base64ToUint8Array, isZipBytes, mapQithemeManifest, parseQithemeArchive, uint8ArrayToBase64} from '../src/qitheme.mjs';

test('Base64 与 Uint8Array 互转准确，正确识别 ZIP 文件头', () => {
  const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 255]);
  assert.equal(isZipBytes(bytes), true);
  assert.equal(isZipBytes(new Uint8Array([0x7b, 0x7d])), false);
  const b64 = uint8ArrayToBase64(bytes);
  assert.deepEqual(base64ToUint8Array(b64), bytes);
});

test('解析 .qitheme 主题包并映射颜色、卡片、背景图与字体', () => {
  const manifest = {
    name: '蒹葭苍苍',
    accentColorHex: 'ACC897',
    primaryTextColorHex: '111111',
    darkPrimaryTextColorHex: 'F2F2F2',
    bookshelfGridColumnCount: 3,
    bookshelfListCardHeight: 146,
    hideTabText: true,
    fontFamily: 'ZhongXingBi-Regular',
    fontFiles: ['fonts/测试字体.ttf'],
    defaultBackground: {
      backgroundImageFile: 'backgrounds/bg.jpg',
      lightPrimaryColorHex: 'D6E8FF',
      darkPrimaryColorHex: '11324F'
    },
    cardBackground: {
      isEnabled: true,
      lightBackgroundColorHex: 'FFFFFF',
      darkBackgroundColorHex: '1C1C1E',
      backgroundOpacity: 0.85,
      borderWidth: 0.7,
      cornerRadius: 14
    }
  };
  const archiveBytes = zipSync({
    'THEME-ID/manifest.json': strToU8(JSON.stringify(manifest)),
    'THEME-ID/backgrounds/bg.jpg': new Uint8Array([1, 2, 3, 4]),
    'THEME-ID/fonts/测试字体.ttf': new Uint8Array([5, 6, 7, 8])
  });
  const parsed = parseQithemeArchive(archiveBytes);
  assert.equal(parsed.name, '蒹葭苍苍');
  assert.equal(parsed.settings.accent, '#ACC897');
  assert.equal(parsed.settings.cardOpacity, 85);
  assert.equal(parsed.settings.cardRadius, 14);
  assert.equal(parsed.settings.tabLabels, false);
  assert.equal(parsed.backgroundAsset.ext, 'jpg');
  assert.equal(parsed.backgroundAsset.bytes.length, 4);
  assert.equal(parsed.fontAsset.label, '测试字体.ttf');
  assert.equal(parsed.fontAsset.bytes.length, 4);
  assert.equal(mapQithemeManifest(manifest).darkCardColor, '#1C1C1E');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {inferAssetExtension, validateFontHeaderBytes, toSafeFileUri} from '../src/media-safety.mjs';

test('素材扩展名推断兼容无文件名与常见 MIME 类型', () => {
  assert.equal(inferAssetExtension('方正楷体.TTF', '', 'font'), 'ttf');
  assert.equal(inferAssetExtension('SourceHan.otf', '', 'font'), 'otf');
  assert.equal(inferAssetExtension('PingFang.ttc', '', 'font'), 'ttc');
  assert.equal(inferAssetExtension('', 'font/ttf', 'font'), 'ttf');
  assert.equal(inferAssetExtension('', 'image/jpeg', 'image'), 'jpg');
  assert.equal(inferAssetExtension('wall.webp', '', 'image'), 'webp');
  assert.equal(inferAssetExtension('bad.exe', '', 'image'), '');
});

test('字体文件头校验区分 TTF/OTF 与损坏或 TTC 合集', () => {
  assert.equal(validateFontHeaderBytes(new Uint8Array([0x00, 0x01, 0x00, 0x00])).ok, true);
  assert.equal(validateFontHeaderBytes(new Uint8Array([0x4F, 0x54, 0x54, 0x4F])).ok, true);
  const ttc = validateFontHeaderBytes(new Uint8Array([0x74, 0x74, 0x63, 0x66]));
  assert.equal(ttc.ok, false);
  assert.match(ttc.reason, /ttc/);
  assert.equal(validateFontHeaderBytes(new Uint8Array([0x50, 0x4B, 0x03, 0x04])).ok, false);
});

test('本地文件 URI 编码安全处理中文与空格路径', () => {
  assert.equal(toSafeFileUri('file:///data/user/0/我的 字体.ttf'), 'file:///data/user/0/%E6%88%91%E7%9A%84%20%E5%AD%97%E4%BD%93.ttf');
  assert.equal(toSafeFileUri('/tmp/bg 1.png'), 'file:///tmp/bg%201.png');
});

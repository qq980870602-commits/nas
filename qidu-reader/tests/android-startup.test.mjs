import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

test('安卓配置插件启用 largeHeap 并移除未使用的麦克风前台服务', async () => {
  const withSourceNetwork = require(path.join(root, 'scripts', 'with-source-network.cjs'));
  const config = withSourceNetwork({
    name: '众阅',
    slug: 'zhongyue-reader'
  });
  assert.ok(config.mods?.android?.manifest, '应注册 AndroidManifest 修改器');
  const mockMod = {
    modResults: {
      manifest: {
        $: {'xmlns:android': 'http://schemas.android.com/apk/res/android'},
        application: [{$: {'android:name': '.MainApplication'}, service: []}]
      }
    }
  };
  const out = await config.mods.android.manifest(mockMod);
  const manifest = out.modResults.manifest;
  const app = manifest.application[0];
  assert.equal(manifest.$['xmlns:tools'], 'http://schemas.android.com/tools');
  assert.equal(app.$['android:largeHeap'], 'true');
  assert.equal(app.$['android:usesCleartextTraffic'], 'false');
  assert.equal(app.$['android:networkSecurityConfig'], '@xml/zhongyue_network_security_config');
  const removedMic = app.service.find(
    s => s?.$?.['android:name'] === 'expo.modules.audio.service.AudioRecordingService'
  );
  assert.ok(removedMic, '应声明移除 expo-audio 麦克风服务');
  assert.equal(removedMic.$['tools:node'], 'remove');
});

test('内置主题模块冷启动不强制解压 25MB 字体且过滤非文件 URI', () => {
  const src = fs.readFileSync(path.join(root, 'src', 'bundled-theme.js'), 'utf8');
  assert.match(src, /export async function ensureBundledFontFile\(/);
  assert.match(src, /if \(!\/\^\(\?:file\|content\):\\\/\\\/\/i\.test\(srcUri\)\) return null;/);
  assert.match(src, /font:\s*null/);
  assert.match(src, /startupEnabled:\s*false/);
});

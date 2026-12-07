import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveBrightnessOverride, resolveBrightnessRestore} from '../src/reading-policy.mjs';

test('默认跟随系统亮度时绝不覆盖系统亮度，自定义亮度安全限幅在 0.05..1', () => {
  assert.equal(resolveBrightnessOverride(null), null);
  assert.equal(resolveBrightnessOverride(undefined), null);
  assert.equal(resolveBrightnessOverride(0), 0.05);
  assert.equal(resolveBrightnessOverride(0.6), 0.6);
  assert.equal(resolveBrightnessOverride(1.5), 1);
});

test('切后台或退出阅读时：未修改亮度则不动作；安卓交还系统自动亮度；iOS 拒绝异常 -1/0 值', () => {
  assert.deepEqual(resolveBrightnessRestore('ios', 0.5, false), {type: 'noop'});
  assert.deepEqual(resolveBrightnessRestore('android', -1, false), {type: 'noop'});
  assert.deepEqual(resolveBrightnessRestore('android', -1, true), {type: 'restoreSystem'});
  assert.deepEqual(resolveBrightnessRestore('ios', -1, true), {type: 'noop'});
  assert.deepEqual(resolveBrightnessRestore('ios', 0, true), {type: 'noop'});
  assert.deepEqual(resolveBrightnessRestore('ios', 0.65, true), {type: 'set', value: 0.65});
});

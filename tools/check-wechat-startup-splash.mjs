import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const build = process.argv[2] ?? path.join(root, 'build/resource-wechat-validation');
const source = fs.readFileSync(path.join(build, 'first-screen.js'), 'utf8');
assert.ok(fs.statSync(path.join(build, 'splash-mascot.png')).size > 10000);
assert.match(source, /let bgColor = \[0, 0, 0, 1\];/);
assert.match(source, /let useCustomBg = false;/);
assert.match(source, /let useLogo = true;/);
assert.match(source, /let useDefaultLogo = false;/);
assert.match(source, /let logoName = 'splash-mascot.png';/);
assert.doesNotMatch(source, /splash-sky|splash-cloud|drawClouds/);

let frame;
let draws = 0;
const paths = [];
const clearColors = [];
const vertices = [];
const gl = new Proxy({
    getProgramParameter: () => true, getShaderParameter: () => true, getAttribLocation: () => 0,
    createProgram: () => ({}), createShader: () => ({}), createTexture: () => ({}), createBuffer: () => ({}),
    drawArrays: () => { draws++; },
    clearColor: (...color) => { clearColors.push(color); },
    bufferData: (_target, data) => { if (data?.length === 16) vertices.push([...data]); },
}, { get(target, key) { return key in target ? target[key] : typeof key === 'string' && key.toUpperCase() === key ? 1 : () => {}; } });
class MockImage {
    width = 341;
    height = 354;
    set src(value) { paths.push(value); queueMicrotask(() => this.onload?.()); }
}
const canvas = { width: 375, height: 812, getContext: () => gl };
const context = {
    module: { exports: {} }, Image: MockImage, canvas, window: { canvas },
    wx: { getSystemInfoSync: () => ({ screenWidth: 375, screenHeight: 812, safeArea: { left: 0, right: 375, top: 45, bottom: 790 } }) },
    requestAnimationFrame: callback => { frame = callback; return 1; }, cancelAnimationFrame: () => { frame = undefined; },
    console, Float32Array, Uint8Array, Promise,
};
runInNewContext(source, context, { filename: 'first-screen.js' });
const starting = context.module.exports.start('false', 'true', 'false');
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(paths, ['splash-mascot.png']);
frame();
await starting;
frame();
assert.ok(draws >= 4, '云朵娃娃与进度条应在每一帧绘制');
assert.ok(clearColors.every(color => color.join(',') === '0,0,0,1'), '背景应为纯黑色');
const mascot = vertices.at(-1);
assert.ok(mascot && Math.abs(mascot[1] + mascot[5]) < 1e-6, '云朵娃娃应在画面中央');
assert.ok(Math.abs(mascot[1] + 0.185 * 1.35) < 1e-6, '云朵娃娃应按设计尺寸显示');
const ending = context.module.exports.end();
frame();
await ending;
console.log('PASS 微信首屏黑底、居中云朵娃娃、安全区进度条与清理');

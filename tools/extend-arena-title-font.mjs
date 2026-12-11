/** 只补当前擂台页面文案缺字，原字形像素和坐标保持不变。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');
const root = path.resolve(import.meta.dirname, '..');
const delivery = path.join(root, 'UI/arena_ui_full_slices_v3');
const sourceDir = path.join(delivery, 'fonts');
const runtimeDir = path.join(root, 'assets/UIRuntime/ArenaV1/Textures/Calibrated/fonts');
const name = 'ArenaSerif_48';
const current = fs.readFileSync(path.join(sourceDir, name + '.fnt'), 'utf8');
const existing = new Set([...current.matchAll(/^char id=(\d+)/gm)].map(m => Number(m[1])));
const labels = ['初级擂手', '云端小高手', '称号功能待开放', '获胜10次解锁'];
const missing = [...new Set(labels.join(''))].map(c => c.codePointAt(0)).filter(id => !existing.has(id));
if (!missing.length) { console.log('Arena title font already complete'); process.exit(0); }
if (!GlobalFonts.registerFromPath(path.join(sourceDir, 'source/NotoSerifSC-SemiBold.otf'), 'ArenaTitleSerif'))
    throw Error('Licensed serif font unavailable');
const canvas = createCanvas(2048, 1024), ctx = canvas.getContext('2d');
ctx.drawImage(await loadImage(path.join(sourceDir, name + '.png')), 0, 0);
ctx.fillStyle = 'white'; ctx.font = '48px ArenaTitleSerif';
const old = [...current.matchAll(/^char id=\d+ x=(\d+) y=(\d+) width=(\d+) height=(\d+)/gm)];
let x = 2, y = Math.max(...old.map(m => Number(m[2]) + Number(m[4]))) + 8, rowHeight = 0;
const added = [];
for (const id of missing) {
    const char = String.fromCodePoint(id), m = ctx.measureText(char);
    const width = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + 6;
    const height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + 6;
    if (x + width > 2048) { x = 2; y += rowHeight + 2; rowHeight = 0; }
    if (y + height > 1024) throw Error('Font atlas full');
    ctx.fillText(char, x + 3 + m.actualBoundingBoxLeft, y + 3 + m.actualBoundingBoxAscent);
    added.push({ id, x, y, width, height,
        xoffset: Math.round(-m.actualBoundingBoxLeft) - 3,
        yoffset: Math.round(52 - m.actualBoundingBoxAscent) - 3,
        xadvance: Math.round(m.width), page: 0, chnl: 15 });
    x += width + 2; rowHeight = Math.max(rowHeight, height);
}
const fnt = current.replace(/^chars count=\d+/m, `chars count=${existing.size + added.length}`).trimEnd() + '\n'
    + added.map(e => 'char ' + Object.entries(e).map(([k, v]) => `${k}=${v}`).join(' ')).join('\n') + '\n';
const image = canvas.toBuffer('image/png');
for (const dir of [sourceDir, runtimeDir]) {
    fs.writeFileSync(path.join(dir, name + '.fnt'), fnt);
    fs.writeFileSync(path.join(dir, name + '.png'), image);
}
const metaFile = path.join(runtimeDir, name + '.fnt.meta');
const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
for (const e of added) meta.userData._fntConfig.fontDefDictionary[e.id] = {
    rect: { x: e.x, y: e.y, width: e.width, height: e.height },
    xOffset: e.xoffset, yOffset: e.yoffset, xAdvance: e.xadvance,
};
fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n');
const manifestFile = path.join(delivery, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const entry = manifest.assets.find(e => e.file === `fonts/${name}.png`);
if (!entry) throw Error('Font manifest entry missing');
entry.sha256 = crypto.createHash('sha256').update(image).digest('hex');
entry.bytes = image.length;
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
const metricsFile = path.join(sourceDir, 'bitmap_metrics.json');
const metrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));
metrics.characters.push(...added);
fs.writeFileSync(metricsFile, JSON.stringify(metrics, null, 2) + '\n');
console.log(`Added ${added.length} arena label glyphs: ${missing.map(id => String.fromCodePoint(id)).join('')}`);

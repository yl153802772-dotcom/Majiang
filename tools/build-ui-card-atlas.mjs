/** 将现行牌字、圆角牌身和绿色牌底烘焙为同一页 2D 图集。使用项目现有美术和渲染尺寸。 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(import.meta.url);
const canvasModule = process.env.MAJING_CANVAS_MODULE ?? path.join(os.homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas');
let canvasApi;
try { canvasApi = require('@napi-rs/canvas'); }
catch { canvasApi = require(canvasModule); }
const { createCanvas, loadImage } = canvasApi;
const root = path.resolve(import.meta.dirname, '..');
const atlasDir = path.join(root, 'assets/GameArt3D/MahjongV2/textures/atlases');
const readSource = name => readFileSync(path.join(root, 'assets/Game/Presentation/UI', name), 'utf8');
const layout = JSON.parse(/MAHJONG_FX_LAYOUT = (\{.*\}) as const;/.exec(readSource('MahjongFxAtlas.ts'))[1]);
const variants = [[86, 104], [40, 62], [33, 54], layout.tile.size, [52.8, 69.3]];
const plist = readFileSync(path.join(atlasDir, 'legacy_faces.plist'), 'utf8');
const glyphs = await loadImage(path.join(atlasDir, 'glyphs_38.png'));
const cards = Array.from(plist.matchAll(/<key>([\w]+)\.png<\/key>\s*<dict>\s*<key>frame<\/key>\s*<string>\{\{(\d+),(\d+)\},\{256,352\}\}<\/string>/g),
    ([, id, x, y]) => ({ id, x: Number(x), y: Number(y) }));
if (new Set(cards.map(card => card.id)).size !== 38 || cards.length !== 38) throw Error('Expected the 38 legacy glyphs');
const atlasWidth = 1536, pixelScale = 1.25, pad = 2, cells = [];
let y = pad;
for (const [width, height] of variants) {
    const w = Math.ceil(width * pixelScale), h = Math.ceil(height * pixelScale);
    const cols = Math.floor((atlasWidth - pad) / (w + 2 * pad));
    cards.forEach((card, index) => cells.push({
        card, width, height, w, h,
        x: pad + (index % cols) * (w + 2 * pad), y: y + Math.floor(index / cols) * (h + 2 * pad),
    }));
    y += Math.ceil(cards.length / cols) * (h + 2 * pad);
}
if (y > 2048) throw Error('UI card atlas exceeds 2048');
const usedWidth = Math.max(...cells.map(cell => cell.x + cell.w)) + pad;
const canvas = createCanvas(usedWidth, y);
const ctx = canvas.getContext('2d');
const records = [];
for (const cell of cells) {
    const { card, width, height, x, w, h } = cell;
    const top = cell.y;
    ctx.save();
    ctx.translate(x, top);
    ctx.scale(w / width, h / height);
    const body = (left, bottom, bodyWidth, bodyHeight, radius, color) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(left, height - bottom - bodyHeight, bodyWidth, bodyHeight, radius);
        ctx.fill();
    };
    body(0, 0, width, height, Math.min(9, width * .13), 'rgba(37,74,107,0.235294)');
    body(0, 2, width, height - 4, Math.min(9, width * .13), '#429358');
    body(1, height * .09, width - 2, height * .88, Math.min(8, width * .12), '#d8d8cf');
    body(1, height * .16, width - 2, height * .82, Math.min(8, width * .12), '#fbf8ef');
    body(3, height * .20, width - 6, height * .75, Math.min(7, width * .11), '#fffdf7');
    const faceWidth = Math.min(width * .86, height * .78 * 256 / 352);
    const faceHeight = faceWidth * 352 / 256;
    ctx.drawImage(glyphs, card.x, card.y, 256, 352, (width - faceWidth) / 2,
        height * .44 - faceHeight / 2, faceWidth, faceHeight);
    ctx.restore();
    const name = (width + 'x' + height).replaceAll('.', 'p') + '_' + card.id;
    records.push(`<key>${name}.png</key><dict>
<key>frame</key><string>{{${x},${top}},{${w},${h}}}</string><key>offset</key><string>{0,0}</string>
<key>rotated</key><false/><key>sourceColorRect</key><string>{{0,0},{${w},${h}}}</string>
<key>sourceSize</key><string>{${w},${h}}</string></dict>`);
}
const output = path.join(atlasDir, 'ui_cards');
writeFileSync(output + '.png', canvas.toBuffer('image/png'));
writeFileSync(output + '.plist', plist.slice(0, plist.indexOf('<key>frames</key>')) +
    '<key>frames</key><dict>\n' + records.join('\n') + '\n</dict>\n' +
    plist.slice(plist.indexOf('<key>metadata</key>')).replaceAll('glyphs_38.png', 'ui_cards.png')
        .replace('{2048,2304}', '{' + usedWidth + ',' + y + '}'));
if (!existsSync(output + '.png.meta')) {
    const meta = JSON.parse(readFileSync(path.join(atlasDir, 'glyphs_38.png.meta'), 'utf8'));
    writeFileSync(output + '.png.meta', JSON.stringify(JSON.parse(JSON.stringify(meta)
        .replaceAll(meta.uuid, randomUUID()).replaceAll('glyphs_38', 'ui_cards')), null, 2) + '\n');
}
if (!existsSync(output + '.plist.meta')) {
    writeFileSync(output + '.plist.meta', JSON.stringify({
        ver: '1.0.8', importer: 'sprite-atlas', imported: false, uuid: randomUUID(), files: [], subMetas: {}, userData: {},
    }, null, 2) + '\n');
}
console.log(`UI atlas: ${usedWidth}×${y}, ${cells.length} frames`);

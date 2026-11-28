/** 资源优化：保留 UUID、尺寸和像素；未引用的历史擂台切片移出导入目录。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const sharp = require(process.env.MAJING_SHARP_MODULE ?? '/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp');
const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
});
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const report = { archived: [], compressed: [], atlases: [] };
const assets = path.join(root, 'assets');
if (fs.existsSync(path.join(root, 'docs/reports/resource-optimization-v1/assets.json'))) {
    throw new Error('Optimization already applied; inspect the report and backup before preparing another batch.');
}
const arena = path.join(assets, 'UIRuntime/ArenaV1/Textures');
const files = walk(assets);
const common = path.join(assets, 'UIRuntime/ArenaV1/Prefabs/Common');
const externalReferences = files.filter(file => /\.(prefab|scene|ts)$/.test(file) && !file.startsWith(common + path.sep))
    .map(file => fs.readFileSync(file, 'utf8')).join('\n');
for (const file of walk(common).filter(file => file.endsWith('.prefab'))) {
    const meta = JSON.parse(fs.readFileSync(file + '.meta'));
    if (externalReferences.includes(meta.uuid)) continue;
    const target = path.join(root, 'temp/resource-optimization-v1/unused', path.relative(root, file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    report.archived.push({ file: path.relative(root, file), bytes: fs.statSync(file).size });
    fs.renameSync(file, target); fs.renameSync(file + '.meta', target + '.meta');
}
const candidates = new Map();
for (const file of walk(arena).filter(file => /\.(png|ttf|plist)$/.test(file))) {
    const meta = JSON.parse(fs.readFileSync(file + '.meta'));
    candidates.set(file, { meta, ids: [meta.uuid, ...Object.values(meta.subMetas).map(value => value.uuid)] });
}
// 动态金字和字体资源不能只靠 Prefab 静态引用判断。
let references = files.filter(file => fs.existsSync(file) && (/\.(prefab|scene|ts|fnt)$/.test(file) || file.endsWith('.fnt.meta')))
    .map(file => fs.readFileSync(file, 'utf8')).join('\n');
const used = new Set([...candidates.keys()].filter(file => file.includes('/font/')));
let changed = true;
while (changed) {
    changed = false;
    for (const [file, candidate] of candidates) {
        if (used.has(file) || !candidate.ids.some(id => references.includes(id))) continue;
        used.add(file); changed = true;
        references += JSON.stringify(candidate.meta);
        if (file.endsWith('.plist')) references += fs.readFileSync(file, 'utf8');
    }
}
for (const [file] of candidates) {
    if (used.has(file)) continue;
    const relative = path.relative(root, file);
    const target = path.join(root, 'temp/resource-optimization-v1/unused', relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    report.archived.push({ file: relative, bytes: fs.statSync(file).size });
    fs.renameSync(file, target); fs.renameSync(file + '.meta', target + '.meta');
}
// 对大图无损编码。plist/fnt 的命名纹理保持原扩展名，避免外部描述文件失配。
const namedSheets = walk(assets).filter(file => /\.(plist|fnt)$/.test(file)).map(file => fs.readFileSync(file, 'utf8')).join('\n');
for (const file of walk(assets).filter(file => file.endsWith('.png') && fs.statSync(file).size > 100_000)) {
    if (namedSheets.includes(path.basename(file))) continue;
    const target = file.slice(0, -4) + '.webp';
    execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-m', '6', file, '-o', target]);
    const before = fs.statSync(file).size, after = fs.statSync(target).size;
    if (after >= before) { fs.unlinkSync(target); continue; }
    const original = await sharp(file).ensureAlpha().raw().toBuffer();
    const decoded = await sharp(target).ensureAlpha().raw().toBuffer();
    if (!original.equals(decoded)) throw new Error('Lossless verification failed: ' + file);
    const meta = JSON.parse(fs.readFileSync(file + '.meta'));
    meta.files = ['.json', '.webp'];
    save(target + '.meta', meta);
    report.compressed.push({ file: path.relative(root, file), target: path.relative(root, target), before, after,
        rgbaSha256: crypto.createHash('sha256').update(original).digest('hex') });
    fs.unlinkSync(file); fs.unlinkSync(file + '.meta');
}
// 自动图集按使用页面分组；不合并整屏背景、动画序列和 3D 字面。
const template = JSON.parse(fs.readFileSync('/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/editor/assets/default_file_content/auto-atlas/default.pac.meta'));
for (const directory of [...['home', 'ranking', 'victory', 'create', 'font', 'sample_avatars', 'common'].map(name => path.join(arena, 'Calibrated', name)),
    path.join(assets, 'UIRuntime/SkyWhiteV2/L1_UI')]) {
    if (!fs.existsSync(directory)) continue;
    const images = walk(directory).filter(file => /\.(png|webp)$/.test(file));
    if (images.length < 2) continue;
    for (const file of images) {
        const meta = JSON.parse(fs.readFileSync(file + '.meta'));
        for (const sub of Object.values(meta.subMetas)) if (sub.importer === 'sprite-frame') sub.userData.packable = true;
        save(file + '.meta', meta);
    }
    const target = path.join(directory, 'page.pac');
    const meta = structuredClone(template);
    meta.uuid = crypto.randomUUID();
    Object.assign(meta.userData, { maxWidth: 2048, maxHeight: 2048, allowRotation: false, filterUnused: false });
    meta.userData.textureSetting.wrapModeS = 'clamp'; meta.userData.textureSetting.wrapModeT = 'clamp';
    fs.writeFileSync(target, '{"__type__":"cc.SpriteAtlas"}\n'); save(target + '.meta', meta);
    report.atlases.push({ file: path.relative(root, target), images: images.length });
}
save(path.join(root, 'docs/reports/resource-optimization-v1/assets.json'), report);
console.log(JSON.stringify({ archived: report.archived.length, archiveBytes: report.archived.reduce((n, row) => n + row.bytes, 0),
    compressed: report.compressed.length, savedBytes: report.compressed.reduce((n, row) => n + row.before - row.after, 0), atlases: report.atlases }, null, 2));

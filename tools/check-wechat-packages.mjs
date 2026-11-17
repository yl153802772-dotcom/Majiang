import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const build = path.resolve(process.argv[2] ?? 'build/majing-wechat-subpackages');
const read = (relative) => JSON.parse(readFileSync(path.join(build, relative), 'utf8'));
const limits = { main: 4_000_000, total: 30_000_000 };
const requiredPaths = {
    'game-home': ['Prefabs/Pages/HomePage', 'Prefabs/Pages/FailurePage', 'Textures/sky_home/spriteFrame'],
    'game-3d': ['prefabs/white', 'prefabs/characters_1', 'textures/atlases/glyphs_alpha/texture'],
    'game-vfx': ['Prefabs/MahjongComboFx', 'Textures/combo_atlas_v6/texture'],
    'game-result-success': [0, 1, 2].map(index => 'success_' + index + '/texture'),
    'game-result-failure': [0, 1, 2].map(index => 'failure_' + index + '/texture'),
};
const { subpackages } = read('game.json');
assert.ok(Array.isArray(subpackages) && subpackages.length, 'game.json 缺少微信原生分包');
const packages = new Map();
for (const { name, root } of subpackages) {
    assert.ok(!packages.has(name), '分包名称重复 ' + name);
    assert.match(root, /^(?:[\w-]+\/)+$/, '非法分包目录');
    assert.ok(statSync(path.join(build, root, 'game.js')).isFile(), '缺少分包入口 ' + name);
    packages.set(name, { root, bytes: 0 });
}
const roots = [...packages.values()].map(entry => entry.root);
assert.ok(roots.every((root, index) => roots.every((other, otherIndex) =>
    index === otherIndex || !other.startsWith(root))), '分包目录重复或相互嵌套');

const settings = read('src/settings.json');
assert.equal(settings.engine.platform, 'wechatgame');
assert.deepEqual(settings.assets.remoteBundles, []);
const preloaded = new Set(settings.assets.preloadBundles.map(entry => entry.bundle));
for (const [name, expected] of Object.entries(requiredPaths)) {
    assert.equal(packages.get(name)?.root, 'subpackages/' + name + '/');
    assert.ok(settings.assets.subpackages.includes(name), 'Cocos 配置缺少 ' + name);
    assert.ok(!preloaded.has(name), '业务分包被加入引擎预加载 ' + name);
    const bundle = read('subpackages/' + name + '/config.json');
    assert.deepEqual(bundle.deps, [], '业务分包有跨包依赖 ' + name);
    const relativePaths = new Set(Object.values(bundle.paths).map(([assetPath]) => assetPath));
    for (const assetPath of expected) {
        assert.ok(relativePaths.has(assetPath), name + ' 缺少 ' + assetPath);
    }
}

function* files(directory = '') {
    for (const entry of readdirSync(path.join(build, directory), { withFileTypes: true })) {
        const relative = path.posix.join(directory, entry.name);
        if (entry.isDirectory()) yield* files(relative);
        else if (entry.isFile()) yield relative;
    }
}
let main = 0;
let total = 0;
for (const relative of files()) {
    // 开发者工具会在导入后写入本机私有配置，它不属于上传包。
    if (relative === 'project.private.config.json') continue;
    const bytes = statSync(path.join(build, relative)).size;
    const owner = [...packages.values()].find(entry => relative.startsWith(entry.root));
    if (owner) owner.bytes += bytes;
    else main += bytes;
    total += bytes;
}
console.table(Object.fromEntries([
    ['微信主包', { bytes: main }],
    ...[...packages].map(([name, entry]) => [name, { bytes: entry.bytes }]),
    ['总计', { bytes: total }],
]));
assert.ok(main <= limits.main, '微信主包超出 4 MB');
assert.ok(total <= limits.total, '微信总包超出 30 MB');

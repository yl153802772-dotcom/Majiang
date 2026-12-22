import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const build = path.resolve(process.argv[2] ?? 'build/majing-wechat-subpackages');
const read = (relative) => JSON.parse(readFileSync(path.join(build, relative), 'utf8'));
const bundleConfig = directory => {
    const files = readdirSync(path.join(build, directory)).filter(file => /^config(?:\.[\w-]+)?\.json$/.test(file));
    assert.equal(files.length, 1, 'Bundle 清单缺失或有旧版残留: ' + directory);
    return read(path.posix.join(directory, files[0]));
};
const limits = { main: 4_000_000, total: 30_000_000 };
const requiredPaths = {
    'game-home': ['Prefabs/Pages/HomePage', 'Prefabs/Pages/FailurePage', 'Textures/sky_home/spriteFrame'],
    'game-3d': ['prefabs/white', 'prefabs/characters_1', 'textures/atlases/glyphs_38/texture', 'textures/atlases/legacy_faces'],
    'game-vfx': ['Prefabs/MahjongComboFx', 'Textures/combo_atlas_v6/texture'],
};
const { subpackages, openDataContext } = read('game.json');
assert.equal(openDataContext, 'openDataContext', '好友榜缺少微信开放数据域入口');
assert.match(readFileSync(path.join(build, openDataContext, 'index.js'), 'utf8'), /majing-friend-rank-v1/, '好友榜子域脚本未打包');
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

const settingsFile = readdirSync(path.join(build, 'src')).find(file => /^settings(?:\.[\w-]+)?\.json$/.test(file));
assert.ok(settingsFile, '引擎资源配置缺失');
const settings = read('src/' + settingsFile);
assert.equal(settings.engine.platform, 'wechatgame');
const remoteBundles = settings.assets.remoteBundles;
assert.deepEqual([...remoteBundles].sort(), ['game-arena', 'game-audio', 'game-cosmetics', 'game-daily', 'game-result-failure', 'game-result-success'], '擂台、音频、装扮、每日地图与结算动画应使用独立远程 Bundle');
assert.ok(!packages.has('game-daily'), '地图不能重复进入微信分包');
assert.ok(!packages.has('game-arena'), '远程擂台不能重复进入微信分包');
assert.ok(!packages.has('game-audio'), '远程音频不能重复进入微信分包');
assert.ok(!packages.has('game-result-success'), '远程胜利结算动画不能重复进入微信分包');
assert.ok(!packages.has('game-result-failure'), '远程失败结算动画不能重复进入微信分包');
assert.ok(!packages.has('game-cosmetics'), '远程装扮不能重复进入微信分包');
assert.ok(read('project.config.json').packOptions?.ignore?.some(rule => rule.type === 'folder' && rule.value === 'remote'), '远程资源必须从微信上传包排除');
const arena = bundleConfig('remote/game-arena');
const audio = bundleConfig('remote/game-audio');
const daily = bundleConfig('remote/game-daily');
const resultSuccess = bundleConfig('remote/game-result-success');
const resultFailure = bundleConfig('remote/game-result-failure');
const cosmetics = bundleConfig('remote/game-cosmetics');
assert.deepEqual(cosmetics.deps, [], '装扮Bundle不应跨包引用');
const cosmeticsPaths = new Set(Object.values(cosmetics.paths).map(([p]) => p));
for (const id of ['tile_back_jade', 'tile_back_white_jade', 'tile_back_porcelain', 'tile_back_obsidian_gold']) {
    assert.ok(cosmeticsPaths.has('TileBacks/' + id + '/texture'), '装扮牌背缺失 ' + id);
    assert.ok(cosmeticsPaths.has('TileBacks/' + id + '_palette/texture'), '装扮色板缺失 ' + id);
}
for (const p of ['SpecialTiles/special_tiles_v1', 'AvatarFrames/avatar_frames_v1',
    'TableBackgrounds/bg_jiangnan_bamboo/spriteFrame', 'TableBackgrounds/bg_golden_clouds/spriteFrame',
    'TableBackgrounds/bg_starry_pavilion/spriteFrame']) assert.ok(cosmeticsPaths.has(p), '装扮资源缺失 ' + p);
assert.deepEqual(resultSuccess.deps, [], '胜利结算 Bundle 不应跨包引用');
assert.deepEqual(resultFailure.deps, [], '失败结算 Bundle 不应跨包引用');
const resultSuccessPaths = new Set(Object.values(resultSuccess.paths).map(([p]) => p));
const resultFailurePaths = new Set(Object.values(resultFailure.paths).map(([p]) => p));
for (const index of [0, 1, 2]) {
    assert.ok(resultSuccessPaths.has('success_' + index + '/texture'), '远程胜利结算缺少 success_' + index);
    assert.ok(resultFailurePaths.has('failure_' + index + '/texture'), '远程失败结算缺少 failure_' + index);
}
assert.deepEqual(daily.deps, [], '地图Bundle不应跨包引用');
const dailyPaths=new Set(Object.values(daily.paths).map(([p])=>p));
for(const p of ['regions','region_ids','china_regions','map_material/spriteFrame','page_base_locked/spriteFrame','ui_protected_overlay/spriteFrame','ui_variable_erase/spriteFrame','labels/chongqing/spriteFrame','ui/selected_pin/spriteFrame'])assert.ok(dailyPaths.has(p),'每日地图资源缺失 '+p);
assert.deepEqual(audio.deps, [], '音频 Bundle 有跨包依赖');
const audioPaths = new Set(Object.values(audio.paths).map(([assetPath]) => assetPath));
for (const id of ['home_bgm', 'game_bgm', 'arena_bgm', 'ui_click', 'tile_deal_land_01',
    'tile_collision', 'voice_chi', 'voice_peng', 'voice_gang', 'voice_hu',
    'result_win', 'result_lose', 'voice_retry', 'voice_idle_hint',
    'voice_idle_hint_alt', 'voice_time_warning']) {
    assert.ok(audioPaths.has(id), '音频 Bundle 缺少 ' + id);
}
const arenaPaths = new Set(Object.values(arena.paths).map(([assetPath]) => assetPath));
for (const page of ['Lobby', 'Ranking', 'Victory', 'Create']) assert.ok(arenaPaths.has('Prefabs/Pages/Arena' + page + 'Page'));
assert.ok(arenaPaths.has('TitleUI/titles_ui'), '远程擂台Bundle缺少称号图集/映射');
for (const glyph of ['0','1','2','3','4','5','6','7','8','9','plus','fen']) assert.ok(arenaPaths.has('Textures/Calibrated/font/glyph_' + glyph + '/spriteFrame'), '动态金字丢失 ' + glyph);
const preloaded = new Set(settings.assets.preloadBundles.map(entry => entry.bundle));
assert.ok(!preloaded.has('game-cosmetics'), '装扮远程Bundle不得加入首屏预加载');
for (const [name, expected] of Object.entries(requiredPaths)) {
    assert.equal(packages.get(name)?.root, 'subpackages/' + name + '/');
    assert.ok(settings.assets.subpackages.includes(name), 'Cocos 配置缺少 ' + name);
    assert.ok(!preloaded.has(name), '业务分包被加入引擎预加载 ' + name);
    const bundle = bundleConfig('subpackages/' + name);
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
const remoteStats = new Map();
for (const relative of files()) {
    // 开发者工具会在导入后写入本机私有配置，它不属于上传包。
    if (relative === 'project.private.config.json') continue;
    if (relative.startsWith('remote/')) {
        const bytes = statSync(path.join(build, relative)).size;
        const bundleName = relative.split('/')[1] ?? 'unknown';
        const entry = remoteStats.get(bundleName) ?? { bytes: 0, astc: 0, webp: 0 };
        entry.bytes += bytes;
        if (/\.astc$/i.test(relative)) entry.astc++;
        if (/\.webp$/i.test(relative)) entry.webp++;
        remoteStats.set(bundleName, entry);
        continue;
    }
    // 开发者工具的本地资源路径会按扩展名索引；即使内容是 PNG，.webp 路径也曾返回文件不存在。
    assert.ok(!/\.webp$/i.test(relative), '本地微信包含 .webp 文件，需改为 PNG 并保留资源 UUID: ' + relative);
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
if (remoteStats.size) {
    console.table(Object.fromEntries([...remoteStats.entries()].sort()));
}
assert.ok(main <= limits.main, '微信主包超出 4 MB');
assert.ok(total <= limits.total, '微信总包超出 30 MB');

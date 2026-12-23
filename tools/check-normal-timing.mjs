/** 中文注释：普通关按初始牌量计时；只用内存转译和存储替身，不构建、不联网。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadTypeScript } from './typescript.mjs';

const require = createRequire(import.meta.url), { ts } = loadTypeScript();
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, file);
const { normalRoundSeconds, roundSecondsForLevel, MAX_NORMAL_ROUND_SECONDS } = require('../assets/Game/Domain/RoundTiming.ts');
const { chooseDifficulty, DIFFICULTY_PROFILES, LEVEL_POLICY } = require('../assets/Game/Config/DifficultyProfiles.ts');
const { generateLevel } = require('../assets/Game/Config/GeneratedLevel.ts');
const { ARENA_POLICY } = require('../assets/Game/Config/ArenaConfig.ts');
const { validateLevel } = require('../assets/Game/Domain/LevelValidator.ts');
const { ENERGY_POLICY } = require('../assets/Game/Domain/EnergyPolicy.ts');
const { GameSession } = require('../assets/Game/Application/GameSession.ts');
const { LEVEL_888 } = require('../assets/Game/Config/Level888.ts');

let checks = 0, serial = 0;
async function test(name, run) { await run(); checks++; console.log('PASS ' + name); }
const command = (session, kind, more = {}) => session.dispatch({ kind, sessionId: session.getSnapshot().sessionId, ...more });
const create = (level, options = {}) => new GameSession({ level, nextSessionId: () => 'timing-' + (++serial), ...options });
const expected = [[16, 180], [48, 240], [60, 285], [72, 330], [84, 360], [96, 390], [108, 420], [120, 450], [132, 465], [144, 480], [156, 495], [168, 510], [190, 540], [216, 600], [324, 840]];
const generated = new Map();

/** 中文注释：独立构造合法牌量夹具，隔离父任务正在修改的生成器和胡牌路线证明。 */
function timingLevel(tiles, number = tiles === 14 ? 1 : 12, tier = 0) {
    const blocks = [], groups = [], placements = [];
    function addGroup(suit, ranks) {
        const groupId = 'G' + String(groups.length + 1).padStart(2, '0');
        const ids = [blocks.length + 1, blocks.length + 2].map(index => 'B' + String(index).padStart(2, '0'));
        const cards = ranks.map(rank => ({ suit, rank }));
        blocks.push({ id: ids[0], groupId, kind: 'single', cards: [cards[0]] });
        blocks.push(cards.length === 2 ? { id: ids[1], groupId, kind: 'single', cards: [cards[1]] }
            : { id: ids[1], groupId, kind: 'sequencePair', cards: cards.slice(1) });
        groups.push({ id: groupId, blockIds: ids });
        for (const id of ids) placements.push({ blockId: id, x: 360, y: 500, layer: 1, blockedBy: [], coveredBy: [] });
    }
    if (tiles === 14) {
        addGroup('tong', [1, 2, 3]); addGroup('tong', [4, 5, 6]);
        addGroup('tiao', [1, 2, 3]); addGroup('tiao', [4, 5, 6]); addGroup('wan', [9, 9]);
    } else for (let index = 0; index < tiles / 3; index++) {
        const start = (index % 3) * 3 + 1;
        addGroup(['tong', 'tiao', 'wan'][Math.floor(index / 3) % 3], [start, start + 1, start + 2]);
    }
    const level = { id: 'level-' + number, contentVersion: 'normal-timing-fixture-v1',
        generation: { levelNumber: number, seed: 1, difficulty: tier, tileCount: tiles, deckCount: Math.ceil(tiles / 108), ...(tiles === 14 ? { tutorial: true } : {}) },
        blocks, groups, placements };
    assert.deepEqual(validateLevel(level), [], '计时夹具必须满足实际关卡静态约束');
    return level;
}

await test('普通关时限、旧大桌与输入边界', () => {
    for (const [tiles, seconds] of expected) assert.equal(normalRoundSeconds(tiles), seconds);
    assert.equal(normalRoundSeconds(15), 180);
    assert.equal(normalRoundSeconds(109), 450);
    assert.equal(normalRoundSeconds(217), 840);
    for (const tiles of [0, -1, 14.5, 325, NaN, Infinity]) assert.throws(() => normalRoundSeconds(tiles));
    assert.equal(MAX_NORMAL_ROUND_SECONDS, 840);
    assert.equal(LEVEL_POLICY.maxRoundSeconds, 840);
    assert.equal(LEVEL_POLICY.roundSeconds, 360, '保留旧固定关兼容默认值');
});

await test('新旧关卡计时：初始时钟、秒边界、实际用时、重开和超时', () => {
    for (const [tiles, seconds] of expected) {
        const level = generateLevel(tiles===16?1:12,7,{...DIFFICULTY_PROFILES[2],tiles}).level;
        generated.set(tiles, level);
        const session = create(level), initial = session.getSnapshot();
        assert.equal(initial.audit.totalTileCount, tiles);
        assert.equal(initial.roundSeconds, seconds);
        assert.equal(initial.remainingSeconds, seconds);
        assert.equal(initial.elapsedSeconds, 0);
        let result = command(session, 'advance-time', { elapsedMs: 1250 });
        assert.equal(result.accepted, true);
        assert.equal(result.snapshot.remainingSeconds, seconds - 1);
        assert.equal(result.snapshot.elapsedSeconds, 1);
        result = command(session, 'restart');
        assert.equal(result.accepted, true);
        assert.notEqual(result.snapshot.sessionId, initial.sessionId);
        assert.equal(result.snapshot.roundSeconds, seconds);
        assert.equal(result.snapshot.remainingSeconds, seconds);
        assert.equal(result.snapshot.elapsedSeconds, 0);
        result = command(session, 'advance-time', { elapsedMs: seconds * 1000 - 1 });
        assert.equal(result.accepted, true);
        assert.notEqual(result.snapshot.phase, 'Lost');
        assert.equal(result.snapshot.remainingSeconds, 1);
        assert.equal(result.snapshot.elapsedSeconds, seconds - 1);
        result = command(session, 'advance-time', { elapsedMs: 1 });
        assert.equal(result.accepted, true);
        assert.equal(result.snapshot.phase, 'Lost');
        assert.equal(result.snapshot.terminal.reason, 'time-expired');
        assert.equal(result.snapshot.remainingSeconds, 0);
        assert.equal(result.snapshot.elapsedSeconds, seconds);
        assert.equal(command(session, 'advance-time', { elapsedMs: 1 }).accepted, false);
        result = command(session, 'restart');
        assert.equal(result.snapshot.remainingSeconds, seconds);
        assert.equal(result.snapshot.elapsedSeconds, 0);
        session.dispose();
    }
});

await test('普通关190张封顶、波浪锯齿爬坡与计时按实际牌量', () => {
    assert.deepEqual(DIFFICULTY_PROFILES.map(profile => profile.tiles), [48, 72, 108, 132, 190]);
    const ramp = [48, 60, 72, 96, 84, 108, 120, 132, 156, 120, 132, 144, 156, 168, 132, 144, 156, 168, 190];
    assert.deepEqual(ramp.map((_, index) => chooseDifficulty(2 + index).tiles), ramp);
    const platform = [132, 144, 156, 168, 190];
    for (const start of [21, 26, 61, 101]) {
        assert.deepEqual(platform.map((_, index) => chooseDifficulty(start + index).tiles), platform);
    }
    const profile = chooseDifficulty(98, [], 108), capped = generateLevel(98, 7, profile).level;
    assert.equal(capped.generation.difficulty, 4);
    assert.equal(capped.generation.tileCount, 108);
    assert.equal(create(capped).getSnapshot().roundSeconds, 420);
    const slow = [58, 59, 60].map(level => ({ level, tier: 3, seconds: 500, moves: 80 }));
    assert.equal(chooseDifficulty(61, slow).tiles, 120, '有效长局成绩应参与原有每步>5秒的放缓判断');
    const invalid = slow.map(metric => ({ ...metric, seconds: 841 }));
    assert.equal(chooseDifficulty(61, invalid).tiles, 132, '超过最大时长的历史仍不进入难度调整');
});

await test('下一关重算时限并传递真实累计用时；不同牌量start-round复位', () => {
    let stats;
    const session = create(timingLevel(14), { nextLevel: (_current, completed) => { stats = completed; return generated.get(48); } });
    assert.equal(command(session, 'advance-time', { elapsedMs: 2250 }).accepted, true);
    for (const id of ['B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10']) {
        const result = command(session, 'select', { blockId: id });
        assert.equal(result.accepted, true, id);
    }
    assert.equal(session.getSnapshot().phase, 'Won');
    assert.equal(session.getSnapshot().elapsedSeconds, 2);
    let result = command(session, 'next-level');
    assert.equal(result.accepted, true);
    assert.equal(stats.seconds, 2.25);
    assert.equal(result.snapshot.roundSeconds, 240);
    assert.equal(result.snapshot.remainingSeconds, 240);
    assert.equal(result.snapshot.elapsedSeconds, 0);
    for (const [tiles, seconds] of [[324, 840], [72, 330], [16, 180]]) {
        result = command(session, 'start-round', { mode: 'normal', roundId: 'normal-' + tiles, level: generated.get(tiles) });
        assert.equal(result.accepted, true);
        assert.equal(result.snapshot.roundSeconds, seconds);
        assert.equal(result.snapshot.remainingSeconds, seconds);
        assert.equal(result.snapshot.elapsedSeconds, 0);
    }
});

await test('擂台180张600秒、重开和返回普通关一致；体力恢复仍为六分钟', () => {
    const arena = require('../assets/Game/Config/ArenaConfig.ts').generateArenaLevel(7,'timing').level;
    const session = create(arena, { mode: 'arena', roundId: 'timing-arena' });
    assert.equal(ARENA_POLICY.tiles, 180);
    assert.equal(ARENA_POLICY.roundSeconds, 600);
    assert.equal(session.getSnapshot().roundSeconds, 600);
    assert.equal(command(session, 'advance-time', { elapsedMs: 450000 }).snapshot.elapsedSeconds, 450);
    assert.equal(command(session, 'restart').snapshot.remainingSeconds, 600);
    let result = command(session, 'start-round', { mode: 'normal', roundId: 'normal-return', level: generated.get(324) });
    assert.equal(result.accepted, true);
    assert.equal(result.snapshot.remainingSeconds, 840);
    assert.equal(result.snapshot.arenaScore, null);
    result = command(session, 'start-round', { mode: 'arena', roundId: 'arena-return', level: arena });
    assert.equal(result.snapshot.remainingSeconds, 600);
    assert.equal(result.snapshot.elapsedSeconds, 0);
    assert.equal(ENERGY_POLICY.recoveryMs, 360000);
});

await test('无generation固定888夹具保留360秒', () => {
    assert.equal(LEVEL_888.generation, undefined);
    assert.equal(roundSecondsForLevel(LEVEL_888), 360);
    const session = create(LEVEL_888);
    assert.equal(session.getSnapshot().remainingSeconds, 360);
    assert.equal(command(session, 'advance-time', { elapsedMs: 1000 }).snapshot.remainingSeconds, 359);
    assert.equal(command(session, 'restart').snapshot.remainingSeconds, 360);
});

// 中文注释：从真实类中隔离方法，测试成绩/历史入口；避免启动Cocos、UI或云服务。
function sourceNode(file, predicate) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    let found;
    function visit(node) { if (!found && predicate(node, source)) found = node; if (!found) ts.forEachChild(node, visit); }
    visit(source); assert.ok(found, '未找到测试入口：' + file); return found.getText(source);
}
function compile(fragment, bindings, result) {
    const code = ts.transpileModule(fragment, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(bindings), code + '\nreturn ' + result + ';')(...Object.values(bindings));
}
function method(file, name, bindings) {
    const fragment = sourceNode(file, node => ts.isMethodDeclaration(node) && node.name.getText() === name);
    return compile('class Isolated {' + fragment + '}', bindings, 'Isolated.prototype.' + name);
}
const bootstrap = new URL('../assets/Game/Bootstrap/GameBootstrap.ts', import.meta.url).pathname;
const pages = new URL('../assets/Game/Presentation/UI/FunctionalPages.ts', import.meta.url).pathname;

await test('Bootstrap通关成绩使用elapsedSeconds，长局500秒不减成负数', () => {
    class SessionStub { constructor(options) { this.options = options; } subscribe(callback) { this.callback = callback; } }
    const calls = [];
    const createSession = method(bootstrap, 'createSession', { GameSession: SessionStub, LEVEL_POLICY });
    const host = { levelNumber: 82, levelSeed: 1, history: [], makeNormalLevel: () => generated.get(324), functionalPages: { recordWin: (...args) => calls.push(args) } };
    const session = createSession.call(host);
    session.callback({ events: [], snapshot: { mode: 'normal', phase: 'Won', levelNumber: 82,
        generation: { difficulty: 4 }, elapsedSeconds: 500, remainingSeconds: 340, moveCount: 150, sessionId: 'long-win' } });
    assert.deepEqual(calls, [[82, 500, 'long-win']]);
});

await test('旧版324张存档保留关号和种子，恢复后与新开关卡遵守同一上限', async () => {
    const old = { level: 83, seed: 97, generationVersion: 'endless-v12-38',
        profile: { ...DIFFICULTY_PROFILES[4], tiles: 324 }, history: [] };
    class Store { async init() {} get() { return old; } }
    const load = method(bootstrap, 'loadProgress', { StorageStore: Store, PlatformManager: { Instance: { adapter: {} } }, LEVEL_POLICY, createNormalProgressSync:()=>null });
    const make = method(bootstrap, 'makeNormalLevel', { LEVEL_POLICY, chooseDifficulty, generateLevel });
    const host = {maxTiles:324};
    await load.call(host);
    const level = make.call(host);
    assert.deepEqual([level.generation.levelNumber,level.generation.seed,level.generation.tileCount],[83,97,156]);
    assert.equal(roundSecondsForLevel(level),495);
    assert.equal(level.generation.challenge, undefined);
    assert.equal(create(level).getSnapshot().mode, 'normal');
    for(const version of ['normal-156-v1',LEVEL_POLICY.normalProfileVersion]){
        old.generationVersion=version;
        old.profile={...DIFFICULTY_PROFILES[4],tiles:version==='normal-156-v1'?156:190};
        const restored={maxTiles:190};
        await load.call(restored);
        assert.equal(make.call(restored).generation.tileCount,version==='normal-156-v1'?156:190);
        assert.equal(restored.levelNumber,83);
        assert.equal(restored.levelSeed,97);
        if(version===LEVEL_POLICY.normalProfileVersion)assert.deepEqual(restored.currentProfile,old.profile);
    }
    for(const n of [61,81,101,10001]){
        const wave=Array.from({length:10},(_,i)=>chooseDifficulty(n+i,[],324).tiles);
        assert.equal(wave.filter(t=>t===132).length,2);
        assert.equal(wave.filter(t=>t===190).length,2);
    }
});

await test('进度恢复保留500/840秒有效历史，丢弃841秒/负数/NaN', async () => {
    const metric = seconds => ({ level: 82, tier: 4, seconds, moves: 140 });
    class Store { async init() {} get() { return { level: 83, seed: 1, history: [metric(500), metric(840), metric(841), metric(-1), metric(NaN)] }; } }
    const load = method(bootstrap, 'loadProgress', { StorageStore: Store, PlatformManager: { Instance: { adapter: {} } }, LEVEL_POLICY, createNormalProgressSync:()=>null });
    const host = {};
    await load.call(host);
    assert.deepEqual(host.history.map(value => value.seconds), [500, 840]);
    assert.equal(host.levelNumber, 83);
});

await test('FunctionalPages接受长局成绩并拒绝越界，保留每日通关奖励和好友最佳成绩', async () => {
    const world = [], friends = [], saves = [], rewards = [];
    const recordWin = method(pages, 'recordWin', { MAX_NORMAL_ROUND_SECONDS, FriendLeaderboard: { Instance: { recordWin: (...args) => friends.push(args) } } });
    const host = { completed: 0, scope: { isActive: true }, account: { grantNormalClear: level => ({ level }) },
        grantNormalStar: (reward, session) => rewards.push([reward, session]), save: (...args) => saves.push(args),
        worldScores: { record: async (...args) => world.push(args) }, worldBoardAt: 1 };
    for (const [level, seconds] of [[82, 500.25], [82, 600], [82, 499], [83, 840]]) recordWin.call(host, level, seconds, 'win-' + level);
    assert.equal(host.completed, 83);
    assert.deepEqual(world, [[82, 500.25], [82, 600], [82, 499], [83, 840]]);
    assert.deepEqual(friends, world);
    assert.deepEqual(saves.filter(([key]) => key === 'friendBest').map(([, value]) => value.seconds), [501, 499, 840]);
    assert.equal(rewards.length, 4);
    for (const invalid of [841, -1, NaN, Infinity]) recordWin.call(host, 84, invalid, 'invalid');
    assert.equal(world.length, 4);
    assert.equal(rewards.length, 4);
    await Promise.resolve();
});

await test('好友最佳存档恢复接受840秒并拒绝841秒', async () => {
    const loadDeclaration = sourceNode(pages, node => ts.isVariableDeclaration(node) && node.name.getText() === 'load' && node.initializer && ts.isArrowFunction(node.initializer));
    const friends = [];
    const factory = compile('function makeLoad(){const ' + loadDeclaration + ';return load;}', {
        MAX_NORMAL_ROUND_SECONDS, FriendLeaderboard: { Instance: { recordWin: (...args) => friends.push(args) } },
    }, 'makeLoad');
    for (const seconds of [840, 841]) {
        const host = { host: {}, store: { init: async () => {}, get: (key, fallback) => key === 'friendBest' ? { level: 83, seconds } : fallback },
            scope: { isActive: true }, preferences: {} };
        await factory.call(host)();
        assert.equal(host.friendBest?.seconds, seconds === 840 ? 840 : undefined);
    }
    assert.deepEqual(friends, [[83, 840]]);
});

console.log(JSON.stringify({ checks, normalTimeTable: expected.map(([tiles, seconds]) => ({ tiles, seconds })), arenaSeconds: 600, legacySeconds: 360 }, null, 2));

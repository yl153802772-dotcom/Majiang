import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { loadTypeScript } from './typescript.mjs';

// 中文注释：全程使用内存存储、云函数和微信接口替身；不调用真实云端，不写玩家数据。
const require = createRequire(import.meta.url), Module = require('node:module'), { ts } = loadTypeScript();
const originalLoad = Module._load, originalTs = require.extensions['.ts'];
let client, FriendLeaderboard;
try {
    Module._load = function (id, ...args) {
        return id === 'cc' ? { sys: { platform: 1, Platform: { WECHAT_GAME: 1 } } } : originalLoad.call(this, id, ...args);
    };
    require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, file);
    client = require('../assets/Framework/Core/Platform/WorldLeaderboard.ts');
    ({ FriendLeaderboard } = require('../assets/Framework/Core/Platform/FriendLeaderboard.ts'));
} finally {
    Module._load = originalLoad;
    if (originalTs) require.extensions['.ts'] = originalTs;
    else delete require.extensions['.ts'];
}
assert.equal(client.NORMAL_LEADERBOARD_MAX_SECONDS, 840);
const plain = value => JSON.parse(JSON.stringify(value));
const scoreOf = (level, seconds) => level * 1000 + 360 - seconds;
const pendingKey = 'majing.world.pending.v1';

function serverFixture() {
    const rows = new Map();
    let identity = 'current';
    const doc = id => ({
        get: async () => {
            if (!rows.has(id)) throw Object.assign(new Error('Document not found'), { errCode: -501001 });
            return { data: { _id: id, ...rows.get(id) } };
        },
        set: async ({ data }) => rows.set(id, plain(data)),
        update: async ({ data }) => rows.set(id, { ...rows.get(id), ...plain(data) }),
    });
    const select = conditions => Array.from(rows, ([id, data]) => ({ _id: id, ...data }))
        .filter(row => row.level > (conditions.level?.gt ?? -1) && row.score > (conditions.score?.gt ?? -Infinity));
    const collection = { doc, where: conditions => ({
        orderBy: (field, direction) => {
            assert.equal(field, 'score'); assert.equal(direction, 'desc');
            return { limit: count => ({ get: async () => ({ data: select(conditions).sort((a, b) => b.score - a.score).slice(0, count) }) }) };
        },
        count: async () => ({ total: select(conditions).length }),
    }) };
    const db = { collection: name => { assert.equal(name, 'world_scores'); return collection; },
        command: { gt: value => ({ gt: value }) }, runTransaction: async callback => callback(db) };
    const cloud = { DYNAMIC_CURRENT_ENV: 'mock', init() {}, database: () => db, getWXContext: () => ({ OPENID: identity }) };
    const exports = {};
    vm.runInNewContext(fs.readFileSync(new URL('../cloudfunctions/worldLeaderboard/index.js', import.meta.url), 'utf8'), {
        exports, require: name => { assert.equal(name, 'wx-server-sdk'); return cloud; }, console,
    }, { filename: 'worldLeaderboard/index.js' });
    return { rows, call: event => exports.main(event), use: id => { identity = id; } };
}

const server = serverFixture(), calls = [];
let online = true, legacyServer = false;
const previousWx = globalThis.wx;
globalThis.wx = { cloud: { init() {}, callFunction({ data, success, fail }) {
    calls.push(plain(data));
    if (!online) { fail(new Error('offline')); return; }
    if (legacyServer && data.action === 'submit' && data.seconds > 360) {
        success({ result: { ok: false, error: '无效通关成绩' } }); return;
    }
    void server.call(data).then(result => success({ result }), fail);
} } };
try {
    // 中文注释：跨过旧 360 上限、含小数秒向上取整、包含 840 边界。
    for (const [index, seconds] of [360, 361, 600, 839.001, 840].entries()) {
        server.use(`valid-${index}`);
        await client.submitWorldWin(index + 1, seconds);
        assert.equal(server.rows.get(`valid-${index}`).seconds, Math.ceil(seconds));
    }
    for (const seconds of [840.001, 841, -1, NaN, Infinity, -Infinity]) {
        const count = calls.length;
        await assert.rejects(() => client.submitWorldWin(5, seconds), /无效通关成绩/);
        assert.equal(calls.length, count, '无效客户端成绩不得发送到云函数');
    }
    for (const seconds of [840.001, 841, -1, NaN, Infinity, '600', 600.1]) {
        assert.equal((await server.call({ action: 'submit', level: 5, seconds })).ok, false, '服务端独立拒绝越界或非整数');
    }
    console.log('PASS 世界榜客户端及云函数：361/600/840秒有效、小数向上取整、超过840秒拒绝');

    // 中文注释：直接放入历史 score，证明无需重写旧数据，且高一关最慢仍领先。
    const ranking = serverFixture();
    const oldRow = { level: 2, seconds: 0, score: scoreOf(2, 0), updatedAt: 123 };
    ranking.rows.set('old-fast', { ...oldRow });
    ranking.use('new-slow');
    assert.equal((await ranking.call({ action: 'submit', level: 3, seconds: 840 })).ok, true);
    assert.equal(ranking.rows.get('new-slow').score, 2520);
    assert.equal(ranking.rows.get('new-slow').score - oldRow.score, 160);
    let board = plain(await ranking.call({ action: 'list' }));
    assert.deepEqual(board.entries.map(row => [row.level, row.seconds, row.rank]), [[3, 840, 1], [2, 0, 2]]);
    assert.equal(board.self.rank, 1);
    assert.deepEqual(ranking.rows.get('old-fast'), oldRow, '读取新榜不得改写历史score');
    assert.equal((await ranking.call({ action: 'submit', level: 2, seconds: 0 })).ok, false, '历史零秒保留，新提交须拒绝');
    assert.equal((await ranking.call({ action: 'submit', level: 2, seconds: 5 })).ok, true);
    assert.equal(ranking.rows.get('new-slow').level, 3, '低关最快不能覆盖高关最慢');
    await ranking.call({ action: 'submit', level: 3, seconds: 600 });
    assert.equal(ranking.rows.get('new-slow').seconds, 600);
    await ranking.call({ action: 'submit', level: 3, seconds: 840 });
    assert.equal(ranking.rows.get('new-slow').seconds, 600, '同关较慢不能覆盖');
    ranking.use('tie');
    await ranking.call({ action: 'submit', level: 3, seconds: 600 });
    board = plain(await ranking.call({ action: 'list' }));
    assert.deepEqual(board.entries.map(row => row.rank), [1, 1, 3]);
    assert.equal(board.self.rank, 1);
    console.log('PASS 旧score原样保留、下一关840秒领先前关0秒160分、同关快者优先、长局同分并列');

    const state = new Map();
    const storage = { read: async key => state.get(key) ?? null, write: async (key, value) => { state.set(key, value); } };
    const queue = () => new client.WorldScoreSync(storage);
    server.use('queue-player');
    online = false;
    const oldPending = JSON.stringify({ level: 2, seconds: 90 });
    state.set(pendingKey, oldPending);
    await assert.rejects(() => queue().record(2, 600), /offline/);
    assert.equal(state.get(pendingKey), oldPending, '旧待传成绩不能被同关较慢的新成绩替换');
    await assert.rejects(() => queue().flush(), /offline/);
    assert.equal(state.get(pendingKey), oldPending, '断线重试必须保留旧待传成绩');
    online = true;
    await queue().flush();
    assert.deepEqual(calls.at(-1), { action: 'submit', level: 2, seconds: 90 });
    assert.equal(state.get(pendingKey), '');
    const flushedCalls = calls.length;
    await queue().flush();
    assert.equal(calls.length, flushedCalls, '确认后不得重复上传旧队列');

    state.set(pendingKey, JSON.stringify({ level: 2, seconds: 0 }));
    online = false;
    await assert.rejects(() => queue().record(3, 840), /offline/);
    const newPending = state.get(pendingKey);
    assert.deepEqual(JSON.parse(newPending), { level: 3, seconds: 840 }, '队列选最高成绩也须维持关卡优先');
    await assert.rejects(() => queue().record(2, 0), /offline/);
    await assert.rejects(() => queue().flush(), /offline/);
    assert.equal(state.get(pendingKey), newPending, '重启和低关重报不能丢失长局待传成绩');
    for (const seconds of [840.001, 841, -1, NaN, Infinity]) {
        const count = calls.length;
        await assert.rejects(() => queue().record(4, seconds), /无效通关成绩/);
        assert.equal(state.get(pendingKey), newPending);
        assert.equal(calls.length, count);
    }
    online = true;
    legacyServer = true;
    await assert.rejects(() => queue().flush(), /无效通关成绩/);
    assert.equal(state.get(pendingKey), newPending, '线上旧函数拒绝长局时须保留待传成绩');
    legacyServer = false;
    await queue().flush();
    assert.equal(server.rows.get('queue-player').seconds, 840);
    assert.equal(state.get(pendingKey), '');
    state.set(pendingKey, JSON.stringify({ level: 4, seconds: 841 }));
    const corrupt = state.get(pendingKey), count = calls.length;
    await assert.rejects(() => queue().flush(), /待同步成绩损坏/);
    assert.equal(state.get(pendingKey), corrupt);
    assert.equal(calls.length, count);
    console.log('PASS 旧待传键/旧成绩保留、840秒断线及旧服务端拒绝后可重试、确认后清除、越界队列不上传');
} finally {
    globalThis.wx = previousWx;
}

// 中文注释：真实好友桥接和开放数据域脚本串联；主域不读取好友数据。
const key = 'majing_friend_best_v1', writes = [], drawn = [], sent = [];
let onMessage, current = JSON.stringify({ level: 2, seconds: 90 }), friends = [];
const canvas = { width: 640, height: 960, getContext: () => ({
    measureText: value => ({ width: Array.from(value).length * 25 }),
    clearRect() {}, fillRect() {}, fillText: text => drawn.push(text), beginPath() {}, arc() {}, fill() {},
}) };
const wx = { getSharedCanvas: () => canvas, onMessage: callback => { onMessage = callback; },
    getUserCloudStorage: ({ keyList, success }) => {
        assert.deepEqual(plain(keyList), [key]);
        success({ KVDataList: current ? [{ key, value: current }] : [] });
    },
    setUserCloudStorage: ({ KVDataList, success }) => {
        assert.equal(KVDataList[0].key, key);
        current = KVDataList[0].value; writes.push(JSON.parse(current)); success();
    },
    getFriendCloudStorage: ({ success }) => success({ data: friends }),
};
vm.runInNewContext(fs.readFileSync(new URL('../build-templates/wechatgame/openDataContext/index.js', import.meta.url), 'utf8'),
    { wx, console }, { filename: 'openDataContext/index.js' });
const send = data => onMessage({ type: 'majing-friend-rank-v1', ...data });
const drain = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
globalThis.wx = { getOpenDataContext: () => ({ postMessage: data => { sent.push(data); onMessage(data); } }) };
try {
    const bridge = FriendLeaderboard.Instance;
    bridge.recordWin(2, 600);
    await drain();
    assert.deepEqual(JSON.parse(current), { level: 2, seconds: 90 }, '旧好友托管快成绩须保留');
    for (const [level, seconds] of [[3, 840], [3, 600], [4, 360.01]]) bridge.recordWin(level, seconds);
    await drain();
    assert.deepEqual(writes, [{ level: 3, seconds: 840 }, { level: 3, seconds: 600 }, { level: 4, seconds: 361 }]);
    assert.equal(sent.at(-1).seconds, 361, '好友桥接应向上取整');
    const before = sent.length;
    for (const seconds of [840.001, 841, -1, NaN, Infinity]) bridge.recordWin(5, seconds);
    assert.equal(sent.length, before, '好友主域应拒绝超过840秒');
    send({ action: 'record', level: 5, seconds: 841 });
    send({ action: 'record', level: 5, seconds: 600.1 });
    await drain();
    assert.equal(writes.length, 3, '开放数据域应独立拒绝越界和非整数');
    bridge.recordWin(5, 839.001);
    await drain();
    assert.deepEqual(writes.at(-1), { level: 5, seconds: 840 });

    const friend = (nickname, level, seconds) => ({ nickname, KVDataList: [{ key, value: JSON.stringify({ level, seconds }) }] });
    friends = [friend('前关最快', 2, 0), friend('同关旧分', 3, 360), friend('同关长局', 3, 600),
        friend('下一关最慢', 4, 840), friend('越界成绩', 5, 841)];
    send({ action: 'show' });
    await drain();
    const names = friends.map(row => row.nickname);
    assert.deepEqual(drawn.filter(value => names.includes(value)), ['下一关最慢', '同关旧分', '同关长局', '前关最快']);
    assert.ok(drawn.includes('4关 · 840秒'));
    send({ action: 'hide' });
    console.log('PASS 好友主域→开放域：361/600/840秒托管、旧数据保留、越界拒绝、好友榜展示与排序');
} finally {
    globalThis.wx = previousWx;
}

console.log('PASS 排行榜840秒兼容专项全部通过（纯本地，未部署、未联网写数据）');

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// 中文注释：用内存云数据库验证身份、最高成绩和同关时间排序；真实云端仍需微信环境联调。
const rows = new Map();
let openid = 'player-a';
const read = id => {
    if (!rows.has(id)) throw Object.assign(new Error('document.get:fail -501001 resource system error. Document not found'), { errCode: -501001 });
    return { data: { _id: id, ...rows.get(id) } };
};
const doc = id => ({
    get: async () => read(id),
    set: async ({ data }) => { rows.set(id, data); },
    update: async ({ data }) => { rows.set(id, { ...rows.get(id), ...data }); },
});
const scores = {
    doc,
    where: ({ score, level }) => ({
        orderBy: () => ({ limit: () => ({ get: async () => ({ data: [...rows]
            .map(([id, data]) => ({ _id: id, ...data }))
            .filter(row => row.level > (level?.gt ?? -1))
            .sort((a, b) => b.score - a.score).slice(0, 50) }) }) }),
        count: async () => ({ total: [...rows.values()].filter(row => row.score > score.gt && row.level > (level?.gt ?? -1)).length }),
    }),
};
const db = { collection: () => scores, command: { gt: value => ({ gt: value }) }, runTransaction: async callback => callback(db) };
const cloud = { DYNAMIC_CURRENT_ENV: 'test', init: () => {}, database: () => db, getWXContext: () => ({ OPENID: openid }) };
const exports = {};
runInNewContext(readFileSync(new URL('../cloudfunctions/worldLeaderboard/index.js', import.meta.url), 'utf8'),
    { require: name => { assert.equal(name, 'wx-server-sdk'); return cloud; }, exports, console, Date });
const call = event => exports.main(event);

openid = '';
assert.equal((await call({ action: 'list' })).error, '微信身份不可用');
openid = 'player-a';
assert.equal((await call({ action: 'submit', level: 0, seconds: 10 })).ok, false);
assert.equal((await call({ action: 'profile', profile: { nickname: '', avatarUrl: 'https://thirdwx.qlogo.cn/a.png' } })).ok, false);
assert.equal((await call({ action: 'profile', profile: { nickname: '测试玩家', avatarUrl: 'https://evil.example/a.png' } })).ok, false);
assert.equal((await call({ action: 'profile', profile: { nickname: '测试玩家', avatarUrl: 'https://thirdwx.qlogo.cn/a.png' } })).ok, true);
assert.equal((await call({ action: 'list' })).entries.length, 0, '未通关玩家资料不得虚占世界榜');
assert.equal((await call({ action: 'submit', level: 2, seconds: 180 })).ok, true);
assert.equal(rows.get('player-a').nickname, '测试玩家');
assert.equal((await call({ action: 'submit', level: 1, seconds: 1 })).ok, true);
assert.equal(rows.get('player-a').level, 2, '低关快成绩不能覆盖高关成绩');
assert.equal((await call({ action: 'submit', level: 2, seconds: 90 })).ok, true);
assert.equal(rows.get('player-a').seconds, 90, '同关更短时间必须覆盖');
openid = 'player-b';
assert.equal((await call({ action: 'submit', level: 3, seconds: 360 })).ok, true);
openid = 'player-c';
assert.equal((await call({ action: 'submit', level: 2, seconds: 90 })).ok, true);
const list = await call({ action: 'list' });
assert.equal(list.ok, true);
assert.deepEqual(list.entries.map(row => [row.level, row.seconds, row.rank]), [[3, 360, 1], [2, 90, 2], [2, 90, 2]]);
assert.equal(list.entries.find(row=>row.name==='测试玩家')?.level, 2);
assert.equal(list.entries.find(row=>row.name==='测试玩家')?.avatarUrl,'https://thirdwx.qlogo.cn/a.png');
assert.equal(list.self.rank, 2, '同分玩家应并列');
console.log('World leaderboard mock checks passed: auth, input, best-score, ordering, tie, own rank.');

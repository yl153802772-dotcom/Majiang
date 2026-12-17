import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../build-templates/wechatgame/openDataContext/index.js', import.meta.url), 'utf8');
const writes = [];
const calls = [];
let message;
let current = '';
let friends = [];
const images = [];
const canvas = { width: 640, height: 960, getContext: () => ({
    clearRect: () => calls.push('clear'), fillRect: () => {}, fillText: value => calls.push(value),
    measureText: value => ({ width: Array.from(value).length * 25 }),
    beginPath: () => {}, arc: () => {}, fill: () => {}, save: () => {}, clip: () => {},
    drawImage: () => calls.push('avatar'), restore: () => {},
    set fillStyle(_) {}, set font(_) {}, set textAlign(_) {},
}) };
const wx = {
    getSharedCanvas: () => canvas,
    createImage: () => { const image = {}; images.push(image); return image; },
    onMessage: callback => { message = callback; },
    getUserCloudStorage: ({ success }) => success({ KVDataList: current ? [{ key: 'majing_friend_best_v1', value: current }] : [] }),
    setUserCloudStorage: ({ KVDataList, success }) => { current = KVDataList[0].value; writes.push(JSON.parse(current)); success(); },
    getFriendCloudStorage: ({ success }) => success({ data: friends }),
};
vm.runInNewContext(source, { wx, Promise, Number, JSON, String }, { filename: 'openDataContext/index.js' });
const send = data => message({ type: 'majing-friend-rank-v1', ...data });
const drain = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };

send({ action: 'record', level: 2, seconds: 100 });
send({ action: 'record', level: 1, seconds: 1 });
send({ action: 'record', level: 2, seconds: 90 });
send({ action: 'record', level: 2, seconds: 120 });
send({ action: 'record', level: 3, seconds: -1 });
await drain();
assert.deepEqual(writes.map(row => `${row.level}:${row.seconds}`), ['2:100', '2:90']);
friends = [
    { nickname: '较慢', KVDataList: [{ key: 'majing_friend_best_v1', value: '{"level":2,"seconds":110}' }] },
    { nickname: '较快', avatarUrl: 'https://thirdwx.qlogo.cn/a.png', KVDataList: [{ key: 'majing_friend_best_v1', value: '{"level":2,"seconds":90}' }] },
    { nickname: '较高关', KVDataList: [{ key: 'majing_friend_best_v1', value: '{"level":3,"seconds":300}' }] },
    { nickname: '无成绩', KVDataList: [] },
];
send({ action: 'show' });
await drain();
const ordered = calls.filter(value => ['较慢', '较快', '较高关'].includes(value));
assert.deepEqual(ordered, ['较高关', '较快', '较慢']);
assert.ok(!calls.includes('无成绩'));
assert.ok(!calls.includes('好友排名') && !calls.includes('最高关卡 · 同关用时'), '数据画布不能重复绘制主域表头');
assert.equal(images.length, 1);
images[0].onload();
assert.ok(calls.includes('avatar'));
send({ action: 'hide' });
assert.equal(calls.at(-1), 'clear');
const before = calls.length;
images[0].onload();
assert.equal(calls.length, before, '隐藏后不能再绘制头像');
friends = [{ nickname: '很长的微信玩家名字需要被截断', KVDataList: [{ key: 'majing_friend_best_v1', value: '{"level":888,"seconds":840}' }] }];
send({ action: 'show' });
await drain();
const shortName = calls.find(value => typeof value === 'string' && value.endsWith('…') && value.startsWith('很'));
assert.ok(shortName && Array.from(shortName).length * 25 <= 640 - 26 - Array.from('888关 · 840秒').length * 25 - 160,
    '长昵称应为成绩列预留空间');
console.log('Friend leaderboard open-data tests passed: personal best, queue, rank order, avatar, hide.');

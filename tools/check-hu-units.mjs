/** 独立牌型夹具检查胡牌奖励的3/4张单位及5/7/8张残局，不以规划器返回成功作唯一预期。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadTypeScript } from './typescript.mjs';
const require = createRequire(import.meta.url), { ts } = loadTypeScript();
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, f);
const { selectUltimateTargets, isUltimateUnit } = require('../assets/Game/Domain/UltimateResolver.ts');
const { planEndgame, settleUltimate, verifyClearingRoute } = require('../assets/Game/Domain/EndgamePlanner.ts');
const { selectPairCleanupTargets } = require('../assets/Game/Domain/HandResolver.ts');
const card = (suit, rank) => ({ suit, rank });
function fixture(specs) {
    const input = specs.length % 2 ? specs.concat({ kind: 'single', cards: [card('tiao', 9)], location: 'removed' }) : specs;
    const blocks = input.map((s, i) => {
        const id = 'B' + String(i + 1).padStart(2, '0'), groupId = 'G' + String(Math.floor(i / 2) + 1).padStart(2, '0');
        return { definition: { id, groupId, kind: s.kind, cards: s.cards },
            placement: { blockId: id, x: 0, y: 0, layer: 1, blockedBy: [], coveredBy: [] },
            location: s.location ?? 'board', enterOrder: s.location === 'buffer' ? i + 1 : null };
    });
    const groups = Array.from({ length: blocks.length / 2 }, (_, i) => {
        const pair = blocks.slice(i * 2, i * 2 + 2), board = pair.filter(b => b.location === 'board').length;
        return { definition: { id: pair[0].definition.groupId, blockIds: pair.map(b => b.definition.id) },
            integrity: board === 2 ? 'intact' : board ? 'broken' : 'removed', everBroken: board < 2 };
    });
    return { phase: 'Collecting', blocks, groups, bufferIds: blocks.filter(b => b.location === 'buffer').map(b => b.definition.id),
        melds: [], logicalLocks: [], bufferCapacity: 6,
        inventory: { blockIds: blocks.map(b => b.definition.id), groupIds: groups.map(g => g.definition.id),
            totalTiles: blocks.reduce((n, b) => n + b.definition.cards.length, 0), maxCopies: 4 } };
}
const chi = [{ kind: 'single', cards: [card('wan', 1)] },
    { kind: 'sequencePair', cards: [card('wan', 2), card('wan', 3)] }];
const kong = (suit, rank) => Array.from({ length: 2 }, () => ({ kind: 'identicalPair', cards: [card(suit, rank), card(suit, rank)] }));
const liveCount = p => p.blocks.filter(b => b.location === 'board' || b.location === 'buffer')
    .reduce((n, b) => n + b.definition.cards.length, 0);
for (const [count, specs] of [[7, [...chi, ...kong('tong', 4)]], [8, [...kong('wan', 2), ...kong('tong', 4)]]]) {
    const p = fixture(specs), targets = selectUltimateTargets(p, 5), plan = planEndgame(p, targets, [], true);
    assert.equal(liveCount(p), count);
    assert.equal(targets.length, 2);
    for (const t of targets) assert.ok(isUltimateUnit(t.blocks[0].definition, t.blocks[1].definition));
    assert.ok(plan);
    assert.equal(plan.targets.reduce((n, t) => n + t.blocks.reduce((sum, b) => sum + b.definition.cards.length, 0), 0), count);
    assert.equal(settleUltimate(p, plan.targets, []).phase, 'Won');
}
const five = fixture([...chi, { kind: 'identicalPair', cards: [card('tong', 7), card('tong', 7)] }]);
assert.equal(liveCount(five), 5);
assert.equal(planEndgame(five, selectUltimateTargets(five, 1), [], true), null, '不能为了清3张留下无法独立消除的2张');
const fiveAndBuffer = fixture([...chi,
    { kind: 'identicalPair', cards: [card('tong', 7), card('tong', 7)] },
    { kind: 'single', cards: [card('tong', 7)], location: 'buffer' }]);
const safe = planEndgame(fiveAndBuffer, selectUltimateTargets(fiveAndBuffer, 1), [], true);
assert.ok(safe, '桌面5张+槽内1张时有3+3的真实解法');
assert.equal(liveCount(safe.next), 3);
assert.equal(verifyClearingRoute(safe.next, safe.route), true);
const invalid = fixture([{ kind: 'single', cards: [card('tong', 9)] }, chi[1]]);
assert.equal(selectUltimateTargets(invalid, 5).length, 0, '原组完整但当前牌面不匹配，不能作为奖励单位');
assert.throws(() => settleUltimate(invalid, [{ groupId: 'G01', layer: 1, blocks: invalid.blocks.map(b => ({ definition: b.definition, placement: b.placement })) }], []));
assert.deepEqual(selectPairCleanupTargets(five, { pairKind: 'doubleBlock', blockIds: ['B03'], cards: [card('tong', 7), card('tong', 7)] }), []);
assert.throws(() => settleUltimate(five, [], [{ sourceGroupId: 'G01', blockId: 'B01', previousLocation: 'board', cards: chi[0].cards }]));
for (const [kind, cards, expected] of [
    ['single', [card('tong', 7)], 3],
    ['identicalPair', [card('tong', 7), card('tong', 7)], 4],
]) for (const location of ['board', 'buffer']) {
    const p = fixture([{ kind: 'identicalPair', cards: [card('tong', 7), card('tong', 7)] }, { kind, cards, location }]);
    const paired = { ...p, blocks: p.blocks.map((b, index) => index === 0 ? { ...b, location: 'pair', enterOrder: 1 } : b) };
    const pair = { pairKind: 'doubleBlock', blockIds: ['B01'], cards: [card('tong', 7), card('tong', 7)] };
    const cleanup = selectPairCleanupTargets(paired, pair);
    assert.equal(cleanup.length, 1, `合法${expected}张整组收尾，伙伴在${location}`);
    assert.equal(pair.cards.length + cleanup[0].cards.length, expected);
    assert.equal(settleUltimate(paired, [], cleanup).phase, 'Won');
    assert.throws(() => settleUltimate(paired, [], [...cleanup, ...cleanup]));
    assert.throws(() => settleUltimate(paired, [], [{ ...cleanup[0], cards: [card('wan', 1)] }]));
    const mismatch = { ...paired, blocks: paired.blocks.map((b, index) => index === 1
        ? { ...b, definition: { ...b.definition, cards: cards.map(c => ({ ...c, suit: 'wan' })) } } : b) };
    assert.deepEqual(selectPairCleanupTargets(mismatch, pair), [], '同组但不同牌面，不得删除伙伴');
    assert.throws(() => settleUltimate(mismatch, [], cleanup));
}
console.log('PASS 合法3/4张奖励单位、5/7/8张残局、桌面+槽内联合证明、合法将牌整组收尾及非法伙伴拒绝');

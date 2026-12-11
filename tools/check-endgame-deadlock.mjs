/** 中文注释：从真实48张库存构造合法残局；不再依赖胡牌奖励策略决定的历史点击路径。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadTypeScript } from './typescript.mjs';

const require = createRequire(import.meta.url), { ts } = loadTypeScript();
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, file);
const { generateLevel } = require('../assets/Game/Config/GeneratedLevel.ts');
const { GameSession } = require('../assets/Game/Application/GameSession.ts');
const { simulateEndgameMove, planResidualRepair, proveClearingRoute, verifyClearingRoute } =
    require('../assets/Game/Domain/EndgamePlanner.ts');
const { assertPositionInvariants, deriveGroupState } = require('../assets/Game/Domain/GameState.ts');
const { findBufferedKongRepairs } = require('../assets/Game/Domain/TailRepartition.ts');
const { evaluateTerminal } = require('../assets/Game/Domain/TerminalRules.ts');
const { canSelect } = require('../assets/Game/Domain/BoardRules.ts');
const { cardKey } = require('../assets/Game/Domain/CardTypes.ts');

// 中文注释：留存旧path日志用于追溯。新Hu仅允许将牌与伙伴合成合法碰/杠整组收尾，旧路径不再作稳定死局夹具。
// 不重跑旧seed，也不通过改余牌断言数字迁就新的胡牌策略。
const legacyPaths = [
    { seed: 11, scenario: 'three-tiles', path: ['B29','B30','B27','B28','B25','B26','B23','B24','B21','B22',
        'B19','B20','B17','B18','B15','B16','B13','B14','B11','B12','B03','B06','B10'] },
    { seed: 20, scenario: 'tenpai', path: ['B29','B30','B27','B28','B25','B26','B23','B24','B21','B22',
        'B19','B20','B17','B18','B15','B16','B13','B14','B11','B12','B10','B09','B08','B07','B06','B04','B05'] },
    { seed: 5, scenario: 'buffered-kong', path: ['B29','B30','B27','B28','B25','B26','B23','B24','B21','B22',
        'B19','B20','B17','B15','B16','B13','B14','B11','B12','B05','B07','B08','B09','B06','B10'] },
    { seed: 11, scenario: 'orphan', path: ['B29','B30','B27','B28','B25','B26','B23','B24','B21','B22',
        'B19','B20','B17','B18','B15','B16','B13','B14','B11','B12','B06','B08','B03','B05','B04','B07'] },
];
console.log('NOTE 旧路径仅作历史日志，不作为稳定fixture：' + JSON.stringify(legacyPaths));

const level = generateLevel(2, 1).level;
const sessions = [];
let serial = 0;
function createSession(label, sessionLevel = level) {
    const session = new GameSession({ level: sessionLevel, nextSessionId: () => label + '-' + (++serial) });
    sessions.push(session); return session;
}
const source = createSession('fixture-source').position;
assertSafePosition(source);
assert.equal(source.inventory.totalTiles, 48);
const sourceJson = JSON.stringify(source);
const stock = position => {
    const counts = new Map();
    for (const block of position.blocks) if (!block.retired) for (const card of block.definition.cards) {
        const key = cardKey(card); counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts).sort(([a], [b]) => a.localeCompare(b));
};
const live = position => position.blocks.filter(block => ['board', 'buffer'].includes(block.location));
const tiles = position => live(position).reduce((sum, block) => sum + block.definition.cards.length, 0);
const byId = new Map(source.blocks.map(block => [block.definition.id, block]));

/** 独立按真实牌面判定吃/碰/杠，不通过修复器反推夹具是否合法。 */
function meldKind(cards) {
    if (![3, 4].includes(cards.length) || !cards.every(card => card.suit === cards[0].suit)) return null;
    if (cards.every(card => card.rank === cards[0].rank)) return cards.length === 4 ? 'kong' : 'peng';
    if (cards.length === 3) {
        const ranks = cards.map(card => card.rank).sort((a, b) => a - b);
        if (ranks[1] === ranks[0] + 1 && ranks[2] === ranks[1] + 1) return 'chi';
    }
    return null;
}

function fixture({ board = [], buffer = [], meldGroups = [], from = source }) {
    const originalById = new Map(from.blocks.map(block => [block.definition.id, block]));
    const melds = meldGroups.map((group, index) => {
        const blocks = group.definition.blockIds.map(id => originalById.get(id));
        const cards = blocks.flatMap(block => block.definition.cards);
        const kind = meldKind(cards);
        assert.ok(kind, '四副记录必须来自真实合法原组');
        return { meldId: 'fixture-M' + (index + 1), kind, blockIds: blocks.map(block => block.definition.id), cards };
    });
    assert.ok(melds.length === 0 || melds.length === 4);
    const meldIds = melds.flatMap(meld => meld.blockIds);
    const activeIds = [...board, ...buffer, ...meldIds];
    assert.equal(new Set(activeIds).size, activeIds.length, 'live和meld不能复用实体');
    assert.ok(activeIds.every(id => originalById.has(id)));
    const orders = new Map([...meldIds, ...buffer].map((id, index) => [id, index + 1]));
    const blocks = from.blocks.map(block => {
        const { pile, ...placement } = block.placement;
        const id = block.definition.id;
        return { ...block, definition: block.definition, placement: { ...placement, blockedBy: [], coveredBy: [] },
            location: board.includes(id) ? 'board' : buffer.includes(id) ? 'buffer' : meldIds.includes(id) ? 'meld' : 'removed',
            enterOrder: orders.get(id) ?? null };
    });
    const indexed = new Map(blocks.map(block => [block.definition.id, block]));
    let position = { ...from, phase: melds.length === 4 ? 'Tenpai' : 'Collecting', blocks,
        groups: from.groups.map(group => deriveGroupState(group, indexed)), bufferIds: buffer, melds, logicalLocks: [] };
    const terminal = evaluateTerminal(position, false).terminal;
    if (terminal?.outcome === 'Lost') position = { ...position, phase: 'Lost' };
    assert.equal(position.inventory, from.inventory, '不允许改库存元数据掩盖不合法牌数');
    assert.deepEqual(position.blocks.map(block => block.definition), from.blocks.map(block => block.definition));
    assert.deepEqual(stock(position), stock(from));
    assert.ok(position.blocks.every(block => !block.placement.pile && block.placement.coveredBy.length === 0));
    assertSafePosition(position);
    for (const id of board) assert.equal(canSelect(position, id).legal, true);
    return position;
}

function inject(session, position) {
    // 白盒只注入合法的非胜利起点；后续select、修复、结算及Won全部由正式GameSession执行。
    assert.notEqual(position.phase, 'Won');
    assertSafePosition(position);
    session.position = position;
    session.awaitingDealPose = false;
    session.snapshot = session.buildSnapshot(position, session.getSnapshot().sessionId, 0);
    return session;
}

function checkedThreeTileRepair(name, position, selectIds) {
    assert.equal(tiles(position), 3);
    assert.equal(live(position).filter(block => block.definition.kind === 'single').length, 1);
    assert.equal(live(position).filter(block => block.definition.cards.length === 2).length, 1);
    const beforeJson = JSON.stringify(position);
    assert.equal(proveClearingRoute(position, { remaining: 200, visited: 0 }), null, '原始三张确实没有未经修复的清桌路线');
    const plan = planResidualRepair(position);
    assert.ok(plan, '三张残局必须获得经过证明的修复路线');
    assert.equal(plan.changes.length, 2, '一张可见牌与一张removed donor等量交换');
    const changedLive = plan.changes.filter(change => live(position).some(block => block.definition.id === change.blockId));
    const changedDonors = plan.changes.filter(change => position.blocks.some(block => block.location === 'removed' && block.definition.id === change.blockId));
    assert.equal(changedLive.length, 1);
    assert.equal(changedDonors.length, 1);
    assert.equal(position.blocks.find(block => block.definition.id === changedDonors[0].blockId).definition.kind, 'single');
    for (const change of plan.changes) {
        assert.equal(change.before.cards.filter((card, index) => cardKey(card) !== cardKey(change.after.cards[index])).length, 1);
    }
    assert.deepEqual(stock(plan.next), stock(source));
    assert.equal(plan.next.inventory, source.inventory);
    assertSafePosition(plan.next);
    assert.equal(verifyClearingRoute(plan.next, plan.route), true);
    assert.equal(JSON.stringify(position), beforeJson, '搜索与修复不能修改旧状态');

    const session = inject(createSession(name), position), events = [];
    for (const id of selectIds) {
        assert.notEqual(session.getSnapshot().phase, 'Won', '禁止提前伪造胜利跳过必要选牌');
        const result = session.dispatch({ kind: 'select', sessionId: session.getSnapshot().sessionId, blockId: id });
        assert.equal(result.accepted, true, `正式会话选牌 ${id} 必须成功`);
        assertSafePosition(session.position);
        assert.deepEqual(stock(session.position), stock(source));
        events.push(...result.events);
    }
    assert.ok(events.some(event => event.kind === 'endgame-planned' && event.payload.changes.length === 2));
    assert.ok(events.some(event => event.kind === 'combination-resolved'));
    assert.ok(events.some(event => event.kind === 'session-ended' && event.payload.outcome === 'Won'));
    assert.equal(session.getSnapshot().phase, 'Won');
    assert.equal(session.getSnapshot().board.length, 0);
    assert.equal(session.getSnapshot().buffer.length, 0);
    assert.equal(session.getSnapshot().audit.totalTileCount, 48);
    assert.equal(JSON.stringify(position), beforeJson);
    console.log('PASS ' + name + '：库存守恒、原局无解、修复路线证明、正式select至Won');
    return { name, live: live(position).map(block => block.definition.id), changes: plan.changes.map(change => change.blockId) };
}

try {
    // 从真实素材选一单一顺子双块；removed单牌donor可补成吃，但初始牌面必须不匹配。
    let material;
    for (const single of source.blocks.filter(block => block.definition.kind === 'single')) {
        for (const double of source.blocks.filter(block => block.definition.kind === 'sequencePair')) {
            if (meldKind([...single.definition.cards, ...double.definition.cards])) continue;
            const donor = source.blocks.find(block => block !== single && block.definition.kind === 'single'
                && meldKind([...block.definition.cards, ...double.definition.cards]));
            if (donor) { material = { single, double, donor }; break; }
        }
        if (material) break;
    }
    assert.ok(material, '真实48张牌必须存在一单一双不匹配且有合法removed donor的素材');
    const { single, double, donor } = material;
    const singleId = single.definition.id, doubleId = double.definition.id;
    const three = fixture({ board: [singleId, doubleId] });
    const threeReport = checkedThreeTileRepair('三张残局', three, [singleId, doubleId]);

    const excluded = new Set([singleId, doubleId, donor.definition.id]);
    const meldGroups = source.groups.filter(group => group.definition.blockIds.every(id => !excluded.has(id))
        && meldKind(group.definition.blockIds.flatMap(id => byId.get(id).definition.cards))).slice(0, 4);
    assert.equal(meldGroups.length, 4);
    const tenpai = fixture({ board: [singleId], buffer: [doubleId], meldGroups });
    assert.equal(tenpai.phase, 'Tenpai');
    assert.equal(tenpai.melds.length, 4);
    assert.equal(tenpai.blocks.find(block => block.definition.id === donor.definition.id).location, 'removed');
    const tenpaiReport = checkedThreeTileRepair('四副已成的三张待将残局', tenpai, [singleId]);

    // 四张仍要求两块真实sequencePair和两次等量交换。seed=1不足时只补旧回归的seed=5库存。
    const testedFourPairs = [];
    function findFourMaterial(from, sessionLevel, seed) {
        assertSafePosition(from);
        assert.equal(from.inventory.totalTiles, 48);
        const sequences = from.blocks.filter(block => block.definition.kind === 'sequencePair');
        for (let first = 0; first < sequences.length; first++) for (let second = first + 1; second < sequences.length; second++) {
            const ids = [sequences[first].definition.id, sequences[second].definition.id];
            const precursor = fixture({ board: [ids[1]], buffer: [ids[0]], from });
            const raw = simulateEndgameMove(precursor, ids[1]);
            assert.ok(raw);
            assert.equal(tiles(raw), 4);
            assert.equal(raw.blocks.filter(block => block.location === 'board').length, 0);
            assert.equal(raw.bufferIds.length, 2);
            assert.ok(live(raw).every(block => block.definition.kind === 'sequencePair'));
            assertSafePosition(raw);
            // 正式select在提交Lost前检查这一瞬态；这里不将未结算瞬态冒充稳定fixture。
            const changes = findBufferedKongRepairs({ ...raw, phase: 'Collecting' });
            testedFourPairs.push({ seed, ids, changes: changes?.length ?? 0 });
            if (changes?.length === 4) return { from, sessionLevel, seed, precursor, raw, ids, changes };
        }
        return null;
    }
    let fourMaterial = findFourMaterial(source, level, 1);
    if (!fourMaterial) {
        console.log('NOTE seed=1无两块可修复顺子双牌，补用seed=5真实48张库存；原始cards保持不变。');
        const fourLevel = generateLevel(2, 5).level;
        fourMaterial = findFourMaterial(createSession('four-source', fourLevel).position, fourLevel, 5);
    }
    assert.ok(fourMaterial, '真实seed=1/5中必须存在仅需两次等量交换的四张素材；不能跳过必测用例');
    const { from: fourSource, precursor, raw, ids: fourIds } = fourMaterial;
    const fourSourceJson = JSON.stringify(fourSource), precursorJson = JSON.stringify(precursor);
    assert.equal(proveClearingRoute(precursor, { remaining: 200, visited: 0 }), null);
    assert.equal(raw.phase, 'Lost');
    assert.equal(raw.bufferIds.length, 2);
    assert.equal(raw.blocks.filter(block => block.location === 'board').length, 0);
    assert.equal(raw.blocks.filter(block => block.location === 'removed').length, fourSource.blocks.length - 2);
    const fourSession = inject(createSession('buffered-kong', fourMaterial.sessionLevel), precursor);
    const fourResult = fourSession.dispatch({ kind: 'select', sessionId: fourSession.getSnapshot().sessionId, blockId: fourIds[1] });
    assert.equal(fourResult.accepted, true);
    assertSafePosition(fourSession.position);
    assert.deepEqual(stock(fourSession.position), stock(fourSource));
    const repairEvent = fourResult.events.find(event => event.kind === 'endgame-planned');
    assert.ok(repairEvent);
    assert.equal(repairEvent.payload.changes.length, 4, '必须保留连续两次等量交换的回归要求');
    assert.equal(repairEvent.payload.changes.filter(change => fourIds.includes(change.blockId)).length, 2);
    assert.equal(repairEvent.payload.changes.filter(change => raw.blocks.some(block => block.definition.id === change.blockId && block.location === 'removed')).length, 2);
    for (const change of repairEvent.payload.changes) {
        assert.equal(change.before.cards.filter((card, index) => cardKey(card) !== cardKey(change.after.cards[index])).length, 1);
    }
    const kongEvent = fourResult.events.find(event => event.kind === 'combination-resolved');
    assert.ok(kongEvent);
    assert.equal(kongEvent.payload.meld.kind, 'kong');
    assert.equal(kongEvent.payload.meld.cards.length, 4);
    assert.equal(meldKind(kongEvent.payload.meld.cards), 'kong');
    assert.equal(fourResult.snapshot.phase, 'Won');
    assert.equal(fourResult.snapshot.board.length, 0);
    assert.equal(fourResult.snapshot.buffer.length, 0);
    assert.equal(fourResult.snapshot.audit.totalTileCount, 48);
    assert.ok(fourResult.events.some(event => event.kind === 'session-ended' && event.payload.outcome === 'Won'));
    assert.equal(JSON.stringify(fourSource), fourSourceJson);
    assert.equal(JSON.stringify(precursor), precursorJson);
    const fourReport = { status: 'passed', seed: fourMaterial.seed, live: fourIds, testedPairs: testedFourPairs };
    console.log('PASS 四张双sequencePair残局：两次等量交换、实际杠牌、库存守恒、正式select清桌');

    const orphan = fixture({ board: [singleId] });
    assert.equal(tiles(orphan), 1);
    assert.equal(proveClearingRoute(orphan, { remaining: 200, visited: 0 }), null);
    assert.equal(planResidualRepair(orphan), null, '孤牌不能假配对或凭空补牌');
    const orphanSession = inject(createSession('orphan'), orphan);
    const orphanResult = orphanSession.dispatch({ kind: 'select', sessionId: orphanSession.getSnapshot().sessionId, blockId: singleId });
    assert.equal(orphanResult.accepted, true);
    assertSafePosition(orphanSession.position);
    assert.deepEqual(stock(orphanSession.position), stock(source));
    assert.equal(orphanResult.snapshot.terminal?.reason, 'no-legal-moves');
    assert.equal(orphanResult.snapshot.phase, 'Lost');
    assert.equal(orphanResult.snapshot.stalled, false);
    assert.equal(orphanResult.snapshot.occupiedSlots, 1);
    assert.equal(orphanResult.snapshot.board.length, 0);
    assert.equal(orphanResult.snapshot.buffer.length, 1);
    assert.ok(orphanResult.events.some(event => event.kind === 'session-ended' && event.payload.outcome === 'Lost'));
    console.log('PASS 孤牌正常结算Lost/no-legal-moves，不伪造胜利');
    assert.equal(JSON.stringify(source), sourceJson, '真实初始RulesPosition保持不变');
    console.log(JSON.stringify({ generated: { level: 2, seed: 1, tiles: 48 }, threeReport, tenpaiReport, fourReport,
        orphan: 'passed', archivedPaths: legacyPaths.length }, null, 2));
} finally {
    for (const session of sessions) session.dispose();
}

function assertSafePosition(position) {
    return assertPositionInvariants(position, position.inventory ? require('../assets/Game/Domain/EndgamePlanner.ts').isSafeWinningPair : undefined);
}

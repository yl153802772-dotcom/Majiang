import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadTypeScript } from './typescript.mjs';

const require = createRequire(import.meta.url);
const { ts } = loadTypeScript();
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, file);
const { canSelect, inheritBoardExposure } = require('../assets/Game/Domain/BoardRules.ts');
const { generateDailyLevel } = require('../assets/Game/Config/DailyConfig.ts');
const { GameSession } = require('../assets/Game/Application/GameSession.ts');

function tile(id, x, y, depth, double = false) {
    return {
        definition: { id, groupId: 'G01', kind: double ? 'identicalPair' : 'single',
            cards: Array.from({ length: double ? 2 : 1 }, () => ({ suit: 'wan', rank: 1 })) },
        location: 'board', enterOrder: null,
        placement: { blockId: id, x, y, layer: 1, blockedBy: [], pile: { x, y, depth, width: 86, angle: 0, tilt: 0, joined: double } },
    };
}
const position = blocks => ({ blocks, phase: 'Collecting', groups: [], bufferIds: [], melds: [], logicalLocks: [] });
const move = (block, patch) => ({ ...block, placement: { ...block.placement, pile: { ...block.placement.pile, ...patch } } });

let comparisons = 0;
function verify(prev, next) {
    inheritBoardExposure(prev, next);
    const recalculated = { ...next, blocks: next.blocks.slice() };
    if (recalculated.blocks.length) assert.notEqual(recalculated.blocks, next.blocks);
    for (const block of next.blocks) {
        const id = block.definition.id;
        assert.deepEqual(canSelect(next, id), canSelect(recalculated, id), id);
        comparisons++;
    }
}

const lower = tile('lower', 300, 300, 20);
const cover = tile('cover', 300, 300, 100);
const side = tile('side', 520, 300, 60);
const initial = position([lower, cover, side]);
assert.deepEqual(canSelect(initial, 'lower'), { legal: false, reason: 'blocked' });
assert.ok(canSelect(initial, 'side').legal);
const shifted = position([lower, move(cover, { x: 520 }), side]);
verify(initial, shifted);
assert.ok(canSelect(shifted, 'lower').legal);
assert.equal(canSelect(shifted, 'side').reason, 'blocked');
const removed = position([lower, { ...shifted.blocks[1], location: 'removed' }, side]);
verify(shifted, removed);
assert.ok(canSelect(removed, 'side').legal);
const returned = position([lower, move(cover, { depth: 10 }), side]);
verify(removed, returned);
assert.ok(canSelect(returned, 'lower').legal);
const locked = { ...returned, logicalLocks: ['lower'] };
assert.equal(canSelect(locked, 'lower').reason, 'locked');
assert.equal(canSelect({ ...locked, phase: 'Lost' }, 'lower').reason, 'terminal');

for (const seed of [1, 7, 31]) {
    const session = new GameSession({ mode: 'daily', level: generateDailyLevel(seed).level, nextSessionId: () => 'occlusion-' + seed });
    let current = session.position;
    for (const block of current.blocks) canSelect(current, block.definition.id);
    for (let step = 0; step < 14; step++) {
        const next = { ...current, blocks: current.blocks.map((block, index) => {
            if (index % 17 === step % 17) return { ...block, location: block.location === 'board' ? 'removed' : 'board' };
            if ((index + step) % 11 !== 0) return block;
            const pose = block.placement.pile;
            return move(block, { x: pose.x + (step % 2 === 0 ? 13 : -9), angle: pose.angle + 23, depth: pose.depth - 74,
                ...(step % 3 === 0 ? { rotation: [0, 1, 0, 0] } : {}) });
        }) };
        verify(current, next);
        current = next;
    }
    session.dispose();
}
console.log(JSON.stringify({ incrementalExposure: 'matches full recalculation', comparisons, seeds: 3 }));

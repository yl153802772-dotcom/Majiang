/** 从可解关的最后12张分叉选牌，检查局面能正常结束或进入有证明的残局修复。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadTypeScript } from './typescript.mjs';

const require = createRequire(import.meta.url);
const { ts } = loadTypeScript();
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, file);
const { generateLevel } = require('../assets/Game/Config/GeneratedLevel.ts');
const { GameSession } = require('../assets/Game/Application/GameSession.ts');
const { canVirtualInsert } = require('../assets/Game/Domain/TerminalRules.ts');
const { assertPositionInvariants } = require('../assets/Game/Domain/GameState.ts');

let won = 0;
let lost = 0;
let repaired = 0;
let branches = 0;
const byLevel = [];
const makeRandom = seed => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
};
const liveTiles = position => position.blocks.reduce((sum, block) =>
    sum + (block.location === 'board' || block.location === 'buffer' ? block.definition.cards.length : 0), 0);

for (const [levelNumber, maxSeed, maxTrial] of [[2, 40, 20], [3, 10, 10], [7, 5, 5], [21, 2, 3], [100, 1, 2]]) {
    const levelSummary = { levelNumber, branches: 0, won: 0, lost: 0 };
    for (let seed = 1; seed <= maxSeed; seed++) {
    const generated = generateLevel(levelNumber, seed);
    for (let trial = 0; trial < maxTrial; trial++) {
        const random = makeRandom(seed * 1009 + trial * 7919);
        const session = new GameSession({ level: generated.level, nextSessionId: () => `tail-${levelNumber}-${seed}-${trial}` });
        const path = [];
        let routeIndex = 0;
        while (liveTiles(session.position) > 12 && session.getSnapshot().phase !== 'Won') {
            const blockId = generated.route[routeIndex++];
            assert.ok(blockId, `样本 ${seed}/${trial} 推荐路线提前耗尽`);
            const result = session.dispatch({ kind: 'select', sessionId: session.getSnapshot().sessionId, blockId });
            assert.equal(result.accepted, true, `样本 ${seed}/${trial} 推荐路线 ${blockId} 被拒绝`);
            path.push(blockId);
        }
        for (let step = 0; step < 18 && !session.getSnapshot().terminal; step++) {
            const choices = session.getSnapshot().board.filter(block => canVirtualInsert(session.position, block.definition.id).legal);
            assert.ok(choices.length, `样本 ${seed}/${trial} 最后${liveTiles(session.position)}张无可选牌`);
            const blockId = choices[Math.floor(random() * choices.length)].definition.id;
            const result = session.dispatch({ kind: 'select', sessionId: session.getSnapshot().sessionId, blockId });
            assert.equal(result.accepted, true, `样本 ${seed}/${trial} 尾盘 ${blockId} 被拒绝`);
            path.push(blockId);
            repaired += result.events.filter(event => event.kind === 'endgame-planned' && event.payload.changes.length > 0).length;
            assertSafePosition(session.position);
            assert.equal(result.snapshot.stalled, false, `样本 ${seed}/${trial} 最后${liveTiles(session.position)}张卡死：${JSON.stringify({
                path, phase: result.snapshot.phase, board: result.snapshot.board.map(b => b.definition),
                buffer: result.snapshot.buffer, melds: result.snapshot.melds.map(m => m.cards),
                archived: session.position.blocks.filter(b => b.location === 'removed' && !b.retired
                    && b.definition.cards.some(c => c.suit === 'tong' && (c.rank === 8 || c.rank === 9)))
                    .map(b => b.definition),
            })}`);
        }
        const phase = session.getSnapshot().phase;
        assert.ok(phase === 'Won' || phase === 'Lost', `样本 ${seed}/${trial} 未进入终局：${phase}`);
        if (phase === 'Won') { won++; levelSummary.won++; }
        else { lost++; levelSummary.lost++; }
        branches++;
        levelSummary.branches++;
        session.dispose();
    }
    }
    byLevel.push(levelSummary);
}
console.log(JSON.stringify({ branches, won, lost, repaired, byLevel }));

function assertSafePosition(position) {
    return assertPositionInvariants(position, position.inventory ? require('../assets/Game/Domain/EndgamePlanner.ts').isSafeWinningPair : undefined);
}

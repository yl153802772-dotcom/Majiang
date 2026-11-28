/** 胡牌后残局规划。纯数据、有界搜索；只有找到完整通关路线才可提交调整。 */
import type { BlockID } from './BlockTypes';
import { cardsEqual } from './CardTypes';
import type { RuleBlock, RulesPosition, UltimateTarget, PairCleanupRecord } from './GameState';
import { deriveGroupState } from './GameState';
import { chooseCandidate, matchSingleWithPair } from './CombinationResolver';
import { applyCombination, selectPairCleanupTargets } from './HandResolver';
import { calculateFan, selectUltimateTargets } from './UltimateResolver';
import { canVirtualInsert, evaluateTerminal } from './TerminalRules';
import { applySingleFaceRepair, rankSingleFaceRepairs } from './TailRepartition';
import type { FaceRepair } from './TailRepartition';
export type { FaceRepair } from './TailRepartition';

export function settleUltimate(position: RulesPosition, targets: readonly UltimateTarget[], cleanup: readonly PairCleanupRecord[]): RulesPosition {
    const erased = new Set(targets.flatMap(t => t.blocks.map(b => b.definition.id)).concat(cleanup.map(c => c.blockId)));
    const blocks = position.blocks.map(b => erased.has(b.definition.id)
        ? { ...b, location: 'removed' as const, enterOrder: null }
        : b.location === 'meld' || b.location === 'pair' ? { ...b, location: 'removed' as const } : b);
    const bufferIds = position.bufferIds.filter(id => !erased.has(id));
    const byId = new Map(blocks.map(b => [b.definition.id, b]));
    return { ...position, blocks, bufferIds, melds: [], logicalLocks: [],
        groups: position.groups.map(g => deriveGroupState(g, byId)),
        phase: !bufferIds.length && blocks.every(b => b.location !== 'board') ? 'Won' : 'Collecting' };
}

/** 搜索与真实结算共用配方、容量、大招、收尾函数；不调用规划器自身。 */
export function simulateEndgameMove(position: RulesPosition, id: BlockID, record?: (ids: readonly BlockID[]) => void): RulesPosition | null {
    if (!canVirtualInsert(position, id).legal) return null;
    const order = Math.max(0, ...position.blocks.map(b => b.enterOrder ?? 0)) + 1;
    let next: RulesPosition = { ...position, bufferIds: position.bufferIds.concat(id),
        blocks: position.blocks.map(b => b.definition.id === id ? { ...b, location: 'buffer' as const, enterOrder: order } : b) };
    const byId = new Map(next.blocks.map(b => [b.definition.id, b]));
    next = { ...next, groups: next.groups.map(g => deriveGroupState(g, byId)) };
    return settleForSearch(next, id, record);
}

function settleForSearch(position: RulesPosition, newest: BlockID | null, record?: (ids: readonly BlockID[]) => void): RulesPosition {
    let next = position;
    while (next.phase !== 'Won' && next.phase !== 'Lost') {
        const candidate = chooseCandidate(next, newest); newest = null;
        if (!candidate) break;
        record?.(candidate.blockIds);
        const step = applyCombination(next, candidate);
        if (step.winningHand) record?.(step.winningHand.pair.blockIds);
        next = step.next;
        if (step.winningHand) {
            next = settleUltimate(next, selectUltimateTargets(next, calculateFan(step.winningHand).power), selectPairCleanupTargets(next, step.winningHand.pair));
        }
    }
    const terminal = evaluateTerminal(next,false).terminal;
    if (terminal?.outcome === 'Won') return settleUltimate(next, [], []);
    if (terminal?.outcome === 'Lost') return { ...next, phase: 'Lost' };
    return next;
}

export interface SearchBudget { remaining: number; visited: number }
/** 独立重放证明：必须逐步合法且最终桌面和底槽同时清空。 */
export function verifyClearingRoute(position: RulesPosition, route: readonly BlockID[]): boolean {
    let current = position;
    for (const id of route) {
        if (current.phase === 'Won') return true;
        const next = simulateEndgameMove(current, id);
        if (!next || next.phase === 'Lost') return false;
        current = next;
    }
    return current.phase === 'Won';
}
export function findClearingRoute(position: RulesPosition, budget: SearchBudget): readonly BlockID[] | null {
    const visited = new Set<string>();
    const search = (p: RulesPosition): readonly BlockID[] | null => {
        if (p.phase === 'Won') return [];
        if (p.phase === 'Lost' || budget.remaining <= 0) return null;
        // 顺序包含于bufferIds，历史enterOrder的绝对值不影响后续比较；副牌花色影响大招，必须入键。
        const key = p.blocks.filter(b => b.location === 'board').map(b => b.definition.id).join(',') + '|' + p.bufferIds.join(',') + '|' + JSON.stringify(p.melds);
        if (visited.has(key)) return null;
        visited.add(key); budget.remaining--; budget.visited++;
        const moves = p.blocks.filter(b => b.location === 'board').map(b => {
            const next = simulateEndgameMove(p, b.definition.id);
            return { id: b.definition.id, next };
        }).filter((m): m is { id: string; next: RulesPosition } => m.next !== null && m.next.phase !== 'Lost');
        // 先尝试实际消牌，减少微信端搜索分支；同分按BlockID，确保回放确定。
        const remaining = (p: RulesPosition): number => p.blocks.filter(b => b.location === 'board' || b.location === 'buffer').length;
        const imbalance=(p:RulesPosition):number=>{const live=p.blocks.filter(b=>b.location==='board'||b.location==='buffer');const singles=live.filter(b=>b.definition.cards.length===1).length;return Math.max(0,singles-(live.length-singles)-(p.phase==='Tenpai'?2:0));};
        moves.sort((a,b) => imbalance(a.next)-imbalance(b.next)||remaining(a.next)-remaining(b.next) || a.next.bufferIds.length-b.next.bufferIds.length || a.id.localeCompare(b.id));
        for (const move of moves) { const rest = search(move.next); if (rest) return [move.id, ...rest]; }
        return null;
    };
    return search(settleForSearch(position, null));
}

interface ResidualPlan {
    readonly next: RulesPosition;
    readonly changes: readonly [] | readonly [FaceRepair];
    readonly route: readonly BlockID[];
    readonly visited: number;
}

export interface EndgamePlan extends ResidualPlan {
    readonly targets: readonly UltimateTarget[];
    readonly cleanup: readonly PairCleanupRecord[];
    readonly retained: readonly BlockID[];
}

const REPAIR_BUDGET = 512;

function remainingBlocks(position: RulesPosition): readonly RuleBlock[] {
    return position.blocks.filter(b => b.location === 'board' || b.location === 'buffer');
}

export function proveClearingRoute(position: RulesPosition, budget: SearchBudget): readonly BlockID[] | null {
    const grouped = findGroupClearingRoute(position);
    if (grouped) return grouped;
    if (remainingBlocks(position).length > 24) return findGuidedRoute(position, budget);
    return findClearingRoute(position, budget);
}

/** 大牌量先按当前槽内配方、原组和高度试取牌。排序只影响搜索，所有步骤仍走真实规则。 */
function findGuidedRoute(position: RulesPosition, budget: SearchBudget): readonly BlockID[] | null {
    let probes = budget.remaining * 3;
    const seen = new Set<string>();
    const search = (state: RulesPosition): readonly BlockID[] | null => {
        if (state.phase === 'Won') return [];
        if (state.phase === 'Lost' || budget.remaining <= 0 || probes <= 0) return null;
        const board = state.blocks.filter(b => b.location === 'board');
        const byId = new Map(state.blocks.map(b => [b.definition.id, b]));
        const key = board.map(b => b.definition.id).join(',') + '|' + state.bufferIds.join(',') + '|' + JSON.stringify(state.melds);
        if (seen.has(key)) return null;
        seen.add(key);
        budget.remaining--;
        budget.visited++;
        const buffer = state.bufferIds.map(id => byId.get(id)!.definition);
        const intact = new Set(state.groups.filter(g => g.integrity === 'intact').map(g => g.definition.id));
        const choices = board.map(b => {
            const def = b.definition;
            const last = buffer.length - 1;
            const eye = state.phase === 'Tenpai' && (def.kind === 'identicalPair'
                || def.kind === 'single' && buffer.some(other => other.kind === 'single' && cardsEqual(other.cards[0], def.cards[0])));
            const meld = buffer.some((other, i) => {
                if (def.kind === 'identicalPair' && other.kind === 'identicalPair') return cardsEqual(def.cards[0], other.cards[0]);
                const match = def.kind === 'single' ? matchSingleWithPair(def.cards[0], other.cards)
                    : other.kind === 'single' ? matchSingleWithPair(other.cards[0], def.cards) : null;
                return match?.kind === 'peng' || match?.kind === 'chi' && i === last;
            });
            return { block: b, priority: eye ? 3 : meld ? 2 : intact.has(def.groupId) ? 1 : 0 };
        }).sort((a, b) => b.priority - a.priority
            || (b.block.placement.pile?.depth ?? 0) - (a.block.placement.pile?.depth ?? 0));
        let tried = 0;
        for (const { block } of choices) {
            if (tried >= 4 || probes-- <= 0 || budget.remaining <= 0) break;
            const id = block.definition.id;
            const next = simulateEndgameMove(state, id);
            if (!next || next.phase === 'Lost') continue;
            tried++;
            const tail = search(next);
            if (tail) return [id, ...tail];
        }
        return null;
    };
    return search(position);
}

/** 每个候选只改变一张实体牌。只有完整手动路线验证成功才返回新状态。 */
function proveSingleFace(position: RulesPosition, budget: SearchBudget): ResidualPlan | null {
    for (const change of rankSingleFaceRepairs(position).slice(0, 24)) {
        if (budget.remaining <= 0) break;
        const next = applySingleFaceRepair(position, change);
        const attempt = { remaining: Math.min(40, budget.remaining), visited: 0 };
        const route = proveClearingRoute(next, attempt);
        budget.visited += attempt.visited;
        budget.remaining -= attempt.visited;
        if (route) return { next, changes: [change], route, visited: budget.visited };
    }
    return null;
}

/** 普通残局也只准原位修一张。调用方在临近清桌或没有行动时才运行。 */
export function planResidualRepair(position: RulesPosition): ResidualPlan | null {
    if (!remainingBlocks(position).length) return null;
    const original = { remaining: 96, visited: 0 };
    if (proveClearingRoute(position, original)) return null;
    return proveSingleFace(position, { remaining: REPAIR_BUDGET - original.visited, visited: original.visited });
}

export function planEndgame(position: RulesPosition, targets: readonly UltimateTarget[], cleanup: readonly PairCleanupRecord[], allowFewerTargets: boolean): EndgamePlan | null {
    const candidates = [];
    let visited = 0;
    for (let count = targets.length; count >= (allowFewerTargets ? 0 : targets.length); count--) {
        const selected = targets.slice(0, count);
        const next = settleUltimate(position, selected, cleanup);
        candidates.push({ targets: selected, next });
        const size = remainingBlocks(next).length;
        const budget = { remaining: size <= 24 ? 128 : count === targets.length ? size + 48 : 0, visited: 0 };
        const route = proveClearingRoute(next, budget);
        visited += budget.visited;
        if (route) return { next, targets: selected, cleanup, changes: [], route, visited, retained: [] };
    }
    // 先尝试少清完整目标组保住原牌。原位方案都未得到证明才尝试单张修复。
    const budget = { remaining: REPAIR_BUDGET, visited };
    for (const candidate of candidates) {
        const repair = proveSingleFace(candidate.next, budget);
        if (repair) return { ...repair, targets: candidate.targets, cleanup, retained: [] };
    }
    return null;
}

/** 中文注释：先验证完整组的实际顺序路线；组只提供尝试顺序，配方/遮挡/胜负仍由真实规则判定。 */
export function findGroupClearingRoute(position:RulesPosition):readonly BlockID[]|null{
    let p=position;const route:BlockID[]=[];
    const byId = new Map(position.blocks.map(b => [b.definition.id, b]));
    const depth = (g: RulesPosition['groups'][number]) => Math.max(...g.definition.blockIds.map(id => byId.get(id)?.placement.pile?.depth ?? 0));
    const ordered=position.groups.slice().sort((a,b)=>{
        return depth(b)-depth(a)||a.definition.id.localeCompare(b.definition.id);
    }).flatMap(g=>Array.from(g.definition.blockIds));
    for(const id of ordered){
        if(p.phase==='Won')return route;
        if(!p.blocks.some(b=>b.definition.id===id&&b.location==='board'))continue;
        const next=simulateEndgameMove(p,id);if(!next)return null;p=next;route.push(id);
    }
    return p.phase==='Won'?route:null;
}

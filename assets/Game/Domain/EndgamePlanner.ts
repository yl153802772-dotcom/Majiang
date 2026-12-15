/** 胡牌后残局规划。纯数据、有界搜索；只有找到完整通关路线才可提交调整。 */
import type { BlockID } from './BlockTypes';
import { cardsEqual } from './CardTypes';
import type { RuleBlock, RulesPosition, UltimateTarget, PairCleanupRecord, MatchCandidate } from './GameState';
import { deriveGroupState } from './GameState';
import { chooseCandidate, matchSingleWithPair } from './CombinationResolver';
import type { PairAcceptance } from './CombinationResolver';
import { applyCombination, selectPairCleanupTargets } from './HandResolver';
import { calculateFan, isUltimateUnit, selectUltimateTargets } from './UltimateResolver';
import { canVirtualInsert, evaluateTerminal } from './TerminalRules';
import { applyFaceRepairs, applySingleFaceRepair, findBufferedKongRepairs, rankBalancedFaceRepairs, rankSingleFaceRepairs } from './TailRepartition';
import type { FaceRepair } from './TailRepartition';
import { remainingClosedUnits } from './ClosedClearing';
export type { FaceRepair } from './TailRepartition';

/** 调用方可注入可取消的工作预算；规则层不读取系统时间。 */
export interface SearchControl { readonly checkpoint: () => void }

export function settleUltimate(position: RulesPosition, targets: readonly UltimateTarget[], cleanup: readonly PairCleanupRecord[]): RulesPosition {
    if (cleanup.length > 1) throw new Error('将牌整组收尾不能重复清除伙伴');
    if (position.closedUnits && position.blocks.some(b => b.location === 'pair') && cleanup.length !== 1) {
        throw new Error('新规则的双块将必须与一个完整伙伴收尾');
    }
    const used = new Set<BlockID>();
    for (const target of targets) {
        const actual = target.blocks.map(block => position.blocks.find(b => b.definition.id === block.definition.id));
        if (actual.length !== 2 || !actual[0] || !actual[1] || actual.some(block => !block || block.location !== 'board'
            || used.has(block.definition.id)) || actual[0].definition.id === actual[1].definition.id
            || !isUltimateUnit(actual[0].definition, actual[1].definition)) throw new Error('胡牌奖励必须由不重复的合法吃碰杠组成');
        actual.forEach(block => used.add(block!.definition.id));
    }
    for (const entry of cleanup) {
        const group = position.groups.find(g => g.definition.id === entry.sourceGroupId);
        const source = position.blocks.find(b => b.location === 'pair' && b.definition.kind === 'identicalPair'
            && b.definition.groupId === entry.sourceGroupId && group?.definition.blockIds.includes(b.definition.id));
        const partner = position.blocks.find(b => b.definition.id === entry.blockId);
        if (!source || !partner || used.has(entry.blockId)
            || (!position.closedUnits && (partner.definition.groupId !== entry.sourceGroupId || !group?.definition.blockIds.includes(entry.blockId)))
            || partner.location !== entry.previousLocation
            || (partner.location !== 'board' && partner.location !== 'buffer')
            || entry.cards.length !== partner.definition.cards.length
            || entry.cards.some((card, index) => !cardsEqual(card, partner.definition.cards[index]))
            || !isUltimateUnit(source.definition, partner.definition)) throw new Error('将牌伙伴必须与已作将牌组成合法3张碰或4张杠');
        used.add(entry.blockId);
    }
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
export function simulateEndgameMove(position: RulesPosition, id: BlockID, record?: (ids: readonly BlockID[]) => void, committedPolicy = false, control?: SearchControl, manualOnly = false): RulesPosition | null {
    if (manualOnly) return simulateManualEndgameMoves(position, id, control)[0] ?? null;
    control?.checkpoint();
    if (!canVirtualInsert(position, id).legal) return null;
    const order = Math.max(0, ...position.blocks.map(b => b.enterOrder ?? 0)) + 1;
    let next: RulesPosition = { ...position, bufferIds: position.bufferIds.concat(id),
        blocks: position.blocks.map(b => b.definition.id === id ? { ...b, location: 'buffer' as const, enterOrder: order } : b) };
    const byId = new Map(next.blocks.map(b => [b.definition.id, b]));
    next = { ...next, groups: next.groups.map(g => deriveGroupState(g, byId)) };
    return settleForSearch(next, id, record, committedPolicy, control);
}

/** 手动路线允许已批准的将牌整组收尾，但必须同时保留“不清伙伴”的分支；不触发任何额外奖励或改牌。 */
function simulateManualEndgameMoves(position: RulesPosition, id: BlockID, control?: SearchControl): readonly RulesPosition[] {
    control?.checkpoint();
    if (!canVirtualInsert(position, id).legal) return [];
    const order = Math.max(0, ...position.blocks.map(b => b.enterOrder ?? 0)) + 1;
    const blocks = position.blocks.map(b => b.definition.id === id ? { ...b, location: 'buffer' as const, enterOrder: order } : b);
    const byId = new Map(blocks.map(b => [b.definition.id, b]));
    const inserted = { ...position, blocks, bufferIds: position.bufferIds.concat(id), groups: position.groups.map(g => deriveGroupState(g, byId)) };
    return settleManualState(inserted, id, control);
}

function settleManualState(position: RulesPosition, newest: BlockID | null, control?: SearchControl): readonly RulesPosition[] {
    const settle = (state: RulesPosition, newest: BlockID | null): readonly RulesPosition[] => {
        control?.checkpoint();
        const candidate = state.phase === 'Won' || state.phase === 'Lost' ? null : chooseCandidate(state, newest);
        if (!candidate) {
            const terminal = evaluateTerminal(state, false).terminal;
            return [terminal?.outcome === 'Won' ? settleUltimate(state, [], [])
                : terminal?.outcome === 'Lost' ? { ...state, phase: 'Lost' } : state];
        }
        const step = applyCombination(state, candidate);
        const steps = [step];
        const waiting: RulesPosition[] = [];
        // 不安全将牌可以暂缓，保留底槽牌继续取牌或做正常组合；证明器必须覆盖同一规则。
        if (!state.closedUnits && candidate.kind === 'pair') {
            const meld = chooseCandidate(state, newest, undefined, () => false);
            if (meld) steps.push(applyCombination(state, meld, () => false));
            else waiting.push(state);
        } else if (!state.closedUnits && step.winningHand) steps.push(applyCombination(state, candidate, () => false));
        return waiting.concat(steps.flatMap(result => {
            if (!result.winningHand) return settle(result.next, null);
            const cleanup = selectPairCleanupTargets(result.next, result.winningHand.pair);
            const options = state.closedUnits ? [cleanup] : cleanup.length ? [cleanup, []] : [[]];
            return options.flatMap(entries => settle(settleUltimate(result.next, [], entries), null));
        }));
    };
    return settle(position, newest);
}

function settleForSearch(position: RulesPosition, newest: BlockID | null, record?: (ids: readonly BlockID[]) => void, committedPolicy = false, control?: SearchControl): RulesPosition {
    let next = position;
    while (next.phase !== 'Won' && next.phase !== 'Lost') {
        control?.checkpoint();
        const acceptPair: PairAcceptance | undefined = committedPolicy ? (state, pair) => isSafeWinningPair(state, pair, control) : undefined;
        const candidate = chooseCandidate(next, newest, undefined, acceptPair); newest = null;
        // 初始发牌/洗牌证书也不能依赖后续换牌；无原牌路线就拒绝交付证书。
        if (!candidate) break;
        record?.(candidate.blockIds);
        const step = applyCombination(next, candidate, acceptPair);
        if (step.winningHand) record?.(step.winningHand.pair.blockIds);
        next = step.next;
        if (step.winningHand) {
            const targets = selectUltimateTargets(next, calculateFan(step.winningHand).power);
            const cleanup = selectPairCleanupTargets(next, step.winningHand.pair);
            // 洗牌证书复验必须走正式提交策略；内部搜索仍用纯规则，避免规划器递归调用自身。
            const plan = committedPolicy || next.closedUnits ? planEndgame(next, targets, cleanup, true, control)
                ?? planEndgame(next, [], cleanup, true, control) : null;
            next = settleUltimate(next, committedPolicy || next.closedUnits ? plan?.targets ?? [] : targets,
                committedPolicy || next.closedUnits ? plan?.cleanup ?? [] : cleanup);
        }
    }
    const terminal = evaluateTerminal(next,false,committedPolicy ? (state, pair) => isSafeWinningPair(state, pair, control) : undefined).terminal;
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
        const next = simulateEndgameMove(current, id, undefined, true);
        if (!next || next.phase === 'Lost') return false;
        current = next;
    }
    return current.phase === 'Won';
}

/** 洗牌原路线只提供取牌顺序。正式胡牌可能选择不同奖励组，逐步重放并补齐实际余牌，
 * 只有真实规则清空后才返回证书；不会将已被胡牌清除的牌再次当作玩家操作。 */
export function completeCommittedClearingRoute(position: RulesPosition, preferred: readonly BlockID[], control?: SearchControl): readonly BlockID[] | null {
    let current = position;
    const route: BlockID[] = [];
    const visit = (ids: readonly BlockID[]): boolean => {
        for (const id of ids) {
            if (current.phase === 'Won') return true;
            if (!current.blocks.some(b => b.definition.id === id && b.location === 'board')) continue;
            const next = simulateEndgameMove(current, id, undefined, true, control);
            if (!next || next.phase === 'Lost') return false;
            route.push(id);
            current = next;
        }
        return true;
    };
    if (!visit(preferred)) return null;
    if (current.phase !== 'Won') {
        const byId = new Map(current.blocks.map(b => [b.definition.id, b]));
        const depth = (g: RulesPosition['groups'][number]) => Math.max(...g.definition.blockIds.map(id => byId.get(id)?.placement.pile?.depth ?? 0));
        const rest = current.groups.slice().sort((a, b) => depth(b) - depth(a) || a.definition.id.localeCompare(b.definition.id))
            .flatMap(g => Array.from(g.definition.blockIds));
        if (!visit(rest)) return null;
    }
    return current.phase === 'Won' ? route : null;
}
export function findClearingRoute(position: RulesPosition, budget: SearchBudget, control?: SearchControl, manualOnly = false, committedPolicy = false): readonly BlockID[] | null {
    const visited = new Set<string>();
    const search = (p: RulesPosition): readonly BlockID[] | null => {
        if (p.phase === 'Won') return [];
        if (p.phase === 'Lost' || budget.remaining <= 0) return null;
        // 顺序包含于bufferIds，历史enterOrder的绝对值不影响后续比较；副牌花色影响大招，必须入键。
        const key = p.blocks.filter(b => b.location === 'board').map(b => b.definition.id).join(',') + '|' + p.bufferIds.join(',') + '|' + JSON.stringify(p.melds);
        if (visited.has(key)) return null;
        visited.add(key); budget.remaining--; budget.visited++;
        const moves = p.blocks.filter(b => b.location === 'board').flatMap(b => {
            const outcomes = manualOnly ? simulateManualEndgameMoves(p, b.definition.id, control)
                : [simulateEndgameMove(p, b.definition.id, undefined, committedPolicy, control)];
            return outcomes.filter((next): next is RulesPosition => next !== null && next.phase !== 'Lost')
                .map(next => ({ id: b.definition.id, next }));
        });
        // 先尝试实际消牌，减少微信端搜索分支；同分按BlockID，确保回放确定。
        const remaining = (p: RulesPosition): number => p.blocks.filter(b => b.location === 'board' || b.location === 'buffer').length;
        const imbalance=(p:RulesPosition):number=>{const live=p.blocks.filter(b=>b.location==='board'||b.location==='buffer');const singles=live.filter(b=>b.definition.cards.length===1).length;return Math.max(0,singles-(live.length-singles)-(p.phase==='Tenpai'?2:0));};
        moves.sort((a,b) => imbalance(a.next)-imbalance(b.next)||remaining(a.next)-remaining(b.next) || a.next.bufferIds.length-b.next.bufferIds.length || a.id.localeCompare(b.id));
        for (const move of moves) { const rest = search(move.next); if (rest) return [move.id, ...rest]; }
        return null;
    };
    const starts = manualOnly ? settleManualState(position, null, control)
        : [settleForSearch(position, null, undefined, committedPolicy, control)];
    for (const start of starts) { const route = search(start); if (route) return route; }
    return null;
}

interface ResidualPlan {
    readonly next: RulesPosition;
    readonly changes: readonly FaceRepair[];
    readonly route: readonly BlockID[];
    readonly visited: number;
}

export interface EndgamePlan extends ResidualPlan {
    /** 代数结构证书，不伪装成受遮挡/容量约束的点击路线。 */
    readonly structureProof?: readonly (readonly [BlockID, BlockID])[];
    readonly targets: readonly UltimateTarget[];
    readonly cleanup: readonly PairCleanupRecord[];
    readonly retained: readonly BlockID[];
}

const REPAIR_BUDGET = 512;

function remainingBlocks(position: RulesPosition): readonly RuleBlock[] {
    return position.blocks.filter(b => b.location === 'board' || b.location === 'buffer');
}

export function proveClearingRoute(position: RulesPosition, budget: SearchBudget, control?: SearchControl): readonly BlockID[] | null {
    control?.checkpoint();
    const grouped = findGroupClearingRoute(position, control);
    if (grouped) return grouped;
    if (remainingBlocks(position).length > 24) return findGuidedRoute(position, budget, control);
    return findClearingRoute(position, budget, control);
}

/** 不改牌、不借用未来胡牌奖励的完整手动路线，作为胡牌额外消除的提交条件。 */
export function proveManualClearingRoute(position: RulesPosition, budget: SearchBudget, control?: SearchControl): readonly BlockID[] | null {
    control?.checkpoint();
    const grouped = findGroupClearingRoute(position, control, true);
    if (grouped) return grouped;
    return remainingBlocks(position).length > 24
        ? findGuidedRoute(position, budget, control, true) : findClearingRoute(position, budget, control, true);
}

// 快照/终局断言会包装同一个不可变局面，按共享实体与组数组缓存，避免同一对将重复深搜。
const pairSafety = new WeakMap<RulesPosition['blocks'], WeakMap<RulesPosition['groups'], Map<string, boolean>>>();
/** 只有作将本身及可选整组收尾不破坏手动清桌路线时，才允许消耗这两张将牌。 */
export function isSafeWinningPair(position: RulesPosition, candidate: MatchCandidate, control?: SearchControl): boolean {
    control?.checkpoint();
    if (candidate.kind !== 'pair') return true;
    if (position.closedUnits) return candidate.pairKind === 'doubleBlock'
        && position.blocks.some(b => (b.location === 'board' || b.location === 'buffer')
            && !candidate.blockIds.includes(b.definition.id)
            && b.definition.cards.every(c => cardsEqual(c, candidate.cards[0])));
    const key = JSON.stringify([candidate.blockIds, position.phase, position.bufferCapacity ?? 7,
        position.bufferIds, position.melds, position.logicalLocks]);
    const cached = pairSafety.get(position.blocks)?.get(position.groups)?.get(key);
    if (cached !== undefined) return cached;
    let safe = false;
    const step = applyCombination(position, candidate);
    const cleanup = step.winningHand ? selectPairCleanupTargets(step.next, step.winningHand.pair) : [];
    // 先证明不额外删伙伴的路线。两条合法分支各自有界，不能让第一条困难分支
    // 耗尽总预算，导致后面的简单清桌路线根本没有机会验证。
    for (const entries of cleanup.length ? [[], cleanup] : [[]]) {
        const exhausted = {};
        let work = 1024;
        const bounded = { checkpoint: () => { control?.checkpoint(); if (--work < 0) throw exhausted; } };
        try {
            safe = !!step.winningHand && planEndgame(step.next, [], entries, false, bounded) !== null;
        } catch (error) {
            if (error !== exhausted) throw error;
            // 未证明不等于无解；保留将牌，在后续状态变化后重新验证。
        }
        if (safe) break;
    }
    let byGroups = pairSafety.get(position.blocks);
    if (!byGroups) { byGroups = new WeakMap(); pairSafety.set(position.blocks, byGroups); }
    let cache = byGroups.get(position.groups);
    if (!cache) { cache = new Map(); byGroups.set(position.groups, cache); }
    cache.set(key, safe);
    return safe;
}

/** 初始路线若因奖励选择变化而失效，按实际提交策略搜索另一条路线，不改变发牌。 */
export function findCommittedClearingRoute(position: RulesPosition, budget: SearchBudget, control?: SearchControl): readonly BlockID[] | null {
    return remainingBlocks(position).length > 24
        ? findGuidedRoute(position, budget, control, false, true) : findClearingRoute(position, budget, control, false, true);
}

/** 大牌量先按当前槽内配方、原组和高度试取牌。排序只影响搜索，所有步骤仍走真实规则。 */
function findGuidedRoute(position: RulesPosition, budget: SearchBudget, control?: SearchControl, manualOnly = false, committedPolicy = false): readonly BlockID[] | null {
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
            const outcomes = manualOnly ? simulateManualEndgameMoves(state, id, control)
                : [simulateEndgameMove(state, id, undefined, committedPolicy, control)];
            let legal = false;
            for (const next of outcomes) {
                if (!next || next.phase === 'Lost') continue;
                legal = true;
                const tail = search(next);
                if (tail) return [id, ...tail];
            }
            if (legal) tried++;
        }
        return null;
    };
    const starts = manualOnly ? settleManualState(position, null, control) : [position];
    for (const start of starts) { const route = search(start); if (route) return route; }
    return null;
}

/** 每个候选只改变一张实体牌。只有完整手动路线验证成功才返回新状态。 */
function proveSingleFace(position: RulesPosition, budget: SearchBudget, control?: SearchControl): ResidualPlan | null {
    for (const change of rankSingleFaceRepairs(position).slice(0, 24)) {
        if (budget.remaining <= 0) break;
        const next = applySingleFaceRepair(position, change);
        const attempt = { remaining: Math.min(40, budget.remaining), visited: 0 };
        const route = proveClearingRoute(next, attempt, control);
        budget.visited += attempt.visited;
        budget.remaining -= attempt.visited;
        if (route) return { next, changes: [change], route, visited: budget.visited };
    }
    return null;
}

function proveBalancedFace(position: RulesPosition, budget: SearchBudget, control?: SearchControl): ResidualPlan | null {
    // 大桌沿用原路线规划；库存交换仅在临近清桌时搜索，避免胡牌结算遍历大量历史牌。
    if (remainingBlocks(position).reduce((total, block) => total + block.definition.cards.length, 0) > 12) return null;
    for (const changes of rankBalancedFaceRepairs(position).slice(0, 48)) {
        if (budget.remaining <= 0) break;
        const next = applyFaceRepairs(position, changes);
        const attempt = { remaining: Math.min(40, budget.remaining), visited: 0 };
        const route = proveClearingRoute(next, attempt, control);
        budget.visited += attempt.visited;
        budget.remaining -= attempt.visited;
        if (route) return { next, changes, route, visited: budget.visited };
    }
    return null;
}

function proveBufferedKong(position: RulesPosition, budget: SearchBudget, control?: SearchControl): ResidualPlan | null {
    const changes = findBufferedKongRepairs(position);
    if (!changes) return null;
    const next = applyFaceRepairs(position, changes);
    const route = proveClearingRoute(next, budget, control);
    return route ? { next, changes, route, visited: budget.visited } : null;
}

/** 普通残局优先原位调整一张牌；空桌双联牌收尾可连续交换，均保持库存。 */
export function planResidualRepair(position: RulesPosition, control?: SearchControl): ResidualPlan | null {
    if (position.closedUnits) return null;
    if (!remainingBlocks(position).length) return null;
    const original = { remaining: 96, visited: 0 };
    // 暂缓不安全将后可能仍有完整手动路线；不能因旧的将牌优先搜索失败就改牌。
    if (proveManualClearingRoute(position, original, control)) return null;
    if (proveClearingRoute(position, original, control)) return null;
    const budget = { remaining: REPAIR_BUDGET - original.visited, visited: original.visited };
    return proveBufferedKong(position, budget, control) ?? proveBalancedFace(position, budget, control) ?? proveSingleFace(position, budget, control);
}

export function planEndgame(position: RulesPosition, targets: readonly UltimateTarget[], cleanup: readonly PairCleanupRecord[], allowFewerTargets: boolean, control?: SearchControl): EndgamePlan | null {
    if (position.closedUnits) return planClosedEndgame(position, targets, cleanup, control);
    const exhausted = {};
    let work = 4096;
    const bounded = { checkpoint: () => { control?.checkpoint(); if (--work < 0) throw exhausted; } };
    try { return planEndgameWithinBudget(position, targets, cleanup, allowFewerTargets, bounded); }
    catch (error) { if (error === exhausted) return null; throw error; }
}

/** 新关的胡牌不再因搜索超时暂缓。补将是必需整组，奖励只取不重叠的真实单位。 */
function planClosedEndgame(position: RulesPosition, targets: readonly UltimateTarget[], cleanup: readonly PairCleanupRecord[], control?: SearchControl): EndgamePlan {
    control?.checkpoint();
    if (cleanup.length !== 1) throw Error('Closed Hu requires exactly one whole companion');
    const source = position.blocks.find(b => b.location === 'pair');
    const m = position.melds;
    if (!source || source.definition.kind !== 'identicalPair' || m.length !== 4) throw Error('Closed Hu requires four melds and a double-block eye');
    const fan = calculateFan({ melds: [m[0], m[1], m[2], m[3]], pair: {
        pairKind: 'doubleBlock', blockIds: [source.definition.id], cards: [source.definition.cards[0], source.definition.cards[1]],
    } });
    const base = settleUltimate(position, [], cleanup);
    const units = remainingClosedUnits(base);
    if (!units) throw Error('Closed Hu companion broke clearing structure');
    const byId = new Map(base.blocks.map(b => [b.definition.id, b]));
    const candidates: UltimateTarget[] = Array.from(targets).filter(t => t.blocks.every(b => byId.get(b.definition.id)?.location === 'board'));
    for (const ids of units) {
        const a = byId.get(ids[0])!, b = byId.get(ids[1])!;
        if (a.location === 'board' && b.location === 'board') candidates.push({ groupId: a.definition.groupId,
            layer: Math.max(a.placement.layer, b.placement.layer), blocks: [a, b] });
    }
    const chosen: UltimateTarget[] = [], used = new Set<BlockID>([cleanup[0].blockId]);
    // 平胡只补将；高番另按原番型威力给奖励，补将不占奖励名额。
    for (const target of candidates) {
        if (chosen.length >= (fan.fan === 'pinghu' ? 0 : fan.power)) break;
        if (target.blocks.some(b => used.has(b.definition.id))) continue;
        chosen.push(target); target.blocks.forEach(b => used.add(b.definition.id));
    }
    const next = settleUltimate(position, chosen, cleanup), proof = remainingClosedUnits(next);
    if (!proof) throw Error('Closed Hu bonus broke clearing structure');
    return { next, targets: chosen, cleanup, changes: [], route: [], visited: 0, retained: [], structureProof: proof };
}

function planEndgameWithinBudget(position: RulesPosition, targets: readonly UltimateTarget[], cleanup: readonly PairCleanupRecord[], allowFewerTargets: boolean, control: SearchControl): EndgamePlan | null {
    let visited = 0;
    // 将牌伙伴也属于待证明的消牌，不是必删项。优先保留番型威力，必要时减少到零组。
    const cleanups = cleanup.length && allowFewerTargets ? [cleanup, []] : [cleanup];
    for (let count = targets.length; count >= (allowFewerTargets ? 0 : targets.length); count--) {
        for (const selectedCleanup of cleanups) {
            const selected = targets.slice(0, count);
            const next = settleUltimate(position, selected, selectedCleanup);
            const budget = { remaining: Math.max(0, Math.min(128, REPAIR_BUDGET - visited)), visited: 0 };
            const route = proveManualClearingRoute(next, budget, control);
            visited += budget.visited;
            if (route) return { next, targets: selected, cleanup: selectedCleanup, changes: [], route, visited,
                retained: cleanup.filter(entry => !selectedCleanup.includes(entry)).map(entry => entry.blockId) };
        }
    }
    // 未证明安全时交还调用方清零奖励；不能偷换可见牌/历史库存来制造成功证书。
    return null;
}

/** 中文注释：先验证完整组的实际顺序路线；组只提供尝试顺序，配方/遮挡/胜负仍由真实规则判定。 */
export function findGroupClearingRoute(position:RulesPosition, control?: SearchControl, manualOnly = false):readonly BlockID[]|null{
    let p=position;const route:BlockID[]=[];
    const byId = new Map(position.blocks.map(b => [b.definition.id, b]));
    const depth = (g: RulesPosition['groups'][number]) => Math.max(...g.definition.blockIds.map(id => byId.get(id)?.placement.pile?.depth ?? 0));
    const ordered=position.groups.slice().sort((a,b)=>{
        return depth(b)-depth(a)||a.definition.id.localeCompare(b.definition.id);
    }).flatMap(g=>Array.from(g.definition.blockIds));
    for(const id of ordered){
        if(p.phase==='Won')return route;
        if(!p.blocks.some(b=>b.definition.id===id&&b.location==='board'))continue;
        const next=simulateEndgameMove(p,id,undefined,false,control,manualOnly);if(!next)return null;p=next;route.push(id);
    }
    return p.phase==='Won'?route:null;
}

/**
 * 已解锁槽位的硬容量与严格终局。
 * 救槽判断复用 canSelect 与同一配方枚举器，不另写近似算法。
 */

import { canSelect } from './BoardRules';
import { enumerateCandidates } from './CombinationResolver';
import type { PairAcceptance } from './CombinationResolver';
import { bufferCapacityOf } from './GameState';
import type { BlockID } from './BlockTypes';
import type { RuleBlock, RulesPosition, SelectionProbe, TerminalState } from './GameState';

function blockMapOf(position: RulesPosition): ReadonlyMap<BlockID, RuleBlock> {
    const blockById = new Map<BlockID, RuleBlock>();
    for (const block of position.blocks) blockById.set(block.definition.id, block);
    return blockById;
}

function occupiedSlots(position: RulesPosition, blockById: ReadonlyMap<BlockID, RuleBlock>): number {
    let total = 0;
    for (const blockId of position.bufferIds) {
        const block = blockById.get(blockId);
        if (block) total += block.definition.cards.length;
    }
    return total;
}

/** 中文注释：必须先放得下完整块；不允许靠随后吃碰杠胡绕过当前已解锁容量。
 * 保留函数名兼容调用方和事件契约，不再执行虚拟超额入槽。
 */
export function canVirtualInsert(position: RulesPosition, blockId: BlockID): SelectionProbe {
    const selection = canSelect(position, blockId);
    if (!selection.legal) return selection;
    const blockById = blockMapOf(position);
    const block = blockById.get(blockId);
    if (!block) return { legal: false, reason: 'unknown-block' };
    return occupiedSlots(position, blockById) + block.definition.cards.length <= bufferCapacityOf(position)
        ? { legal: true } : { legal: false, reason: 'insufficient-space' };
}

/** 纯终局推导：不清理 UI、不等待动画、不修改输入。 */
export function evaluateTerminal(position: RulesPosition,includeStalled=true,acceptPair?: PairAcceptance): {
    readonly terminal: TerminalState;
    readonly stalled: boolean;
} {
    if(position.timedOut)return{terminal:{outcome:'Lost',reason:'time-expired'},stalled:false};
    const blockById = blockMapOf(position);
    const occupied = occupiedSlots(position, blockById);
    const boardBlocks = position.blocks.filter(block => block.location === 'board');

    if (boardBlocks.length === 0 && position.bufferIds.length === 0) {
        return {
            terminal: { outcome: 'Won', reason: 'board-and-buffer-cleared' },
            stalled: false,
        };
    }

    const candidates = enumerateCandidates(position).filter(candidate =>
        candidate.kind !== 'pair' || !acceptPair || acceptPair(position, candidate));
    const hasRescue = (): boolean => {
        // 先检查最上层；从数组首部的底层牌逐张计算遮挡会放大324张开局预演的耗时。
        const ordered = boardBlocks.slice().sort((a, b) =>
            (b.placement.pile?.depth ?? b.placement.layer) - (a.placement.pile?.depth ?? a.placement.layer));
        for (const block of ordered) {
            if (canVirtualInsert(position, block.definition.id).legal) return true;
        }
        return false;
    };

    const capacity = bufferCapacityOf(position);
    if (occupied === capacity && candidates.length === 0) {
        // 稳定满当前容量即失败，不以桌面仍有可救牌为理由维持非终局。
        return {
            terminal: { outcome: 'Lost', reason: 'full-buffer-stable' },
            stalled: false,
        };
    }

    // 生成关若既不能凑副也无法再取牌，立即结束本局，避免单张孤牌永久停在进行中。
    if (position.inventory && candidates.length === 0 && !hasRescue()) {
        return { terminal: { outcome: 'Lost', reason: 'no-legal-moves' }, stalled: false };
    }

    const stalled = includeStalled && occupied < capacity && candidates.length === 0 && !hasRescue();
    return { terminal: null, stalled };
}

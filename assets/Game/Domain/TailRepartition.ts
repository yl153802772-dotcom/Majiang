// 中文注释：残局只调整原位牌面，不重组或重摆；必要时与已移除的牌等量交换以保持整副牌库存。
import type { BlockDefinition, BlockID } from './BlockTypes';
import { ALL_CARDS, isNumberedSuit, cardKey, cardsEqual } from './CardTypes';
import type { Card } from './CardTypes';
import { matchSingleWithPair } from './CombinationResolver';
import type { RulesPosition } from './GameState';

export interface FaceRepair {
    readonly blockId: BlockID;
    readonly before: BlockDefinition;
    readonly after: BlockDefinition;
}

const PALETTE = ALL_CARDS;

function canMatchFaces(a: BlockDefinition, b: BlockDefinition): boolean {
    if (a.kind === 'single') return b.kind === 'single'
        ? cardsEqual(a.cards[0], b.cards[0])
        : matchSingleWithPair(a.cards[0], b.cards) !== null;
    if (b.kind === 'single') return matchSingleWithPair(b.cards[0], a.cards) !== null;
    return a.kind === 'identicalPair' && b.kind === 'identicalPair' && cardsEqual(a.cards[0], b.cards[0]);
}

function replaceFace(definition: BlockDefinition, index: number, replacement: Card): BlockDefinition | null {
    if (definition.kind === 'single') return { ...definition, cards: [replacement] };
    const other = definition.cards[1 - index];
    if (replacement.suit !== other.suit) return null;
    const distance = Math.abs(replacement.rank - other.rank);
    if (distance && !isNumberedSuit(replacement.suit)) return null;
    if (distance > 2) return null;
    // 双块保持宽度和朝向，另一半保留在原来的一侧。
    if (distance && (index === 0 ? replacement.rank > other.rank : replacement.rank < other.rank)) return null;
    const cards = index === 0 ? [replacement, other] as const : [other, replacement] as const;
    return { ...definition, kind: distance === 0 ? 'identicalPair' : distance === 1 ? 'sequencePair' : 'gapPair', cards };
}

function sameDefinition(a: BlockDefinition, b: BlockDefinition): boolean {
    return a.id === b.id && a.groupId === b.groupId && a.kind === b.kind
        && a.cards.length === b.cards.length && a.cards.every((card, index) => cardsEqual(card, b.cards[index]));
}

/** 结算只取已验证的单张差异。原位替换牌面，整块其余字段保持原样。 */
export function applySingleFaceRepair(position: RulesPosition, change: FaceRepair | undefined): RulesPosition {
    if (!change) return position;
    const block = position.blocks.find(b => b.definition.id === change.blockId);
    if (!block || (block.location !== 'board' && block.location !== 'buffer') || block.definition !== change.before
        || block.definition.cards.length !== change.after.cards.length) {
        throw new Error('残局修复与当前牌不一致');
    }
    const changed = block.definition.cards.map((card, index) => index)
        .filter(index => !cardsEqual(block.definition.cards[index], change.after.cards[index]));
    const replacement = changed.length === 1
        ? replaceFace(block.definition, changed[0], change.after.cards[changed[0]]) : null;
    if (!replacement) throw new Error('残局修复必须只改变一张牌面');
    return { ...position, blocks: position.blocks.map(b => b === block ? { ...b, definition: replacement } : b) };
}

/** 一张可见牌与一张已移除牌交换牌面；后者只作库存账本，不再显示。 */
function applyBalancedSwap(position: RulesPosition, visible: FaceRepair, archived: FaceRepair): RulesPosition {
    const source = position.blocks.find(b => b.definition.id === visible.blockId);
    const bank = position.blocks.find(b => b.definition.id === archived.blockId);
    if (!source || (source.location !== 'board' && source.location !== 'buffer') || !bank || bank.location !== 'removed'
        || bank.retired || !sameDefinition(source.definition, visible.before) || !sameDefinition(bank.definition, archived.before)) {
        throw new Error('残局牌面交换的实体或已移除库存不一致');
    }
    const changed = (change: FaceRepair): number[] => change.before.cards.map((_, index) => index)
        .filter(index => !cardsEqual(change.before.cards[index], change.after.cards[index]));
    const liveIndex = changed(visible), bankIndex = changed(archived);
    if (liveIndex.length !== 1 || bankIndex.length !== 1
        || !cardsEqual(visible.after.cards[liveIndex[0]], archived.before.cards[bankIndex[0]])
        || !cardsEqual(archived.after.cards[bankIndex[0]], visible.before.cards[liveIndex[0]])) {
        throw new Error('残局牌面交换必须保持每种牌的数量');
    }
    const expectedBank = replaceFace(archived.before, bankIndex[0], archived.after.cards[bankIndex[0]]);
    if (!expectedBank || archived.after.id !== expectedBank.id || archived.after.groupId !== expectedBank.groupId
        || archived.after.kind !== expectedBank.kind || archived.after.cards.length !== expectedBank.cards.length
        || archived.after.cards.some((card, index) => !cardsEqual(card, expectedBank.cards[index]))) {
        throw new Error('残局已移除牌交换后牌型无效');
    }
    const next = applySingleFaceRepair(position, { ...visible, before: source.definition });
    return { ...next, blocks: next.blocks.map(b => b === bank ? { ...b, definition: expectedBank } : b) };
}

/** 普通残局交换一次；无桌牌双块残留时允许连续交换，均保持整副牌库存。 */
export function applyFaceRepairs(position: RulesPosition, changes: readonly FaceRepair[]): RulesPosition {
    if (changes.length === 0) return position;
    if (changes.length === 1) return applySingleFaceRepair(position, changes[0]);
    if (changes.length % 2 !== 0 || changes.length > 8) throw new Error('残局牌面交换数量无效');
    let next = position;
    for (let index = 0; index < changes.length; index += 2) {
        next = applyBalancedSwap(next, changes[index], changes[index + 1]);
    }
    return next;
}

/** 桌面已空而槽内只剩两块双牌时，将两块整理成同面杠；只返回可验证的库存交换候选。 */
export function findBufferedKongRepairs(position: RulesPosition): readonly FaceRepair[] | null {
    if (!position.inventory || position.phase !== 'Collecting' || position.blocks.some(b => b.location === 'board')
        || position.bufferIds.length !== 2) return null;
    const live = position.bufferIds.map(id => position.blocks.find(b => b.definition.id === id));
    if (live.some(block => !block || block.definition.cards.length !== 2)) return null;
    const faces = live.flatMap(block => block!.definition.cards);
    const targets = faces.filter((face, index) => faces.findIndex(other => cardsEqual(face, other)) === index)
        .sort((a, b) => faces.filter(face => cardsEqual(face, b)).length - faces.filter(face => cardsEqual(face, a)).length);
    for (const target of targets) {
        const edits = live.flatMap(block => block!.definition.cards.map((card, index) => ({ blockId: block!.definition.id, card, index }))
            .filter(item => !cardsEqual(item.card, target)));
        if (edits.length === 0 || edits.length > 4) continue;
        const search = (state: RulesPosition, index: number, changes: FaceRepair[]): readonly FaceRepair[] | null => {
            if (index === edits.length) return changes;
            const edit = edits[index];
            const block = state.blocks.find(b => b.definition.id === edit.blockId)!;
            const after = replaceFace(block.definition, edit.index, target);
            if (!after) return null;
            for (const donor of state.blocks) {
                if (donor.location !== 'removed' || donor.retired) continue;
                for (let donorIndex = 0; donorIndex < donor.definition.cards.length; donorIndex++) {
                    if (!cardsEqual(donor.definition.cards[donorIndex], target)) continue;
                    const bankAfter = replaceFace(donor.definition, donorIndex, block.definition.cards[edit.index]);
                    if (!bankAfter) continue;
                    const pair: FaceRepair[] = [
                        { blockId: edit.blockId, before: block.definition, after },
                        { blockId: donor.definition.id, before: donor.definition, after: bankAfter },
                    ];
                    const found = search(applyFaceRepairs(state, pair), index + 1, changes.concat(pair));
                    if (found) return found;
                }
            }
            return null;
        };
        const found = search(position, 0, []);
        if (found) return found;
    }
    return null;
}

/** 只枚举能使可见块增加配方机会的交换；不改变块尺寸、历史副牌或桌面位置。 */
export function rankBalancedFaceRepairs(position: RulesPosition): readonly (readonly [FaceRepair, FaceRepair])[] {
    if (!position.inventory) return [];
    const live = position.blocks.filter(b => b.location === 'board' || b.location === 'buffer');
    const archived = position.blocks.filter(b => b.location === 'removed' && !b.retired && b.definition.kind === 'single');
    const candidates: Array<{ changes: readonly [FaceRepair, FaceRepair]; gains: number; onBoard: boolean }> = [];
    for (const block of live) {
        const peers = live.filter(other => other !== block).map(other => other.definition);
        for (let index = 0; index < block.definition.cards.length; index++) {
            const oldFace = block.definition.cards[index];
            for (const donor of archived) {
                const newFace = donor.definition.cards[0];
                if (cardsEqual(oldFace, newFace)) continue;
                const after = replaceFace(block.definition, index, newFace);
                if (!after) continue;
                const gains = peers.filter(peer => !canMatchFaces(block.definition, peer) && canMatchFaces(after, peer)).length;
                if (!gains) continue;
                const bankAfter = replaceFace(donor.definition, 0, oldFace);
                if (!bankAfter) continue;
                candidates.push({ changes: [
                    { blockId: block.definition.id, before: block.definition, after },
                    { blockId: donor.definition.id, before: donor.definition, after: bankAfter },
                ], gains, onBoard: block.location === 'board' });
            }
        }
    }
    candidates.sort((a, b) => b.gains - a.gains || Number(b.onBoard) - Number(a.onBoard)
        || a.changes[0].blockId.localeCompare(b.changes[0].blockId)
        || a.changes[1].blockId.localeCompare(b.changes[1].blockId));
    // 多张历史单牌可能提供相同牌面；同一种可见修复只需证明一次路线。
    const seen = new Set<string>();
    return candidates.filter(candidate => {
        const visible = candidate.changes[0];
        const key = visible.blockId + ':' + visible.after.cards.map(cardKey).join(',');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).map(candidate => candidate.changes);
}

export function rankSingleFaceRepairs(position: RulesPosition): readonly FaceRepair[] {
    const counts = new Map<string, number>();
    for (const block of position.blocks) {
        if (block.retired) continue;
        for (const card of block.definition.cards) {
            const key = cardKey(card);
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    }
    const cap = position.inventory?.maxCopies ?? 4;
    // 满库存时不存在符合记账上限的单张替换。
    const faces = PALETTE.filter(card => (counts.get(cardKey(card)) ?? 0) < cap);
    if (!faces.length) return [];
    const live = position.blocks.filter(b => b.location === 'board' || b.location === 'buffer');
    const ranked = live.flatMap(block => {
        const before = block.definition;
        const peers = live.filter(b => b !== block).map(b => b.definition);
        const unmatched = peers.filter(peer => !canMatchFaces(before, peer));
        const matchesBefore = peers.length - unmatched.length;
        return before.cards.flatMap((card, index) => faces.flatMap(face => {
            if (cardsEqual(card, face)) return [];
            const after = replaceFace(before, index, face);
            if (!after) return [];
            const gains = unmatched.filter(peer => canMatchFaces(after, peer)).length;
            const addsEye = after.kind === 'identicalPair' && before.kind !== 'identicalPair';
            if (!gains && !addsEye) return [];
            return [{ blockId: before.id, before, after, matchesBefore, gains,
                onBoard: block.location === 'board', sameSuit: card.suit === face.suit }];
        }));
    });
    ranked.sort((a, b) => a.matchesBefore - b.matchesBefore || Number(b.onBoard) - Number(a.onBoard)
        || Number(b.sameSuit) - Number(a.sameSuit) || b.gains - a.gains);
    return ranked;
}

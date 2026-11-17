// 中文注释：保留旧文件路径和资源 ID。残局修复只枚举单张替换，不重组或重摆。
import type { BlockDefinition, BlockID } from './BlockTypes';
import { SUITS, RANKS, cardKey, cardsEqual } from './CardTypes';
import type { Card } from './CardTypes';
import { matchSingleWithPair } from './CombinationResolver';
import type { RulesPosition } from './GameState';

export interface FaceRepair {
    readonly blockId: BlockID;
    readonly before: BlockDefinition;
    readonly after: BlockDefinition;
}

const PALETTE = SUITS.flatMap(suit => RANKS.map(rank => ({ suit, rank })));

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
    if (distance > 2) return null;
    // 双块保持宽度和朝向，另一半保留在原来的一侧。
    if (distance && (index === 0 ? replacement.rank > other.rank : replacement.rank < other.rank)) return null;
    const cards = index === 0 ? [replacement, other] as const : [other, replacement] as const;
    return { ...definition, kind: distance === 0 ? 'identicalPair' : distance === 1 ? 'sequencePair' : 'gapPair', cards };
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

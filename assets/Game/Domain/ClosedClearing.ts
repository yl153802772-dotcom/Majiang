/**
 * 新生成关的可消除结构证书。顶点是不可拆牌块，边是真实吃/碰/杠。
 * 每个连通分量必须是：①同面、偶数块、至多一个单块；或②等量单块/非同面双块，
 * 且任意两侧都能吃。删除任意合法边后仍满足原条件，故不依赖玩家沿开局原组操作。
 * 这里只证明牌型；底槽容量、相邻吃、遮挡及时间仍由原规则检查。
 */
import { cardsEqual } from './CardTypes';
import { isNumberedSuit } from './CardTypes';
import type { BlockDefinition, BlockID } from './BlockTypes';
import type { RulesPosition } from './GameState';

export function closedUnitMatches(a: BlockDefinition, b: BlockDefinition): boolean {
    if (a.cards.length === 1 || b.cards.length === 1) {
        const single = a.cards.length === 1 ? a : b, pair = a.cards.length === 1 ? b : a;
        if (pair.cards.length !== 2) return false;
        const c = single.cards[0], x = pair.cards[0], y = pair.cards[1];
        if (cardsEqual(x, y)) return cardsEqual(c, x);
        if (!isNumberedSuit(c.suit) || c.suit !== x.suit || c.suit !== y.suit) return false;
        const low = Math.min(c.rank, x.rank, y.rank), high = Math.max(c.rank, x.rank, y.rank);
        return c.rank !== x.rank && c.rank !== y.rank && x.rank !== y.rank && high - low === 2;
    }
    return a.kind === 'identicalPair' && b.kind === 'identicalPair'
        && cardsEqual(a.cards[0], a.cards[1]) && cardsEqual(b.cards[0], b.cards[1])
        && cardsEqual(a.cards[0], b.cards[0]);
}

/** null 即不符合强约束；数组中的每一对都是不重复的真实3/4张完整单位。 */
export function closedClearingUnits(blocks: readonly BlockDefinition[]): readonly (readonly [BlockID, BlockID])[] | null {
    const visited = new Set<number>();
    const units: Array<readonly [BlockID, BlockID]> = [];
    for (let start = 0; start < blocks.length; start++) {
        if (visited.has(start)) continue;
        const todo = [start], component: BlockDefinition[] = [];
        visited.add(start);
        while (todo.length) {
            const i = todo.pop()!;
            component.push(blocks[i]);
            for (let j = 0; j < blocks.length; j++) {
                if (!visited.has(j) && closedUnitMatches(blocks[i], blocks[j])) {
                    visited.add(j); todo.push(j);
                }
            }
        }
        const singles = component.filter(b => b.cards.length === 1);
        const doubles = component.filter(b => b.cards.length === 2);
        const same = component.every(b => b.cards.every(c => cardsEqual(c, component[0].cards[0])));
        if (same) {
            if (singles.length > 1 || component.length % 2) return null;
            const ordered = singles.concat(doubles);
            for (let i = 0; i < ordered.length; i += 2) units.push([ordered[i].id, ordered[i + 1].id]);
        } else {
            if (!singles.length || singles.length !== doubles.length
                || doubles.some(b => b.kind === 'identicalPair')
                || singles.some(a => doubles.some(b => !closedUnitMatches(a, b)))) return null;
            singles.forEach((a, i) => units.push([a.id, doubles[i].id]));
        }
    }
    return units;
}

export function remainingClosedUnits(position: RulesPosition): ReturnType<typeof closedClearingUnits> {
    return closedClearingUnits(position.blocks.filter(b => b.location === 'board' || b.location === 'buffer').map(b => b.definition));
}

import { ALL_CARDS, NUMBERED_SUITS, ZODIAC_SHEEP_CARD, cardKey, cardsEqual, isNumberedSuit } from '../Domain/CardTypes';
import type { Card, Rank } from '../Domain/CardTypes';
import { LARGE_TABLE_SPECIAL_MIN_TILES } from '../Domain/SpecialTileSkin';
import { matchSingleWithPair } from '../Domain/CombinationResolver';

export type TileUnit = readonly [readonly Card[], readonly Card[]];
interface Option { readonly face: Card; readonly peng: number; readonly kong: number; readonly amount: number; readonly flags: number; readonly cost: number; }
interface Node { readonly cost: number; readonly parent: Node | null; readonly option: Option | null; }
interface ChiTemplate { readonly single: Card; readonly pair: readonly [Card, Card]; readonly gap: boolean; }

/** 显式种子源由调用者提供；先约束整个配方图，再分配牌桌位置。失败不退回旧的不安全牌池。 */
export function buildClosedTilePool(tiles: number, maxCopies: number, gapRatio: number, next: () => number): readonly TileUnit[] {
    const pick = (n: number): number => Math.floor(next() * n);
    const shuffle = <T>(array: T[]): T[] => {
        for (let i = array.length - 1; i > 0; i--) { const j = pick(i + 1); [array[i], array[j]] = [array[j], array[i]]; }
        return array;
    };
    const card = (suit: Card['suit'], rank: number): Card => ({ suit, rank: rank as Rank });
    for (let attempt = 0; attempt < 24; attempt++) {
        const stock = new Map<string, number>(), units: TileUnit[] = [];
        const count = (c: Card): number => stock.get(cardKey(c)) ?? 0;
        const add = (unit: TileUnit): void => {
            units.push(unit);
            for (const c of unit[0].concat(unit[1])) stock.set(cardKey(c), count(c) + 1);
        };
        const templates: ChiTemplate[] = [];
        for (const suit of NUMBERED_SUITS) {
            const sets = [[2, 8], [3, 7], [1, 5, 9], [1, 6], [4, 9]];
            const singles = sets[pick(sets.length)];
            for (const rank of singles) for (let a = 1; a <= 8; a++) for (let b = a + 1; b <= Math.min(9, a + 2); b++) {
                const pair: readonly [Card, Card] = [card(suit, a), card(suit, b)], single = card(suit, rank);
                if (matchSingleWithPair(single, pair) && !singles.some(other => other !== rank && matchSingleWithPair(card(suit, other), pair))) {
                    templates.push({ single, pair, gap: b - a === 2 });
                }
            }
        }
        const chiCount = Math.max(4, Math.min(Math.floor((tiles - 24) / 12) * 4, Math.floor(tiles * .45 / 12) * 4));
        let failed = false;
        for (let i = 0; i < chiCount; i++) {
            let choices = templates.filter(t => [t.single].concat(t.pair).every(c => count(c) < maxCopies));
            const gaps = choices.filter(t => t.gap), sequences = choices.filter(t => !t.gap);
            if (gaps.length && sequences.length) choices = next() < gapRatio ? gaps : sequences;
            if (!choices.length) { failed = true; break; }
            const t = choices[pick(choices.length)]; add([[t.single], t.pair]);
        }
        if (failed) continue;
        // 大桌面（>=132张）每局确定性限量投放 1 组剪纸生肖羊（3 张碰或 4 张杠），与 38 种标准牌正交、0 卡手率。
        let zodiacTiles = 0;
        let initialFlags = 0;
        if (tiles >= LARGE_TABLE_SPECIAL_MIN_TILES && maxCopies >= 4) {
            const zodiacKong = next() < 0.5;
            if (zodiacKong) {
                add([[ZODIAC_SHEEP_CARD, ZODIAC_SHEEP_CARD], [ZODIAC_SHEEP_CARD, ZODIAC_SHEEP_CARD]]);
                zodiacTiles = 4;
                initialFlags = 2 | 4;
            } else {
                add([[ZODIAC_SHEEP_CARD], [ZODIAC_SHEEP_CARD, ZODIAC_SHEEP_CARD]]);
                zodiacTiles = 3;
                initialFlags = 1 | 4;
            }
        }
        const chiSingles = new Set(units.map(u => cardKey(u[0][0]))), forbiddenSingles = new Set<string>();
        for (const unit of units) for (const c of ALL_CARDS) {
            if (matchSingleWithPair(c, unit[1])) forbiddenSingles.add(cardKey(c));
        }
        const remaining = tiles - chiCount * 3 - zodiacTiles;
        let dp = new Map<number, Node>([[initialFlags, { cost: 0, parent: null, option: null }]]);
        for (const face of shuffle(ALL_CARDS.slice())) {
            const options: Option[] = [], max = maxCopies - count(face);
            for (let peng = 0; peng <= 1; peng++) {
                if (peng && (forbiddenSingles.has(cardKey(face)) || chiSingles.has(cardKey(face)))) continue;
                for (let kong = 0; kong * 4 + peng * 3 <= max; kong++) {
                    if ((peng || kong) && chiSingles.has(cardKey(face))) continue;
                    const amount = peng * 3 + kong * 4;
                    options.push({ face, peng, kong, amount,
                        flags: (peng ? 1 : 0) | (kong ? 2 : 0) | (amount && !isNumberedSuit(face.suit) ? 4 : 0),
                        cost: amount ? (count(face) ? 4 : 20) + peng * 2 + pick(5) : 0 });
                }
            }
            const updated = new Map<number, Node>();
            for (const [state, node] of Array.from(dp)) for (const option of options) {
                const total = (state >> 3) + option.amount;
                if (total > remaining) continue;
                const key = (total << 3) | (state & 7) | option.flags, cost = node.cost + option.cost;
                if (!updated.has(key) || cost > updated.get(key)!.cost) updated.set(key, { cost, parent: node, option });
            }
            dp = updated;
        }
        let node: Node | null | undefined = dp.get((remaining << 3) | 7);
        if (!node) continue;
        while (node?.option) {
            const o: Option = node.option, c = o.face;
            if (o.peng) add([[c], [c, c]]);
            for (let i = 0; i < o.kong; i++) add([[c, c], [c, c]]);
            node = node.parent;
        }
        if (units.reduce((n, u) => n + u[0].length + u[1].length, 0) !== tiles
            || Array.from(stock.values()).some(n => n > maxCopies)) throw Error('Closed tile inventory mismatch');
        return shuffle(units);
    }
    throw Error('Cannot construct closed tile pool: ' + tiles);
}

export function closedBlockKind(cards: readonly Card[]): 'single' | 'identicalPair' | 'sequencePair' | 'gapPair' {
    return cards.length === 1 ? 'single' : cardsEqual(cards[0], cards[1]) ? 'identicalPair'
        : Math.abs(cards[0].rank - cards[1].rank) === 1 ? 'sequencePair' : 'gapPair';
}

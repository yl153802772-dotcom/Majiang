/**
 * 牌面基础类型。
 * CARD-02：万筒条27种＋风牌4种、花牌4种、箭牌3种，共38种。
 * 纯 TypeScript：不依赖 cc、wx、Framework 单例、随机、网络或存储。
 */

/** 花色：万 / 筒 / 条 / 风 / 花 / 箭 / 生肖彩蛋。 */
export type Suit = 'wan' | 'tong' | 'tiao' | 'feng' | 'hua' | 'jian' | 'zodiac';

/** 点数：1～9。 */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** 单张牌面。 */
export interface Card {
    readonly suit: Suit;
    readonly rank: Rank;
}

/** 合法花色，顺序稳定，供校验与诊断使用。 */
export const NUMBERED_SUITS: readonly Suit[] = ['wan', 'tong', 'tiao'];
export const SUITS: readonly Suit[] = ['wan', 'tong', 'tiao', 'feng', 'hua', 'jian', 'zodiac'];

/** 合法点数，顺序稳定，供校验与诊断使用。 */
export const RANKS: readonly Rank[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** 年度限定「传统剪纸生肖羊」彩蛋牌（不计入 38 种基础标准牌 ALL_CARDS，仅在大桌面按规则限量投放）。 */
export const ZODIAC_SHEEP_CARD: Card = Object.freeze({ suit: 'zodiac', rank: 1 });

export const SPECIAL_CARDS: readonly Card[] = ['feng', 'hua', 'jian'].flatMap(suit =>
    RANKS.slice(0, suit === 'jian' ? 3 : 4).map(rank => ({ suit: suit as Suit, rank })));
export const ALL_CARDS: readonly Card[] = NUMBERED_SUITS.flatMap(suit => RANKS.map(rank => ({ suit, rank }))).concat(SPECIAL_CARDS);
export const GENERATION_DECK_TILES = 144;

export function isNumberedSuit(suit: Suit): boolean {
    return suit === 'wan' || suit === 'tong' || suit === 'tiao';
}

export function isZodiacSheep(card: Card): boolean {
    return card.suit === 'zodiac' && card.rank === 1;
}

/** 特殊牌名称与稳定编号；编号只用于标识，不表示可连续吃牌。 */
export function specialCardName(card: Card): string | null {
    if (card.suit === 'zodiac') return card.rank === 1 ? '羊' : null;
    const names = card.suit === 'feng' ? ['东','南','西','北']
        : card.suit === 'hua' ? ['梅','兰','竹','菊'] : card.suit === 'jian' ? ['中','发','白'] : null;
    return names?.[card.rank - 1] ?? null;
}

/** 运行时判定花色；接收 unknown 以便校验外部数据。 */
export function isSuit(value: unknown): value is Suit {
    return typeof value === 'string' && SUITS.some(suit => suit === value);
}

/** 运行时判定点数；仅接受 1～9 的整数。 */
export function isRank(value: unknown): value is Rank {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 9;
}

/** 运行时判定完整牌面。 */
export function isCard(value: unknown): value is Card {
    if (typeof value !== 'object' || value === null) return false;
    const { suit, rank } = value as { readonly suit?: unknown; readonly rank?: unknown };
    return isSuit(suit) && isRank(rank) && (isNumberedSuit(suit) || rank <= (suit === 'zodiac' ? 1 : suit === 'jian' ? 3 : 4));
}

/** 牌面相等比较：花色与点数都相同。 */
export function cardsEqual(a: Card, b: Card): boolean {
    return a.suit === b.suit && a.rank === b.rank;
}

/** 稳定牌面键，用于计数或诊断，不作为游戏状态。 */
export function cardKey(card: Card): string {
    return card.suit + ':' + card.rank;
}

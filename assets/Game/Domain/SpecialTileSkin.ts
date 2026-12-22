/**
 * 特色牌面映射与彩蛋奖励常量（纯 Domain，零引擎依赖）。
 * 规则约束：花牌底层槽位始终保持 hua:1~4（0 卡手率），按局桌面规模与已装备吉祥套牌映射视觉皮肤；
 * 生肖彩蛋牌（zodiac:1）仅在大桌面（>=132 张）限量投放 1 组（3 或 4 张）。
 */

import { isZodiacSheep, specialCardName } from './CardTypes';
import type { Card } from './CardTypes';

export type FlowerSkinSet = 'flowers' | 'seasons' | 'blessing_wealth' | 'blessing_sheep';
export type EquippedBlessingSkin = 'blessing_wealth' | 'blessing_sheep' | null;

/** 投放剪纸生肖羊与春夏秋冬轮换的最小大桌面张数门槛。 */
export const LARGE_TABLE_SPECIAL_MIN_TILES = 132;
/** 消除剪纸生肖羊在普通关/每日挑战奖励的倒计时秒数。 */
export const ZODIAC_BONUS_SECONDS = 15;
/** 剪纸生肖羊在 special_tiles_v1 图集中的语义帧名。 */
export const ZODIAC_SHEEP_FRAME_ID = 'zodiac_sheep_papercut';

export const FLOWER_SKIN_FRAMES: Readonly<Record<Exclude<FlowerSkinSet, 'flowers'>, readonly [string, string, string, string]>> = Object.freeze({
    seasons: Object.freeze(['season_spring', 'season_summer', 'season_autumn', 'season_winter'] as const),
    blessing_wealth: Object.freeze(['bless_gong', 'bless_xi', 'bless_fa', 'bless_cai'] as const),
    blessing_sheep: Object.freeze(['bless_yang', 'bless_nian', 'bless_da', 'bless_ji'] as const),
});

export const FLOWER_SKIN_LABELS: Readonly<Record<FlowerSkinSet, readonly [string, string, string, string]>> = Object.freeze({
    flowers: Object.freeze(['梅', '兰', '竹', '菊'] as const),
    seasons: Object.freeze(['春', '夏', '秋', '冬'] as const),
    blessing_wealth: Object.freeze(['恭', '喜', '发', '财'] as const),
    blessing_sheep: Object.freeze(['羊', '年', '大', '吉'] as const),
});

export const FLOWER_SKIN_TITLES: Readonly<Record<FlowerSkinSet, string>> = Object.freeze({
    flowers: '梅兰竹菊',
    seasons: '春夏秋冬',
    blessing_wealth: '恭喜发财',
    blessing_sheep: '羊年大吉',
});

export function isBlessingFlowerSkin(skin: FlowerSkinSet): boolean {
    return skin === 'blessing_wealth' || skin === 'blessing_sheep';
}

/** 确定性解析本局花牌皮肤：已装备吉祥套牌优先；大桌面按种子在梅兰竹菊/春夏秋冬间轮换；小桌面保持轻量化花牌。 */
export function resolveFlowerSkin(tileCount: number, seed: number, equippedBlessing: EquippedBlessingSkin = null): FlowerSkinSet {
    if (equippedBlessing === 'blessing_wealth' || equippedBlessing === 'blessing_sheep') return equippedBlessing;
    if (tileCount >= LARGE_TABLE_SPECIAL_MIN_TILES) {
        return Math.abs(seed | 0) % 2 === 1 ? 'seasons' : 'flowers';
    }
    return 'flowers';
}

/** 返回该牌在 special_tiles_v1 图集中的语义帧名；普通牌或默认花牌返回 null。 */
export function specialTileFrameId(card: Card, flowerSkin: FlowerSkinSet): string | null {
    if (isZodiacSheep(card)) return ZODIAC_SHEEP_FRAME_ID;
    if (card.suit === 'hua' && flowerSkin !== 'flowers') {
        return FLOWER_SKIN_FRAMES[flowerSkin][card.rank - 1] ?? null;
    }
    return null;
}

/** 返回特色牌的展示字面（用于图集未就绪时的优雅回退、播报与诊断）。 */
export function specialTileDisplayName(card: Card, flowerSkin: FlowerSkinSet): string | null {
    if (isZodiacSheep(card)) return '羊';
    if (card.suit === 'hua') return FLOWER_SKIN_LABELS[flowerSkin][card.rank - 1] ?? null;
    return specialCardName(card);
}

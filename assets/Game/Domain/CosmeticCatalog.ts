/**
 * V1.1 M4 装扮目录、解锁条件与 3 局试用规则（纯 Domain，零引擎/墙钟/随机依赖）。
 * 严格对齐 Phase 1 Step B 29 项远程资源逻辑 ID（bundle: game-cosmetics）。
 */

import type { EquippedBlessingSkin } from './SpecialTileSkin';

export type CosmeticSlot = 'tileBack' | 'tableBg' | 'blessingSkin' | 'avatarFrame' | 'rankBanner';

export const COSMETIC_SLOTS: readonly CosmeticSlot[] = Object.freeze([
    'tileBack',
    'tableBg',
    'blessingSkin',
    'avatarFrame',
    'rankBanner',
] as const);

export const COSMETIC_SLOT_LABELS: Readonly<Record<CosmeticSlot, string>> = Object.freeze({
    tileBack: '牌背',
    tableBg: '桌布',
    blessingSkin: '花牌',
    avatarFrame: '头像框',
    rankBanner: '榜纹',
});

export const COSMETIC_TRIAL_ROUNDS = 3;

export interface CosmeticUnlockProgress {
    readonly completedNormalLevel: number;
    readonly dailyCalendarStamps: number;
    readonly arenaWins: number;
    readonly arenaTitleProgress: number;
}

export interface CosmeticItemDef {
    readonly id: string;
    readonly slot: CosmeticSlot;
    readonly name: string;
    readonly unlockHint: string;
    readonly defaultOwned?: boolean;
    /** 远程 Bundle 内资源路径（相对 game-cosmetics）；默认项或图集帧按类型读取。 */
    readonly texturePath?: string;
    readonly palettePath?: string;
    readonly spriteFramePath?: string;
    readonly atlasFrame?: string;
    readonly blessingSkin?: EquippedBlessingSkin;
    readonly isUnlockedByProgress: (progress: CosmeticUnlockProgress) => boolean;
}

export const DEFAULT_EQUIPPED_COSMETICS: Readonly<Record<CosmeticSlot, string>> = Object.freeze({
    tileBack: 'tile_back_jade',
    tableBg: 'default',
    blessingSkin: 'default',
    avatarFrame: 'frame_cloud_novice',
    rankBanner: 'default',
});

export const COSMETIC_ITEMS: readonly CosmeticItemDef[] = Object.freeze([
    // --- 牌背（4 套主贴图 + 4 套 64×32 色板）---
    {
        id: 'tile_back_jade',
        slot: 'tileBack',
        name: '翠玉青瓷',
        unlockHint: '默认拥有',
        defaultOwned: true,
        texturePath: 'TileBacks/tile_back_jade/texture',
        palettePath: 'TileBacks/tile_back_jade_palette/texture',
        isUnlockedByProgress: () => true,
    },
    {
        id: 'tile_back_white_jade',
        slot: 'tileBack',
        name: '云白玉雕',
        unlockHint: '普通模式通关 5 关解锁',
        texturePath: 'TileBacks/tile_back_white_jade/texture',
        palettePath: 'TileBacks/tile_back_white_jade_palette/texture',
        isUnlockedByProgress: p => p.completedNormalLevel >= 5,
    },
    {
        id: 'tile_back_porcelain',
        slot: 'tileBack',
        name: '青花雅韵',
        unlockHint: '每日挑战累计 3 枚印章解锁',
        texturePath: 'TileBacks/tile_back_porcelain/texture',
        palettePath: 'TileBacks/tile_back_porcelain_palette/texture',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 3,
    },
    {
        id: 'tile_back_obsidian_gold',
        slot: 'tileBack',
        name: '黑曜鎏金',
        unlockHint: '擂台赛累计 3 胜解锁',
        texturePath: 'TileBacks/tile_back_obsidian_gold/texture',
        palettePath: 'TileBacks/tile_back_obsidian_gold_palette/texture',
        isUnlockedByProgress: p => p.arenaWins >= 3 || p.arenaTitleProgress >= 3,
    },

    // --- 牌桌背景（默认晴空 + 3 张 900×1600 远程桌布）---
    {
        id: 'default',
        slot: 'tableBg',
        name: '云端晴空',
        unlockHint: '默认拥有',
        defaultOwned: true,
        isUnlockedByProgress: () => true,
    },
    {
        id: 'bg_jiangnan_bamboo',
        slot: 'tableBg',
        name: '江南竹韵',
        unlockHint: '普通模式通关 3 关解锁',
        spriteFramePath: 'TableBackgrounds/bg_jiangnan_bamboo/spriteFrame',
        isUnlockedByProgress: p => p.completedNormalLevel >= 3,
    },
    {
        id: 'bg_golden_clouds',
        slot: 'tableBg',
        name: '金霞云海',
        unlockHint: '每日挑战累计 6 枚印章解锁',
        spriteFramePath: 'TableBackgrounds/bg_golden_clouds/spriteFrame',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 6,
    },
    {
        id: 'bg_starry_pavilion',
        slot: 'tableBg',
        name: '星河玉阁',
        unlockHint: '擂台赛累计 5 胜解锁',
        spriteFramePath: 'TableBackgrounds/bg_starry_pavilion/spriteFrame',
        isUnlockedByProgress: p => p.arenaWins >= 5,
    },

    // --- 花牌祝福套牌（默认花牌轮换 + 恭喜发财 + 羊年大吉）---
    {
        id: 'default',
        slot: 'blessingSkin',
        name: '经典花季',
        unlockHint: '默认拥有（大桌面轮换春夏秋冬）',
        defaultOwned: true,
        blessingSkin: null,
        atlasFrame: 'season_spring',
        isUnlockedByProgress: () => true,
    },
    {
        id: 'blessing_wealth',
        slot: 'blessingSkin',
        name: '恭喜发财',
        unlockHint: '每日挑战累计 2 枚印章解锁',
        blessingSkin: 'blessing_wealth',
        atlasFrame: 'bless_gong',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 2,
    },
    {
        id: 'blessing_sheep',
        slot: 'blessingSkin',
        name: '羊年大吉',
        unlockHint: '每日 5 印章或擂台 1 胜解锁',
        blessingSkin: 'blessing_sheep',
        atlasFrame: 'bless_yang',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 5 || p.arenaWins >= 1,
    },

    // --- 头像框（6 套 128×128，位于 avatar_frames_v1 图集）---
    {
        id: 'frame_cloud_novice',
        slot: 'avatarFrame',
        name: '云端新秀',
        unlockHint: '默认拥有',
        defaultOwned: true,
        atlasFrame: 'frame_cloud_novice',
        isUnlockedByProgress: () => true,
    },
    {
        id: 'frame_jiangnan_bamboo',
        slot: 'avatarFrame',
        name: '江南雀客',
        unlockHint: '普通模式通关 3 关解锁',
        atlasFrame: 'frame_jiangnan_bamboo',
        isUnlockedByProgress: p => p.completedNormalLevel >= 3,
    },
    {
        id: 'frame_porcelain',
        slot: 'avatarFrame',
        name: '青花雅士',
        unlockHint: '每日挑战累计 4 枚印章解锁',
        atlasFrame: 'frame_porcelain',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 4,
    },
    {
        id: 'frame_golden_wheat',
        slot: 'avatarFrame',
        name: '百胜金穗',
        unlockHint: '普通模式通关 15 关解锁',
        atlasFrame: 'frame_golden_wheat',
        isUnlockedByProgress: p => p.completedNormalLevel >= 15,
    },
    {
        id: 'frame_zodiac_sheep',
        slot: 'avatarFrame',
        name: '生肖瑞羊',
        unlockHint: '每日挑战累计 8 枚印章解锁',
        atlasFrame: 'frame_zodiac_sheep',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 8,
    },
    {
        id: 'frame_arena_champion',
        slot: 'avatarFrame',
        name: '擂台至尊',
        unlockHint: '擂台赛累计 5 胜解锁',
        atlasFrame: 'frame_arena_champion',
        isUnlockedByProgress: p => p.arenaWins >= 5,
    },

    // --- 榜单铭牌横幅（默认素雅 + 3 套 512×96，位于 avatar_frames_v1 图集）---
    {
        id: 'default',
        slot: 'rankBanner',
        name: '云端素雅',
        unlockHint: '默认拥有',
        defaultOwned: true,
        isUnlockedByProgress: () => true,
    },
    {
        id: 'banner_rank_jade',
        slot: 'rankBanner',
        name: '翡翠雅纹',
        unlockHint: '普通模式通关 8 关解锁',
        atlasFrame: 'banner_rank_jade',
        isUnlockedByProgress: p => p.completedNormalLevel >= 8,
    },
    {
        id: 'banner_rank_gold',
        slot: 'rankBanner',
        name: '鎏金荣耀',
        unlockHint: '擂台赛累计 3 胜解锁',
        atlasFrame: 'banner_rank_gold',
        isUnlockedByProgress: p => p.arenaWins >= 3,
    },
    {
        id: 'banner_rank_festive',
        slot: 'rankBanner',
        name: '瑞羊贺岁',
        unlockHint: '每日挑战累计 6 枚印章解锁',
        atlasFrame: 'banner_rank_festive',
        isUnlockedByProgress: p => p.dailyCalendarStamps >= 6,
    },
]);

export interface CosmeticTrial {
    readonly itemId: string;
    readonly remainingRounds: number;
}

export interface CosmeticsState {
    readonly equipped: Readonly<Record<CosmeticSlot, string>>;
    readonly owned: readonly string[];
    readonly trials: Readonly<Partial<Record<CosmeticSlot, CosmeticTrial>>>;
}

export function cosmeticsForSlot(slot: CosmeticSlot): readonly CosmeticItemDef[] {
    return COSMETIC_ITEMS.filter(item => item.slot === slot);
}

export function findCosmeticItem(slot: CosmeticSlot, id: string): CosmeticItemDef | undefined {
    return COSMETIC_ITEMS.find(item => item.slot === slot && item.id === id);
}

export function initialCosmeticsState(): CosmeticsState {
    return freezeCosmeticsState({
        equipped: { ...DEFAULT_EQUIPPED_COSMETICS },
        owned: [],
        trials: {},
    });
}

export function freezeCosmeticsState(state: CosmeticsState): CosmeticsState {
    const trials: Partial<Record<CosmeticSlot, CosmeticTrial>> = {};
    for (const slot of COSMETIC_SLOTS) {
        const entry = state.trials[slot];
        if (entry) trials[slot] = Object.freeze({ itemId: entry.itemId, remainingRounds: entry.remainingRounds });
    }
    return Object.freeze({
        equipped: Object.freeze({
            tileBack: state.equipped.tileBack,
            tableBg: state.equipped.tableBg,
            blessingSkin: state.equipped.blessingSkin,
            avatarFrame: state.equipped.avatarFrame,
            rankBanner: state.equipped.rankBanner,
        }),
        owned: Object.freeze(Array.from(new Set(state.owned))),
        trials: Object.freeze(trials),
    });
}

export function normalizeCosmeticsState(raw: unknown): CosmeticsState {
    if (!raw || typeof raw !== 'object') return initialCosmeticsState();
    const input = raw as Partial<CosmeticsState>;
    const equipped: Record<CosmeticSlot, string> = { ...DEFAULT_EQUIPPED_COSMETICS };
    if (input.equipped && typeof input.equipped === 'object') {
        for (const slot of COSMETIC_SLOTS) {
            const candidate = (input.equipped as Partial<Record<CosmeticSlot, unknown>>)[slot];
            if (typeof candidate === 'string' && findCosmeticItem(slot, candidate)) {
                equipped[slot] = candidate;
            }
        }
    }
    const owned: string[] = [];
    if (Array.isArray(input.owned)) {
        for (const id of input.owned) {
            if (typeof id === 'string' && id !== 'default' && COSMETIC_ITEMS.some(item => item.id === id && !item.defaultOwned)) {
                if (!owned.includes(id)) owned.push(id);
            }
        }
    }
    const trials: Partial<Record<CosmeticSlot, CosmeticTrial>> = {};
    if (input.trials && typeof input.trials === 'object') {
        for (const slot of COSMETIC_SLOTS) {
            const entry = (input.trials as Partial<Record<CosmeticSlot, unknown>>)[slot] as Partial<CosmeticTrial> | undefined;
            if (entry && typeof entry.itemId === 'string' && findCosmeticItem(slot, entry.itemId)
                && Number.isSafeInteger(entry.remainingRounds) && entry.remainingRounds! > 0 && entry.remainingRounds! <= 30) {
                trials[slot] = { itemId: entry.itemId, remainingRounds: entry.remainingRounds! };
            }
        }
    }
    return freezeCosmeticsState({ equipped, owned, trials });
}

export function isCosmeticUnlocked(
    slot: CosmeticSlot,
    itemId: string,
    state: CosmeticsState,
    progress: CosmeticUnlockProgress,
): boolean {
    const def = findCosmeticItem(slot, itemId);
    if (!def) return false;
    if (def.defaultOwned) return true;
    if (state.owned.includes(itemId)) return true;
    return def.isUnlockedByProgress(progress);
}

export function activeTrialForSlot(state: CosmeticsState, slot: CosmeticSlot): CosmeticTrial | null {
    const entry = state.trials[slot];
    if (!entry || entry.remainingRounds <= 0 || !findCosmeticItem(slot, entry.itemId)) return null;
    return entry;
}

/** 解析当前某槽位实际生效的装扮 ID：有效试用优先，其次已装备且已解锁，最后回退槽位默认。 */
export function effectiveCosmeticId(
    state: CosmeticsState,
    slot: CosmeticSlot,
    progress: CosmeticUnlockProgress,
): string {
    const trial = activeTrialForSlot(state, slot);
    if (trial) return trial.itemId;
    const equippedId = state.equipped[slot];
    if (isCosmeticUnlocked(slot, equippedId, state, progress)) return equippedId;
    return DEFAULT_EQUIPPED_COSMETICS[slot];
}

export function resolveEquippedBlessingSkin(
    state: CosmeticsState,
    progress: CosmeticUnlockProgress,
): EquippedBlessingSkin {
    const id = effectiveCosmeticId(state, 'blessingSkin', progress);
    const def = findCosmeticItem('blessingSkin', id);
    return def?.blessingSkin ?? null;
}

export function equipCosmeticItem(
    state: CosmeticsState,
    slot: CosmeticSlot,
    itemId: string,
    progress: CosmeticUnlockProgress,
): CosmeticsState | null {
    const def = findCosmeticItem(slot, itemId);
    if (!def) return null;
    const trial = activeTrialForSlot(state, slot);
    const unlocked = isCosmeticUnlocked(slot, itemId, state, progress);
    if (!unlocked && trial?.itemId !== itemId) return null;
    const nextTrials: Partial<Record<CosmeticSlot, CosmeticTrial>> = { ...state.trials };
    if (unlocked && nextTrials[slot] && nextTrials[slot]!.itemId !== itemId) {
        delete nextTrials[slot];
    }
    const nextOwned = unlocked && !def.defaultOwned && !state.owned.includes(itemId)
        ? state.owned.concat(itemId) : state.owned;
    return freezeCosmeticsState({
        equipped: { ...state.equipped, [slot]: itemId },
        owned: nextOwned,
        trials: nextTrials,
    });
}

export function grantCosmeticTrialItem(
    state: CosmeticsState,
    slot: CosmeticSlot,
    itemId: string,
    rounds = COSMETIC_TRIAL_ROUNDS,
): CosmeticsState | null {
    const def = findCosmeticItem(slot, itemId);
    if (!def || def.defaultOwned || !Number.isSafeInteger(rounds) || rounds < 1 || rounds > 30) return null;
    const existing = activeTrialForSlot(state, slot);
    const nextRounds = existing?.itemId === itemId ? Math.min(30, existing.remainingRounds + rounds) : rounds;
    return freezeCosmeticsState({
        equipped: state.equipped,
        owned: state.owned,
        trials: { ...state.trials, [slot]: { itemId, remainingRounds: nextRounds } },
    });
}

export function consumeCosmeticTrialRound(
    state: CosmeticsState,
): { readonly next: CosmeticsState; readonly expiredSlots: readonly CosmeticSlot[] } {
    const nextTrials: Partial<Record<CosmeticSlot, CosmeticTrial>> = {};
    const expiredSlots: CosmeticSlot[] = [];
    let changed = false;
    for (const slot of COSMETIC_SLOTS) {
        const entry = state.trials[slot];
        if (!entry) continue;
        changed = true;
        const left = entry.remainingRounds - 1;
        if (left > 0) nextTrials[slot] = { itemId: entry.itemId, remainingRounds: left };
        else expiredSlots.push(slot);
    }
    if (!changed) return { next: state, expiredSlots: [] };
    return {
        next: freezeCosmeticsState({
            equipped: state.equipped,
            owned: state.owned,
            trials: nextTrials,
        }),
        expiredSlots,
    };
}

export function mergeCosmeticsStates(local: CosmeticsState, remoteRaw: unknown): CosmeticsState {
    const remote = normalizeCosmeticsState(remoteRaw);
    const owned = Array.from(new Set([...local.owned, ...remote.owned]));
    const equipped: Record<CosmeticSlot, string> = { ...local.equipped };
    for (const slot of COSMETIC_SLOTS) {
        if (equipped[slot] === DEFAULT_EQUIPPED_COSMETICS[slot] && remote.equipped[slot] !== DEFAULT_EQUIPPED_COSMETICS[slot]) {
            equipped[slot] = remote.equipped[slot];
        }
    }
    return freezeCosmeticsState({
        equipped,
        owned,
        trials: local.trials,
    });
}

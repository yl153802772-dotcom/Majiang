import type { LevelDefinition } from './LevelDefinition';

/** 中文注释：固定旧关继续使用六分钟；生成普通关按初始牌量冻结时长。 */
export const LEGACY_NORMAL_ROUND_SECONDS = 360;
export const ARENA_ROUND_SECONDS = 600;
export const NORMAL_ROUND_TIME_TIERS = [
    { tiles: 14, seconds: 180 },
    { tiles: 48, seconds: 240 },
    { tiles: 72, seconds: 300 },
    { tiles: 108, seconds: 360 },
    { tiles: 216, seconds: 600 },
    { tiles: 324, seconds: 840 },
] as const;
export const MAX_NORMAL_ROUND_SECONDS = 840;

/** 每个整块约三秒选牌并预留观察时间；档位之间的牌量使用较高一档。 */
export function normalRoundSeconds(tileCount: number): number {
    if (!Number.isSafeInteger(tileCount) || tileCount < 1 || tileCount > 324) {
        throw new Error('Invalid normal round tile count');
    }
    return NORMAL_ROUND_TIME_TIERS.find(tier => tileCount <= tier.tiles)!.seconds;
}

export function roundSecondsForLevel(level: LevelDefinition, mode: 'normal' | 'arena' = 'normal'): number {
    if (mode === 'arena') return ARENA_ROUND_SECONDS;
    return level.generation ? normalRoundSeconds(level.generation.tileCount) : LEGACY_NORMAL_ROUND_SECONDS;
}

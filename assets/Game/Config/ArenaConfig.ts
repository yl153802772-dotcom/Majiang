import { DIFFICULTY_PROFILES } from './DifficultyProfiles';
import type { DifficultyProfile } from './DifficultyProfiles';
import { generateLevel } from './GeneratedLevel';
import { ENERGY_POLICY } from '../Domain/EnergyPolicy';

/** 首版：180张、10分钟、每局1体力；吃碰杠与8秒连击计分见Domain/ArenaScoring。 */
export const ARENA_POLICY = { tiles: 180, roundSeconds: 600, energyMax: ENERGY_POLICY.max, entryCost: 1, titleWins: 10 } as const;
export const ARENA_PROFILE: DifficultyProfile = { ...DIFFICULTY_PROFILES[2], tiles: 180 };
export function generateArenaLevel(seed: number, roundId: string) {
    const generated = generateLevel(2, seed, ARENA_PROFILE);
    return { ...generated, level: { ...generated.level,
        contentVersion: generated.level.contentVersion + ':arena-v2-score1:' + roundId } };
}

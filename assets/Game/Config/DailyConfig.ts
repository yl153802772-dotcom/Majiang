import {generateLevel} from './GeneratedLevel';
import {DIFFICULTY_PROFILES} from './DifficultyProfiles';
export interface DailyTierConfig {
    readonly index: 0 | 1 | 2;
    readonly label: string;
    readonly tiles: 72 | 132 | 190;
    readonly seconds: 240 | 420 | 600;
    readonly progressPoints: 1 | 2;
    readonly profileIndex: 1 | 2 | 3;
}
/** 每日挑战三阶梯：第1阶热身(72张/4分钟/+1)，第2阶进阶(132张/7分钟/+1)，第3阶决胜(190张/10分钟/+2)。 */
export const DAILY_TIERS: readonly [DailyTierConfig, DailyTierConfig, DailyTierConfig] = [
    { index: 0, label: '热身', tiles: 72, seconds: 240, progressPoints: 1, profileIndex: 1 },
    { index: 1, label: '进阶', tiles: 132, seconds: 420, progressPoints: 1, profileIndex: 3 },
    { index: 2, label: '决胜', tiles: 190, seconds: 600, progressPoints: 2, profileIndex: 2 },
] as const;
export const DAILY_POLICY={tiles:190,seconds:600,freeEntries:3,unlockCompleted:3,regionTarget:23,titleThresholds:[0,1,3,6,10,15,21,28,36,45],version:'daily-tiers-v2'} as const;
export function dailyTierForWins(todayWins:number):DailyTierConfig{
    const idx=Number.isSafeInteger(todayWins)?Math.max(0,Math.min(2,todayWins)):0;
    return DAILY_TIERS[idx];
}
export function dailyTierByIndex(tierIndex?:number):DailyTierConfig{
    const idx=tierIndex===0||tierIndex===1||tierIndex===2?tierIndex:2;
    return DAILY_TIERS[idx];
}
export function generateDailyLevel(seed:number,tierIndex:0|1|2=2){
    const tier=dailyTierByIndex(tierIndex);
    return generateLevel(2,seed,{...DIFFICULTY_PROFILES[tier.profileIndex],tiles:tier.tiles},'daily');
}

import {generateLevel} from './GeneratedLevel';
import {DIFFICULTY_PROFILES} from './DifficultyProfiles';
export const DAILY_POLICY={tiles:190,seconds:600,freeEntries:3,unlockCompleted:3,regionTarget:23,titleThresholds:[0,1,3,6,10,15,21,28,36,45],version:'daily-190-v1'} as const;
export function generateDailyLevel(seed:number){return generateLevel(2,seed,{...DIFFICULTY_PROFILES[2],tiles:190},'daily');}

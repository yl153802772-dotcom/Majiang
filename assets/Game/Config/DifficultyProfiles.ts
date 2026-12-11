import { LEGACY_NORMAL_ROUND_SECONDS, MAX_NORMAL_ROUND_SECONDS } from '../Domain/RoundTiming';

/** 中文注释：无限关卡的可调初值，不把牌数等同于解题难度。roundSeconds仅为无generation旧关兼容值。 */
export const LEVEL_POLICY={maxTiles:324,roundSeconds:LEGACY_NORMAL_ROUND_SECONDS,maxRoundSeconds:MAX_NORMAL_ROUND_SECONDS,version:'endless-v10'} as const;
export interface DifficultyProfile {readonly tier:number;readonly tiles:number;readonly gapRatio:number;readonly backRatio:number;readonly edgeRatio:number;readonly scatter:number;readonly angle:number;}
export const DIFFICULTY_PROFILES:readonly DifficultyProfile[]=[
 {tier:0,tiles:48,gapRatio:0,backRatio:0,edgeRatio:0,scatter:.15,angle:24},
 {tier:1,tiles:72,gapRatio:.15,backRatio:.05,edgeRatio:.05,scatter:.35,angle:25},
 {tier:2,tiles:108,gapRatio:.30,backRatio:.10,edgeRatio:.08,scatter:.55,angle:26},
 {tier:3,tiles:216,gapRatio:.40,backRatio:.15,edgeRatio:.10,scatter:.75,angle:28},
 {tier:4,tiles:324,gapRatio:.50,backRatio:.20,edgeRatio:.10,scatter:1,angle:30},
];
/** 第一关只练一手：两吃、两碰与一对将，全部明牌。 */
export const TUTORIAL_PROFILE:DifficultyProfile={tier:0,tiles:14,gapRatio:0,backRatio:0,edgeRatio:0,scatter:0,angle:6};
export interface CompletionMetric {readonly level:number;readonly tier:number;readonly seconds:number;readonly moves:number;}
/** 关卡持续递增，十关一波；长期达到难度平台后仍有缓和关，不无限增加实体。 */
export function chooseDifficulty(level:number,history:readonly CompletionMetric[]=[],maxTiles:number=LEVEL_POLICY.maxTiles):DifficultyProfile{
 if(!Number.isSafeInteger(level)||level<1||![108,216,324].includes(maxTiles))throw Error('Invalid level policy');
 if(level===1)return{...TUTORIAL_PROFILE};
 // 第二关从48张起步；局内冻结模板，后续十关一波逐渐提高，保留缓和关。
 const wave=[0,1,1,1,1,2,2,1,2,1],index=level-2;
 const base=Math.min(4,Math.floor(index/20)+wave[index%10]);
 const recent=history.filter(h=>h.level>1).slice(-3),pace=recent.map(h=>h.seconds/Math.max(1,h.moves));
 // 中文注释：比较每次有效取牌的用时；仅同档有效完成样本，至少三局且两次明显偏离才调一档。
 const comparable=recent.length===3&&recent.every(h=>h.tier===base&&h.seconds>0&&h.seconds<=LEVEL_POLICY.maxRoundSeconds&&h.moves>0);
 const offset=comparable?(pace.filter(p=>p<1.8).length>=2?1:pace.filter(p=>p>5).length>=2?-1:0):0;
 const p=DIFFICULTY_PROFILES[Math.max(0,Math.min(4,base+offset))];
 return{...p,tiles:Math.min(p.tiles,maxTiles),scatter:Math.min(1,p.scatter+Math.min(.12,index*.008))};
}

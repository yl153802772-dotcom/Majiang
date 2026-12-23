import { LEGACY_NORMAL_ROUND_SECONDS, MAX_NORMAL_ROUND_SECONDS } from '../Domain/RoundTiming';

/** 中文注释：无限关卡的可调初值，不把牌数等同于解题难度。roundSeconds仅为无generation旧关兼容值。 */
export const LEVEL_POLICY={maxTiles:190,roundSeconds:LEGACY_NORMAL_ROUND_SECONDS,maxRoundSeconds:MAX_NORMAL_ROUND_SECONDS,version:'endless-v12-38',normalProfileVersion:'normal-190-v1'} as const;
export interface DifficultyProfile {readonly tier:number;readonly tiles:number;readonly gapRatio:number;readonly backRatio:number;readonly edgeRatio:number;readonly scatter:number;readonly angle:number;}
export const DIFFICULTY_PROFILES:readonly DifficultyProfile[]=[
 {tier:0,tiles:48,gapRatio:0,backRatio:0,edgeRatio:0,scatter:.15,angle:24},
 {tier:1,tiles:72,gapRatio:.15,backRatio:.05,edgeRatio:.05,scatter:.35,angle:25},
 {tier:2,tiles:108,gapRatio:.30,backRatio:.10,edgeRatio:.08,scatter:.55,angle:26},
 {tier:3,tiles:132,gapRatio:.40,backRatio:.12,edgeRatio:.08,scatter:.75,angle:28},
 {tier:4,tiles:LEVEL_POLICY.maxTiles,gapRatio:.50,backRatio:.14,edgeRatio:.08,scatter:1,angle:30},
];
/** 12 档精细牌量阶梯（12 的倍数 + 190 封顶），用于波浪锯齿爬坡与动态微调。 */
const TILE_LADDER:readonly number[]=[48,60,72,84,96,108,120,132,144,156,168,LEVEL_POLICY.maxTiles];
/** 第 2–20 关手工打磨的波浪锯齿爬坡曲线（第 5/10/15/20 关为卡点峰，次关回落给爽感）。 */
const RAMP_TILES:readonly number[]=[48,60,72,96,84,108,120,132,156,120,132,144,156,168,132,144,156,168,LEVEL_POLICY.maxTiles];
/** 第 21 关起进入 5 关一波的平台期锯齿循环，牌量封顶 190 张。 */
const PLATFORM_WAVE_TILES:readonly number[]=[132,144,156,168,LEVEL_POLICY.maxTiles];

function tierForTiles(tiles:number):number{
 if(tiles<=60)return 0;
 if(tiles<=96)return 1;
 if(tiles<=120)return 2;
 if(tiles<=144)return 3;
 return 4;
}

function profileForTiles(tiles:number,level:number):DifficultyProfile{
 const ratio=Math.max(0,Math.min(1,(tiles-48)/(LEVEL_POLICY.maxTiles-48)));
 const lateBonus=level>=21?Math.min(.02,Math.floor((level-21)/10)*.005):0;
 const scatterBonus=Math.min(.12,Math.max(0,level-2)*.004);
 return{
  tier:tierForTiles(tiles),
  tiles,
  gapRatio:+(ratio*.50).toFixed(2),
  backRatio:tiles<=48?0:+Math.min(.16,ratio*.14+lateBonus).toFixed(3),
  edgeRatio:tiles<=48?0:+Math.min(.10,ratio*.08+(level>=21?.01:0)).toFixed(3),
  scatter:+Math.min(1,.15+ratio*.80+scatterBonus).toFixed(3),
  angle:Math.round(24+ratio*6),
 };
}

/** 第一关只练一手：两吃、两碰与双块将整组收尾，全部明牌。 */
export const TUTORIAL_PROFILE:DifficultyProfile={tier:0,tiles:16,gapRatio:0,backRatio:0,edgeRatio:0,scatter:0,angle:6};
export interface CompletionMetric {readonly level:number;readonly tier:number;readonly seconds:number;readonly moves:number;}
/** 普通关按波浪锯齿爬坡至第 20 关首次触顶 190 张，第 21 关起五关一波循环；保留三局 DDA 防卡死微调。 */
export function chooseDifficulty(level:number,history:readonly CompletionMetric[]=[],maxTiles:number=LEVEL_POLICY.maxTiles):DifficultyProfile{
 // 旧场景序列化的216/324仍可加载，但不会超过当前普通关档位。
 if(!Number.isSafeInteger(level)||level<1||![108,132,156,190,216,324].includes(maxTiles))throw Error('Invalid level policy');
 if(level===1)return{...TUTORIAL_PROFILE};
 const baseTiles=level<=20?RAMP_TILES[level-2]:PLATFORM_WAVE_TILES[(level-21)%PLATFORM_WAVE_TILES.length];
 const baseTier=tierForTiles(baseTiles);
 const recent=history.filter(h=>h.level>1).slice(-3),pace=recent.map(h=>h.seconds/Math.max(1,h.moves));
 // 中文注释：比较每次有效取牌的用时；仅同档有效完成样本，至少三局且两次明显偏离才调一档。
 const comparable=recent.length===3&&recent.every(h=>h.tier===baseTier&&h.seconds>0&&h.seconds<=LEVEL_POLICY.maxRoundSeconds&&h.moves>0);
 const offset=comparable?(pace.filter(p=>p<1.8).length>=2?1:pace.filter(p=>p>5).length>=2?-1:0):0;
 const baseIdx=TILE_LADDER.indexOf(baseTiles);
 const targetTiles=TILE_LADDER[Math.max(0,Math.min(TILE_LADDER.length-1,(baseIdx>=0?baseIdx:0)+offset))];
 const p=profileForTiles(targetTiles,level);
 return{...p,tiles:Math.min(p.tiles,maxTiles)};
}

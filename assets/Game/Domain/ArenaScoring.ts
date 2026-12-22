import type { MeldKind,Fan } from './GameState';

export const ARENA_BASE_POINTS: Readonly<Record<MeldKind,number>> = { peng:6, chi:7, kong:7 };
export const ARENA_COMBO_WINDOW_MS=8000;
/** 测试包候选补时值，待负责人最终确认；规则集中配置，禁止UI自行决定时长。 */
export const ARENA_TIMEOUT_REVIVE_SECONDS=120;
/** 胡牌八型擂台加分：平胡10，小番（碰碰胡/断幺九）25，中番（全带幺/一条龙）45，大番（清一色/清碰/四杠）80。 */
export const ARENA_HU_POINTS:Readonly<Record<Fan,number>>=Object.freeze({
    pinghu:10,
    pengpenghu:25,
    duanyaojiu:25,
    quandaiyao:45,
    yitiaolong:45,
    qingyise:80,
    qingpeng:80,
    sigang:80,
});
export interface ArenaScore {
    readonly basePoints:number;
    readonly comboPoints:number;
    readonly totalPoints:number;
    readonly comboCount:number;
    readonly comboRemainingMs:number;
    readonly bestCombo:number;
    readonly combinations:number;
}
export type ArenaFinishReason='cleared'|'declined-revive'|'time-expired';
export interface ArenaOutcome { readonly outcome:'won';readonly reason:ArenaFinishReason; }
export function initialArenaScore():ArenaScore {
    return Object.freeze({basePoints:0,comboPoints:0,totalPoints:0,comboCount:0,comboRemainingMs:0,bestCombo:0,combinations:0});
}
export function comboBonus(count:number):number {return count>=20?5:count>=10?3:count>=6?2:count>=3?1:0;}
export function awardArenaMeld(score:ArenaScore,kind:MeldKind):ArenaScore {
    const count=score.comboRemainingMs>0?score.comboCount+1:1;
    const base=score.basePoints+ARENA_BASE_POINTS[kind],bonus=score.comboPoints+comboBonus(count);
    return Object.freeze({basePoints:base,comboPoints:bonus,totalPoints:base+bonus,comboCount:count,
        comboRemainingMs:ARENA_COMBO_WINDOW_MS,bestCombo:Math.max(score.bestCombo,count),combinations:score.combinations+1});
}
/** 擂台模式消除「传统剪纸生肖羊」彩蛋牌组额外加分（计入 basePoints）。 */
export const ARENA_ZODIAC_BONUS_POINTS = 20;

export function awardArenaHu(score:ArenaScore,fan:Fan):ArenaScore {
    const points=ARENA_HU_POINTS[fan];
    if(points===undefined)return score;
    return Object.freeze({...score,basePoints:score.basePoints+points,totalPoints:score.totalPoints+points});
}
export function awardArenaBonus(score:ArenaScore,points:number):ArenaScore {
    if(!Number.isSafeInteger(points)||points<=0)return score;
    return Object.freeze({...score,basePoints:score.basePoints+points,totalPoints:score.totalPoints+points});
}
export function resetArenaCombo(score:ArenaScore):ArenaScore {
    return score.comboCount===0&&score.comboRemainingMs===0?score:Object.freeze({...score,comboCount:0,comboRemainingMs:0});
}
export function advanceArenaCombo(score:ArenaScore,elapsedMs:number):ArenaScore {
    if(!Number.isFinite(elapsedMs)||elapsedMs<0)throw Error('Invalid combo elapsed time');
    if(!elapsedMs||!score.comboRemainingMs)return score;
    const remaining=Math.max(0,score.comboRemainingMs-elapsedMs);
    return remaining===0?resetArenaCombo(score):Object.freeze({...score,comboRemainingMs:remaining});
}

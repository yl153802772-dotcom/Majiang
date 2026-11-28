import type {BoardTool} from './BoardTools';

export const ARENA_REWARD_TOOLS:readonly BoardTool[]=Object.freeze(['magnet','remove','shuffle','flip'] as BoardTool[]);
export type ArenaToolInventory=Readonly<Record<BoardTool,number>>;
export interface ArenaRewardReceipt {readonly tool:BoardTool;readonly count:1;}
/** 只接受结算结果，不接受页面点击作为发奖凭据；联网接入后由可信结果适配器调用。 */
export interface ArenaRewardSettlement {
    readonly settlementId:string;
    readonly role:'defender'|'challenger'|'first-host';
    readonly outcome:'won'|'lost';
    readonly rewardSeed:number;
}
export function emptyArenaToolInventory():ArenaToolInventory {return{magnet:0,remove:0,shuffle:0,flip:0};}
/** 奖励结算的随机种子决定一个道具，页面不执行抽取；实际发放由奖励结算事件提交。 */
export function arenaRewardTool(seed:number):BoardTool {
    if(!Number.isInteger(seed))throw Error('Invalid arena reward seed');
    let mixed=seed>>>0;mixed^=mixed>>>16;mixed=Math.imul(mixed,0x7feb352d);mixed^=mixed>>>15;mixed=Math.imul(mixed,0x846ca68b);mixed^=mixed>>>16;
    return ARENA_REWARD_TOOLS[(mixed>>>0)%ARENA_REWARD_TOOLS.length];
}

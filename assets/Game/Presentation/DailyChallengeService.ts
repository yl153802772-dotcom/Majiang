import type {StorageAdapter} from '../../Framework/Kernel/StorageStore';
import {callWechatCloud} from '../../Framework/Core/Platform/WechatCloudClient';
export interface DailyTicket {id:string;requestId:string;region:string;seed:number;tier?:0|1|2;status:'loading'|'playing';payment:'free'|'ad';}
export interface DailyChestReceipt {chestIndex:0|1|2;day:number;doubled:boolean;claimedAt:number;}
export interface DailyState {version:1;region:string|null;titleLevel:number|null;sequence:number;day:number;used:number;wins:number;todayWins?:number;claimedChests?:number;chestReceipts?:Record<string,DailyChestReceipt>;active:DailyTicket|null;last:{id:string;outcome:string;tier?:0|1|2;points?:number}|null;
    progressVersion:1;regionProgress:Record<string,{wins:number;completedAt:number|null}>;completedRegions:string[];earnedTitles:Array<{region:string;level:number;unlockedAt:number|null}>;}
export interface DailyRegionScore {region:string;name:string;rank:number|null;points:number;leader:{name:string;avatarUrl:string;points:number;tied:boolean}|null;}
export interface DailyBoard {version:1;week:string;weekStart:number;weekEnd:number;serverNow:number;entries:DailyRegionScore[];mine:(DailyRegionScore&{contribution:number})|null;}
export interface DailyReply {ok:boolean;owner:string;state:DailyState;board?:DailyBoard;error?:string;}
export type DailyCall=(data:Record<string,unknown>)=>Promise<DailyReply>;
interface Cache {owner:string;request?:string;pending?:Record<string,unknown>;}
/** 只在表现边界做网络/存储；次数和地区状态以服务端事务为准。 */
export class DailyChallengeService {
    state?:DailyState;private owner='';private cache:Cache={owner:''};private initialized=false;
    private tail:Promise<unknown>=Promise.resolve();
    constructor(private readonly storage:StorageAdapter,private readonly transport:DailyCall){}
    /** 入场回执丢失时只恢复同一请求，不重复要求视频或另开一局。 */
    get pendingTicket():DailyTicket|null{const active=this.state?.active;return active&&active.requestId===this.cache.request?active:null;}
    private validate(r:DailyReply):DailyState{if(!r?.ok||!r.owner||r.state?.version!==1||!Number.isSafeInteger(r.state.used)||r.state.used<0||r.state.used>3)throw Error(r?.error??'每日挑战响应异常');
        if(this.owner&&r.owner!==this.owner)throw Error('微信账号已变化，请重新进入');this.owner=r.owner;return r.state;
    }
    async request(data:Record<string,unknown>):Promise<DailyState>{
        const state=this.validate(await this.transport({...data,owner:this.owner}));this.state=state;return state;
    }
    /** 大厅只读称号，不运行init的旧局结算，也不让迟到响应覆盖入场状态。 */
    async readTitle():Promise<{region:string;titleLevel:number}|null>{
        const state=this.validate(await this.transport({action:'daily-load',owner:this.owner}));
        if(!state.region)return null;
        const level=state.titleLevel;
        if(typeof level!=='number'||!Number.isInteger(level)||level<1||level>10)throw Error('每日称号数据异常');
        return{region:state.region,titleLevel:level};
    }
    async readHome():Promise<{region:string|null;titleLevel:number|null;remaining:number;day:number}>{
        const state=this.validate(await this.transport({action:'daily-load',owner:this.owner}));
        return{region:state.region,titleLevel:state.titleLevel,remaining:3-state.used,day:state.day};
    }
    async leaderboard():Promise<DailyBoard>{
        const reply=await this.transport({action:'daily-board',owner:this.owner});
        if(!reply?.ok||!reply.owner||this.owner&&reply.owner!==this.owner)throw Error(reply?.error??'全国榜读取失败');
        const board=reply.board;
        if(board?.version!==1||!Array.isArray(board.entries)||board.entries.length!==34||!Number.isFinite(board.serverNow)||!Number.isFinite(board.weekEnd))throw Error('全国榜数据异常');
        this.owner=reply.owner;return board;
    }
    async init():Promise<DailyState>{
        await this.request({action:'daily-load'});if(this.initialized)return this.state!;
        const text=await this.storage.read('majing.daily.pending.v1');
        if(text){try{const c=JSON.parse(text) as Cache;if(c?.owner===this.owner)this.cache=c;}catch{console.warn('[Daily] 本地重试缓存损坏，读取云端状态');}}
        this.cache.owner=this.owner;
        if(this.cache.pending)await this.completePending();
        // 重启后不重开旧局骗取次数；已入场保持消耗，未入场取消不扣。
        const active=this.state!.active;
        if(active)await this.request(active.status==='loading'?{action:'daily-cancel',roundId:active.id}:{action:'daily-settle',roundId:active.id,outcome:'quit'});
        this.cache={owner:this.owner};await this.persist();this.initialized=true;return this.state!;
    }
    select(region:string):Promise<DailyState>{return this.request({action:'daily-select',region});}
    async prepare(adCompleted:boolean):Promise<DailyTicket>{
        if(!this.cache.request){this.cache.request='daily-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);await this.persist();}
        const state=await this.request({action:'daily-prepare',requestId:this.cache.request,adCompleted});if(!state.active)throw Error('缺少开局凭据');return state.active;
    }
    async enter(id:string):Promise<void>{await this.request({action:'daily-enter',roundId:id});}
    async cancel(id:string):Promise<void>{await this.request({action:'daily-cancel',roundId:id});this.cache.request=undefined;await this.persist();}
    claimChest(chestIndex:0|1|2,doubled=false):Promise<DailyState>{return this.request({action:'daily-claim-chest',chestIndex,doubled});}
    settle(id:string,outcome:'won'|'lost'|'quit',seconds=0,moves=0,remaining=0):Promise<void>{return this.serial(async()=>{
        if(this.state?.last?.id===id){if(this.state.last.outcome!==outcome)throw Error('结算结果已固定');return;}
        if(this.cache.pending&&this.cache.pending.roundId!==id)throw Error('上一局结果仍待同步');
        this.cache.pending??={action:'daily-settle',roundId:id,outcome,seconds,moves,remaining};await this.persist();await this.completePending();
    });}
    retry():Promise<void>{return this.serial(async()=>{if(this.cache.pending)await this.completePending();});}
    private serial<T>(work:()=>Promise<T>):Promise<T>{const p=this.tail.then(work);this.tail=p.catch(()=>{});return p;}
    private async completePending():Promise<void>{await this.request(this.cache.pending!);this.cache={owner:this.owner};await this.persist();}
    private persist():Promise<void>{return this.storage.write('majing.daily.pending.v1',JSON.stringify(this.cache));}
}
export function createDailyService(storage:StorageAdapter):DailyChallengeService{
    return new DailyChallengeService(storage,data=>callWechatCloud<DailyReply>({
        name:'worldLeaderboard',
        data,
        timeoutMs:10000,
        timeoutMessage:'每日挑战请求超时，请重试',
        unavailableMessage:'每日挑战需在微信中联网使用',
    }));
}

import type { RevivalBalance } from './RevivalFlow';
import {ARENA_REWARD_TOOLS,arenaRewardTool,emptyArenaToolInventory} from '../Domain/ArenaRewards';
import type {ArenaToolInventory,ArenaRewardReceipt,ArenaRewardSettlement} from '../Domain/ArenaRewards';
import type { BoardTool } from '../Domain/BoardTools';
import { ENERGY_POLICY } from '../Domain/EnergyPolicy';

import { initialArenaTitleProgress, freezeArenaTitleProgress, validateArenaTitleProgress, settleArenaTitle } from '../Domain/ArenaTitleProgress';
import type { ArenaTitleProgress } from '../Domain/ArenaTitleProgress';
import {
    COSMETIC_TRIAL_ROUNDS, consumeCosmeticTrialRound, effectiveCosmeticId, equipCosmeticItem,
    freezeCosmeticsState, grantCosmeticTrialItem, initialCosmeticsState, mergeCosmeticsStates,
    normalizeCosmeticsState, resolveEquippedBlessingSkin,
} from '../Domain/CosmeticCatalog';
import type { CosmeticSlot, CosmeticsState, CosmeticUnlockProgress } from '../Domain/CosmeticCatalog';
import type { EquippedBlessingSkin } from '../Domain/SpecialTileSkin';

const INTERVAL = ENERGY_POLICY.recoveryMs;
const LEGACY_INTERVAL = 15 * 60 * 1000;
export const MAX_STARS = 5;
export type StarRewardResult = 'awarded' | 'capped' | 'duplicate';
export type ToolSource = 'expiring' | 'arena' | 'global';
function checkClock(now: number): void { if(!Number.isFinite(now)||now<0)throw new Error('Invalid account clock'); }
function rewardDay(now:number):number {
    checkClock(now);
    const day=Math.floor((now+8*60*60*1000)/(24*60*60*1000));
    if(!Number.isSafeInteger(day))throw Error('Invalid reward day');
    return day;
}
export type ArenaEntryPayment='entry'|'retry-resources'|'retry-ad';
export interface ArenaTicket { readonly id: string; readonly seed: number; readonly status: 'loading' | 'playing';readonly payment?:ArenaEntryPayment; }
export const ARENA_RETRY_COST:RevivalBalance=Object.freeze({stars:1,energy:1});
function entryCost(payment:ArenaEntryPayment):RevivalBalance {
    if(payment==='retry-resources')return ARENA_RETRY_COST;
    if(payment==='retry-ad')return{stars:0,energy:0};
    if(payment==='entry')return{stars:0,energy:1};
    throw Error('Invalid arena entry payment');
}
function refundEntry(state:PlayerAccountState,ticket:ArenaTicket,now:number):PlayerAccountState {
    const cost=entryCost(ticket.payment??'entry');
    const stars=Math.min(MAX_STARS,state.balance.stars+cost.stars);if(!Number.isSafeInteger(stars))throw Error('Invalid refund balance');
    return changedBalance(state,{stars,energy:Math.min(ENERGY_POLICY.max,state.balance.energy+cost.energy)},now);
}
export interface PlayerAccountState {
    readonly version: 2;
    readonly balance: RevivalBalance;
    readonly energyRecoveryAt: number | null;
    readonly energyRecoveryIntervalMs: number;
    readonly arenaIntroPlayed: boolean;
    readonly dailyNormalMeldDay: number | null;
    readonly rewardedNormalLevel: number;
    readonly arenaStarts: number;
    readonly arenaWins: number;
    readonly arenaPoints:number;
    readonly arenaTitle:ArenaTitleProgress;
    readonly arenaChallengeSettlements:Readonly<Record<string,{readonly points:number;readonly outcome:'won'|'lost'}>>;
    readonly toolInventory:ArenaToolInventory;
    readonly globalToolInventory:ArenaToolInventory;
    readonly expiringToolDay:number|null;
    readonly expiringToolInventory:ArenaToolInventory;
    readonly dailyCalendarStamps:number;
    readonly dailyChestFulfilledDay:number|null;
    readonly dailyChestFulfilledMask:number;
    readonly dailyGlobalToolDay:number|null;
    readonly dailyGlobalToolClaims:number;
    readonly pendingToolUse:{readonly tool:BoardTool;readonly source:ToolSource}|null;
    readonly arenaDefenseRewards:Readonly<Record<string,ArenaRewardReceipt>>;
    readonly cosmetics: CosmeticsState;
    readonly activeArena: ArenaTicket | null;
}
export interface PlayerAccountPorts { load(): Promise<unknown>; save(state: PlayerAccountState): Promise<void>; }
function validBalance(b: RevivalBalance): boolean {
    return !!b && Number.isSafeInteger(b.stars) && b.stars >= 0 && Number.isSafeInteger(b.energy) && b.energy >= 0 && b.energy <= ENERGY_POLICY.max;
}
function freeze(state: PlayerAccountState): PlayerAccountState {
    return Object.freeze({ ...state, arenaTitle:freezeArenaTitleProgress(state.arenaTitle), balance: Object.freeze({ ...state.balance }),
        toolInventory:Object.freeze({...state.toolInventory}),globalToolInventory:Object.freeze({...state.globalToolInventory}),expiringToolInventory:Object.freeze({...state.expiringToolInventory}),arenaDefenseRewards:Object.freeze(Object.fromEntries(Object.entries(state.arenaDefenseRewards).map(([id,reward])=>[id,Object.freeze({...reward})]))),
        arenaChallengeSettlements:Object.freeze(Object.fromEntries(Object.entries(state.arenaChallengeSettlements).map(([id,receipt])=>[id,Object.freeze({...receipt})]))),
        cosmetics: freezeCosmeticsState(state.cosmetics),
        activeArena: state.activeArena ? Object.freeze({ ...state.activeArena }) : null,
        pendingToolUse:state.pendingToolUse?Object.freeze({...state.pendingToolUse}):null });
}
function recovered(state: PlayerAccountState, now: number): PlayerAccountState {
    if (state.balance.energy >= ENERGY_POLICY.max || state.energyRecoveryAt === null || now < state.energyRecoveryAt) return state;
    const gain = Math.min(ENERGY_POLICY.max - state.balance.energy, 1 + Math.floor((now - state.energyRecoveryAt) / INTERVAL));
    const energy = state.balance.energy + gain;
    return { ...state, balance: { ...state.balance, energy }, energyRecoveryAt: energy === ENERGY_POLICY.max ? null : state.energyRecoveryAt + gain * INTERVAL };
}
function changedBalance(state: PlayerAccountState, balance: RevivalBalance, now: number): PlayerAccountState {
    return { ...state, balance, energyRecoveryAt: balance.energy === ENERGY_POLICY.max ? null
        : state.energyRecoveryAt ?? now + INTERVAL };
}

/** 本地钱包与擂台入场流水共用一次写入；墙钟只接受调用方显式传值。 */
export class PlayerAccount {
    private state: PlayerAccountState | null = null;
    private writing = false;
    private tail: Promise<void> = Promise.resolve();
    private active = true;
    constructor(private readonly ports: PlayerAccountPorts) {}
    get snapshot(): PlayerAccountState | null { return this.state; }
    get balance(): RevivalBalance | null { return this.state?.balance ?? null; }
    get busy(): boolean { return this.writing; }
    secondsToEnergy(now: number): number | null {
        return this.state?.energyRecoveryAt == null ? null : Math.max(0, Math.ceil((this.state.energyRecoveryAt - now) / 1000));
    }
    async init(now: number,completedNormalLevel=0): Promise<void> {
        checkClock(now);
        if(!Number.isSafeInteger(completedNormalLevel)||completedNormalLevel<0)throw Error('Invalid normal progress');
        const raw = await this.ports.load() as Partial<PlayerAccountState> | null;
        const balance = raw?.balance ?? { stars: 0, energy: ENERGY_POLICY.max };
        if (!validBalance(balance) || raw && raw.version !== 2 && (raw as {version?:number}).version !== 1) throw new Error('Invalid player account');
        if(raw?.energyRecoveryIntervalMs!==undefined&&raw.energyRecoveryIntervalMs!==INTERVAL)throw Error('Invalid energy policy');
        let next: PlayerAccountState = raw?.version === 2 ? {...raw,energyRecoveryIntervalMs:INTERVAL,arenaIntroPlayed:raw.arenaIntroPlayed??((raw.arenaStarts??0)>(raw.activeArena?.status==='loading'?1:0)),dailyNormalMeldDay:raw.dailyNormalMeldDay??null,rewardedNormalLevel:raw.rewardedNormalLevel??completedNormalLevel,arenaPoints:raw.arenaPoints??0,arenaChallengeSettlements:raw.arenaChallengeSettlements??{},toolInventory:raw.toolInventory??emptyArenaToolInventory(),globalToolInventory:raw.globalToolInventory??emptyArenaToolInventory(),expiringToolDay:raw.expiringToolDay??null,expiringToolInventory:raw.expiringToolInventory??emptyArenaToolInventory(),dailyCalendarStamps:raw.dailyCalendarStamps??0,dailyChestFulfilledDay:raw.dailyChestFulfilledDay??null,dailyChestFulfilledMask:raw.dailyChestFulfilledMask??0,dailyGlobalToolDay:raw.dailyGlobalToolDay??null,dailyGlobalToolClaims:raw.dailyGlobalToolClaims??0,pendingToolUse:raw.pendingToolUse??null,arenaDefenseRewards:raw.arenaDefenseRewards??{},cosmetics:normalizeCosmeticsState(raw.cosmetics)} as PlayerAccountState : {
            version: 2, balance, energyRecoveryAt: balance.energy < ENERGY_POLICY.max ? now + INTERVAL : null,energyRecoveryIntervalMs:INTERVAL,
            arenaIntroPlayed:false,dailyNormalMeldDay:null,rewardedNormalLevel:completedNormalLevel,arenaStarts: 0, arenaWins: 0, arenaPoints:0,arenaTitle:initialArenaTitleProgress(),arenaChallengeSettlements:{},toolInventory:emptyArenaToolInventory(),globalToolInventory:emptyArenaToolInventory(),expiringToolDay:null,expiringToolInventory:emptyArenaToolInventory(),dailyCalendarStamps:0,dailyChestFulfilledDay:null,dailyChestFulfilledMask:0,dailyGlobalToolDay:null,dailyGlobalToolClaims:0,pendingToolUse:null,arenaDefenseRewards:{},cosmetics:initialCosmeticsState(), activeArena: null,
        };
        if(next.balance.stars>MAX_STARS)next={...next,balance:{...next.balance,stars:MAX_STARS}};
        if(raw?.version===2&&raw.energyRecoveryIntervalMs===undefined){
            // 旧5点钱包每15分钟恢复：保留已等待时间，并让原满5点开始补第6点。
            const oldAt=next.energyRecoveryAt;
            next={...next,energyRecoveryAt:balance.energy>=ENERGY_POLICY.max?null
                :oldAt===null?now+INTERVAL:Math.max(0,oldAt-(LEGACY_INTERVAL-INTERVAL))};
        }
        if(next.balance.energy<ENERGY_POLICY.max&&next.energyRecoveryAt===null)next={...next,energyRecoveryAt:now+INTERVAL};
        if(next.balance.energy===ENERGY_POLICY.max&&next.energyRecoveryAt!==null)next={...next,energyRecoveryAt:null};
        if (typeof next.arenaIntroPlayed!=='boolean'||next.dailyNormalMeldDay!==null&&(!Number.isSafeInteger(next.dailyNormalMeldDay)||next.dailyNormalMeldDay<0)
            ||![next.rewardedNormalLevel,next.arenaStarts, next.arenaWins,next.arenaPoints,next.dailyCalendarStamps].every(n => Number.isSafeInteger(n) && n >= 0)
            || next.arenaWins > next.arenaStarts || next.energyRecoveryAt !== null && (!Number.isFinite(next.energyRecoveryAt) || next.energyRecoveryAt < 0)) throw new Error('Invalid arena account');
        if(!ARENA_REWARD_TOOLS.every(tool=>Number.isSafeInteger(next.toolInventory[tool])&&next.toolInventory[tool]>=0)
            ||!ARENA_REWARD_TOOLS.every(tool=>Number.isSafeInteger(next.globalToolInventory[tool])&&next.globalToolInventory[tool]>=0)
            ||!ARENA_REWARD_TOOLS.every(tool=>Number.isSafeInteger(next.expiringToolInventory[tool])&&next.expiringToolInventory[tool]>=0)
            ||next.expiringToolDay!==null&&(!Number.isSafeInteger(next.expiringToolDay)||next.expiringToolDay<0)
            ||next.dailyChestFulfilledDay!==null&&(!Number.isSafeInteger(next.dailyChestFulfilledDay)||next.dailyChestFulfilledDay<0)
            ||!Number.isSafeInteger(next.dailyChestFulfilledMask)||next.dailyChestFulfilledMask<0||next.dailyChestFulfilledMask>7
            ||next.dailyGlobalToolDay!==null&&(!Number.isSafeInteger(next.dailyGlobalToolDay)||next.dailyGlobalToolDay<0)
            ||!Number.isSafeInteger(next.dailyGlobalToolClaims)||next.dailyGlobalToolClaims<0||next.dailyGlobalToolClaims>3
            ||next.pendingToolUse!==null&&(!ARENA_REWARD_TOOLS.includes(next.pendingToolUse.tool)||!['expiring','arena','global'].includes(next.pendingToolUse.source))
            ||Object.values(next.arenaDefenseRewards).some(reward=>!reward||!ARENA_REWARD_TOOLS.includes(reward.tool)||reward.count!==1))throw Error('Invalid arena reward inventory');
        const today=rewardDay(now);
        if(next.expiringToolDay!==null&&next.expiringToolDay!==today){
            next={...next,expiringToolDay:null,expiringToolInventory:emptyArenaToolInventory()};
        }
        if(next.pendingToolUse){
            // 中途关闭：本地牌局不会恢复，未确认的道具预扣退回库存（已过期的次日券不再退回）。
            const {tool,source}=next.pendingToolUse;
            if(source==='expiring'){
                if(next.expiringToolDay===today){
                    const count=next.expiringToolInventory[tool]+1;if(!Number.isSafeInteger(count))throw Error('Tool refund overflow');
                    next={...next,expiringToolInventory:{...next.expiringToolInventory,[tool]:count},pendingToolUse:null};
                }else{
                    next={...next,pendingToolUse:null};
                }
            }else{
                const key=source==='arena'?'toolInventory':'globalToolInventory';
                const count=next[key][tool]+1;if(!Number.isSafeInteger(count))throw Error('Tool refund overflow');
                next={...next,[key]:{...next[key],[tool]:count},pendingToolUse:null};
            }
        }
        if(!next.arenaChallengeSettlements||typeof next.arenaChallengeSettlements!=='object'||Object.entries(next.arenaChallengeSettlements).some(([id,receipt])=>
            !/^arena-\d+$/.test(id)||!receipt||!Number.isSafeInteger(receipt.points)||receipt.points<0||!['won','lost'].includes(receipt.outcome)))throw Error('Invalid challenge settlements');
        // 旧胜场包含超时首摆，累计积分也不是单局最高分，不据此补发称号。
        // 仅保留已有挑战回执里可确认的最高分作为比较基线，旧统计/库存不清零。
        if(raw?.arenaTitle===undefined)next={...next,arenaTitle:initialArenaTitleProgress(Object.values(next.arenaChallengeSettlements).reduce((best,r)=>Math.max(best,r.points),0))};
        validateArenaTitleProgress(next.arenaTitle,next.arenaStarts);
        const ticket = next.activeArena;
        if (ticket && (typeof ticket.id !== 'string' || !/^arena-\d+$/.test(ticket.id) || !Number.isInteger(ticket.seed) || !['loading', 'playing'].includes(ticket.status)
            ||ticket.payment!==undefined&&!['entry','retry-resources','retry-ad'].includes(ticket.payment))) throw new Error('Invalid arena ticket');
        // 加载失败/崩溃在开局前退款；已经开始的局断开也不退入场体力。
        if (ticket) {
            if (ticket.status === 'loading') next = refundEntry(next,ticket,now);
            next = { ...next, activeArena: null };
        }
        if(raw?.version===2&&raw.rewardedNormalLevel!==undefined&&completedNormalLevel>next.rewardedNormalLevel){
            // 新版钱包已有领取游标：进度先写成功而奖励写失败时，重启后补齐未到账的新关奖励。
            const gain=Math.min(MAX_STARS-next.balance.stars,completedNormalLevel-next.rewardedNormalLevel);
            next={...next,rewardedNormalLevel:completedNormalLevel,balance:{...next.balance,stars:next.balance.stars+gain}};
        }
        next = recovered(next, now);
        if (!this.active) return;
        await this.ports.save(next);
        if (this.active) this.state = freeze(next);
    }
    private async update(change: (current: PlayerAccountState) => PlayerAccountState | null): Promise<boolean> {
        const task = this.tail.then(async () => {
            if (!this.active || !this.state) return false;
            const next = change(this.state); if (!next) return false;
            this.writing = true;
            try { await this.ports.save(next); if (!this.active) return false; this.state = freeze(next); return true; }
            finally { this.writing = false; }
        });
        this.tail=task.then(()=>{},()=>{});
        return task;
    }
    async setBalance(balance: RevivalBalance, expected: RevivalBalance | undefined, now: number): Promise<void> {
        checkClock(now);
        if (!validBalance(balance)||balance.stars>MAX_STARS) throw new Error('Invalid balance mutation');
        const ok = await this.update(state => {
            if (expected && (expected.stars !== state.balance.stars || expected.energy !== state.balance.energy)) {
                // 退费与自然恢复并发时合并恢复量；同一笔星星已经退回则拒绝重复退款。
                if(balance.stars===expected.stars+1&&balance.energy===expected.energy+1&&state.balance.stars===expected.stars)
                    return changedBalance(state,{stars:Math.min(MAX_STARS,balance.stars),energy:Math.min(ENERGY_POLICY.max,state.balance.energy+1)},now);
                // 扣费后获得一颗星星：余额已到退款目标，只补回尚未退还的体力。
                if(balance.stars===expected.stars+1&&balance.energy===expected.energy+1
                    &&state.balance.stars===balance.stars&&state.balance.energy===expected.energy)
                    return changedBalance(state,{stars:state.balance.stars,energy:Math.min(ENERGY_POLICY.max,state.balance.energy+1)},now);
                return null;
            }
            return changedBalance(state,balance,now);
        });
        if (!ok) throw new Error('Account busy or balance changed');
    }
    recover(now: number): Promise<boolean> {
        checkClock(now);
        return this.update(state => { const next = recovered(state, now); return next === state ? null : next; });
    }
    pauseRecovery(elapsed: number): Promise<boolean> {
        return this.update(state => state.energyRecoveryAt === null || !Number.isFinite(elapsed) || elapsed <= 0 ? null
            : { ...state, energyRecoveryAt: state.energyRecoveryAt + elapsed });
    }
    addAdEnergy(now: number): Promise<boolean> {
        checkClock(now);
        return this.update(state => state.balance.energy >= ENERGY_POLICY.max ? null : changedBalance(state, { ...state.balance, energy: state.balance.energy + 1 }, now));
    }
    grantNormalDailyMeld(now:number):Promise<StarRewardResult>{
        const day=rewardDay(now);
        let result:StarRewardResult='duplicate';
        return this.update(state=>{
            if(state.dailyNormalMeldDay!==null&&day<=state.dailyNormalMeldDay)return null;
            result=state.balance.stars>=MAX_STARS?'capped':'awarded';
            return{...state,dailyNormalMeldDay:day,balance:{...state.balance,stars:Math.min(MAX_STARS,state.balance.stars+1)}};
        }).then(()=>result);
    }
    grantNormalClear(level:number):Promise<StarRewardResult>{
        if(!Number.isSafeInteger(level)||level<1)return Promise.reject(Error('Invalid normal level'));
        let result:StarRewardResult='duplicate';
        return this.update(state=>{
            if(level<=state.rewardedNormalLevel)return null;
            result=state.balance.stars>=MAX_STARS?'capped':'awarded';
            return{...state,rewardedNormalLevel:level,balance:{...state.balance,stars:Math.min(MAX_STARS,state.balance.stars+1)}};
        }).then(()=>result);
    }
    async reserveArena(seed: number, now: number,payment:ArenaEntryPayment='entry'): Promise<ArenaTicket | null> {
        checkClock(now);
        if (!Number.isInteger(seed)) throw new Error('Invalid arena seed');
        const cost=entryCost(payment);
        let ticket: ArenaTicket | null = null;
        const ok = await this.update(current => {
            const state = recovered(current, now);
            // 首局优惠只在真正开局后消耗；回大厅、暂停重开或重启应用都不能再用 entry 绕过星星。
            if (payment==='entry'&&state.arenaIntroPlayed || state.balance.energy < cost.energy||state.balance.stars<cost.stars || state.activeArena || state.arenaStarts >= Number.MAX_SAFE_INTEGER) return null;
            ticket = { id: 'arena-' + (state.arenaStarts + 1), seed, status: 'loading',...(payment==='entry'?{}:{payment}) };
            return { ...changedBalance(state, {stars:state.balance.stars-cost.stars,energy:state.balance.energy-cost.energy}, now), arenaStarts: state.arenaStarts + 1, activeArena: ticket };
        });
        return ok ? ticket : null;
    }
    confirmArena(id: string): Promise<boolean> {
        return this.update(state => state.activeArena?.id === id && state.activeArena.status === 'loading'
            ? { ...state, arenaIntroPlayed:true,activeArena: { ...state.activeArena, status: 'playing' } } : null);
    }
    cancelLoading(id: string, now: number): Promise<boolean> {
        checkClock(now);
        return this.update(state => state.activeArena?.id === id && state.activeArena.status === 'loading'
            ? { ...refundEntry(state,state.activeArena,now), activeArena: null } : null);
    }
    /** 由正式GameSnapshot终局调用，先落盘称号，再允许关闭本地票据/提交云端结果。 */
    recordArenaTitleResult(id:string,points:number,cleared:boolean):Promise<boolean>{
        return this.update(state=>{
            const title=settleArenaTitle(state.arenaTitle,id,points,cleared);
            if(!title)return null;
            if(state.activeArena?.id!==id||state.activeArena.status!=='playing')throw Error('Arena title round not playing');
            return{...state,arenaTitle:title};
        });
    }
    finishArena(id: string, won: boolean,points=0,awardPointsOnLoss=false): Promise<boolean> {
        if(!Number.isSafeInteger(points)||points<0)return Promise.reject(Error('Invalid arena points'));
        return this.update(state => {
            if(state.activeArena?.id!==id||state.activeArena.status!=='playing')return null;
            const earned=won||awardPointsOnLoss?points:0;
            if(!Number.isSafeInteger(state.arenaPoints+earned))throw Error('Arena points overflow');
            return { ...state, activeArena: null, arenaWins: state.arenaWins+(won?1:0),arenaPoints:state.arenaPoints+earned };
        });
    }
    /** 云端凭据可晚于离开结算页到达；按本地局号去重补记，避免重试时重复加分或胜场。 */
    applyVerifiedChallenge(id:string,points:number,outcome:'won'|'lost'):Promise<boolean>{
        if(!/^arena-\d+$/.test(id)||!Number.isSafeInteger(points)||points<0||!['won','lost'].includes(outcome))return Promise.reject(Error('Invalid challenge receipt'));
        return this.update(state=>{
            const prior=state.arenaChallengeSettlements[id];
            if(prior){if(prior.points!==points||prior.outcome!==outcome)throw Error('Challenge receipt changed');return null;}
            const total=state.arenaPoints+points,wins=state.arenaWins+(outcome==='won'?1:0);
            if(!Number.isSafeInteger(total)||!Number.isSafeInteger(wins)||wins>state.arenaStarts)throw Error('Challenge account overflow');
            return{...state,activeArena:state.activeArena?.id===id?null:state.activeArena,arenaPoints:total,arenaWins:wins,
                arenaChallengeSettlements:{...state.arenaChallengeSettlements,[id]:{points,outcome}}};
        });
    }
    /** 每个守擂胜利结算编号只入库一次；首摆/挑战者胜利/守擂失败都不发。 */
    async grantArenaDefenseReward(settlement:ArenaRewardSettlement):Promise<ArenaRewardReceipt|null> {
        if(settlement.role!=='defender'||settlement.outcome!=='won')return null;
        if(!settlement.settlementId.trim()||settlement.settlementId.length>160)throw Error('Invalid defense settlement id');
        const tool=arenaRewardTool(settlement.rewardSeed),id=settlement.settlementId;
        const reward:ArenaRewardReceipt={tool,count:1};
        const applied=await this.update(state=>{
            if(Object.prototype.hasOwnProperty.call(state.arenaDefenseRewards,id))return null;
            const count=state.toolInventory[tool]+1;if(!Number.isSafeInteger(count))throw Error('Tool inventory overflow');
            return{...state,toolInventory:{...state.toolInventory,[tool]:count},arenaDefenseRewards:{...state.arenaDefenseRewards,[id]:reward}};
        });
        return applied?Object.freeze(reward):null;
    }
    /** 查询当前北京时间自然日内仍有效的次日过期体验券数量；跨日自动视作 0。 */
    expiringToolStock(tool:BoardTool,now:number):number{
        const state=this.state;if(!state)return 0;
        return state.expiringToolDay===rewardDay(now)?state.expiringToolInventory[tool]:0;
    }
    /** 发放次日0点（北京时间）自动失效的体验券，不进入永久道具库。 */
    async grantExpiringToolTicket(tool:BoardTool,now:number,count=1):Promise<boolean>{
        if(!ARENA_REWARD_TOOLS.includes(tool)||!Number.isSafeInteger(count)||count<1||count>5)throw Error('Invalid expiring tool ticket');
        const day=rewardDay(now);
        return this.update(state=>{
            const base=state.expiringToolDay===day?state.expiringToolInventory:emptyArenaToolInventory();
            const nextCount=base[tool]+count;if(!Number.isSafeInteger(nextCount))throw Error('Expiring tool overflow');
            return{...state,expiringToolDay:day,expiringToolInventory:{...base,[tool]:nextCount}};
        });
    }
    /** 记录每日挑战3阶宝箱获得的日历印章（支持双倍领取），用于视觉收集进度。 */
    async grantDailyCalendarStamp(count:1|2=1):Promise<number>{
        if(count!==1&&count!==2)throw Error('Invalid calendar stamp count');
        let total=0;
        const applied=await this.update(state=>{
            total=state.dailyCalendarStamps+count;
            if(!Number.isSafeInteger(total))throw Error('Calendar stamp overflow');
            return{...state,dailyCalendarStamps:total};
        });
        return applied?total:(this.state?.dailyCalendarStamps??0);
    }
    /** 查询指定自然日已在本机原子落盘的每日宝箱位图（0..7），用于断网/保存失败后的幂等补发。 */
    dailyChestFulfilledMaskForDay(day:number):number{
        const state=this.state;
        return state&&state.dailyChestFulfilledDay===day?state.dailyChestFulfilledMask:0;
    }
    /** 按云端宝箱凭据单次原子落盘本地奖励与已兑现位图；同一日同一档位重复调用严格幂等不重复发奖。 */
    async applyDailyChestReward(day:number,chestIndex:0|1|2,doubled:boolean,now:number):Promise<{status:'awarded'|'capped'|'duplicate';stamps:number}>{
        if(!Number.isSafeInteger(day)||day<0||(chestIndex!==0&&chestIndex!==1&&chestIndex!==2))throw Error('Invalid daily chest receipt');
        const today=rewardDay(now),bit=1<<chestIndex;
        let status:'awarded'|'capped'|'duplicate'='duplicate';
        await this.update(state=>{
            const currentMask=state.dailyChestFulfilledDay===day?state.dailyChestFulfilledMask:0;
            if((currentMask&bit)!==0){status='duplicate';return null;}
            const nextMask=currentMask|bit;
            if(chestIndex===0){
                if(state.balance.energy>=ENERGY_POLICY.max){
                    status='capped';
                    return{...state,dailyChestFulfilledDay:day,dailyChestFulfilledMask:nextMask};
                }
                status='awarded';
                return{...changedBalance(state,{...state.balance,energy:state.balance.energy+1},now),dailyChestFulfilledDay:day,dailyChestFulfilledMask:nextMask};
            }
            if(chestIndex===1){
                status='awarded';
                if(today!==day)return{...state,dailyChestFulfilledDay:day,dailyChestFulfilledMask:nextMask};
                const base=state.expiringToolDay===day?state.expiringToolInventory:emptyArenaToolInventory();
                const nextCount=base.flip+1;if(!Number.isSafeInteger(nextCount))throw Error('Expiring tool overflow');
                return{...state,expiringToolDay:day,expiringToolInventory:{...base,flip:nextCount},dailyChestFulfilledDay:day,dailyChestFulfilledMask:nextMask};
            }
            const gain=doubled?2:1,total=state.dailyCalendarStamps+gain;
            if(!Number.isSafeInteger(total))throw Error('Calendar stamp overflow');
            status='awarded';
            return{...state,dailyCalendarStamps:total,dailyChestFulfilledDay:day,dailyChestFulfilledMask:nextMask};
        });
        return{status,stamps:this.state?.dailyCalendarStamps??0};
    }
    /** 消耗顺序：当日有效次日过期券 > 擂台库存（仅擂台局） > 通用库存。 */
    async consumeTool(tool:BoardTool,arena:boolean,now:number):Promise<ToolSource|null>{
        if(!ARENA_REWARD_TOOLS.includes(tool))throw Error('Invalid tool');
        const day=rewardDay(now);
        let source:ToolSource|null=null;
        const applied=await this.update(state=>{
            if(state.pendingToolUse)return null;
            const expiringValid=state.expiringToolDay===day;
            const expiringInv=expiringValid?state.expiringToolInventory:emptyArenaToolInventory();
            source=expiringInv[tool]>0?'expiring':arena&&state.toolInventory[tool]>0?'arena':state.globalToolInventory[tool]>0?'global':null;
            if(!source)return null;
            if(source==='expiring'){
                return{...state,expiringToolDay:day,expiringToolInventory:{...expiringInv,[tool]:expiringInv[tool]-1},pendingToolUse:{tool,source}};
            }
            const key=source==='arena'?'toolInventory':'globalToolInventory';
            return{...state,...(expiringValid?{}:{expiringToolDay:null,expiringToolInventory:emptyArenaToolInventory()}),[key]:{...state[key],[tool]:state[key][tool]-1},pendingToolUse:{tool,source}};
        });
        return applied?source:null;
    }
    /** 游戏会话拒绝使用时退回刚扣除的道具。 */
    async restoreTool(tool:BoardTool,source:ToolSource,now:number):Promise<void>{
        if(!ARENA_REWARD_TOOLS.includes(tool)||!['expiring','arena','global'].includes(source))throw Error('Invalid tool refund');
        const day=rewardDay(now);
        const ok=await this.update(state=>{
            if(state.pendingToolUse?.tool!==tool||state.pendingToolUse.source!==source)return null;
            if(source==='expiring'){
                if(state.expiringToolDay!==day)return{...state,expiringToolDay:null,expiringToolInventory:emptyArenaToolInventory(),pendingToolUse:null};
                const count=state.expiringToolInventory[tool]+1;if(!Number.isSafeInteger(count))throw Error('Tool refund overflow');
                return{...state,expiringToolInventory:{...state.expiringToolInventory,[tool]:count},pendingToolUse:null};
            }
            const key=source==='arena'?'toolInventory':'globalToolInventory';
            const count=state[key][tool]+1;if(!Number.isSafeInteger(count))throw Error('Tool refund overflow');
            return{...state,[key]:{...state[key],[tool]:count},pendingToolUse:null};
        });
        if(!ok)throw Error('Tool refund failed');
    }
    async confirmToolUse(tool:BoardTool,source:ToolSource):Promise<boolean>{
        return this.update(state=>state.pendingToolUse?.tool===tool&&state.pendingToolUse.source===source?{...state,pendingToolUse:null}:null);
    }
    /** 每个北京时间自然日最多领取三件通用道具；领取与计数同一笔本地写入。 */
    async claimDailyGlobalTool(tool:BoardTool,now:number):Promise<number|null>{
        if(!ARENA_REWARD_TOOLS.includes(tool))throw Error('Invalid tool');
        const day=rewardDay(now);let claims:number|null=null;
        const applied=await this.update(state=>{
            const used=state.dailyGlobalToolDay===day?state.dailyGlobalToolClaims:0;
            if(state.dailyGlobalToolDay!==null&&day<state.dailyGlobalToolDay||used>=3)return null;
            const count=state.globalToolInventory[tool]+1;if(!Number.isSafeInteger(count))throw Error('Tool inventory overflow');
            claims=used+1;
            return{...state,globalToolInventory:{...state.globalToolInventory,[tool]:count},dailyGlobalToolDay:day,dailyGlobalToolClaims:claims};
        });
        return applied?claims:null;
    }
    get cosmetics(): CosmeticsState { return this.state?.cosmetics ?? initialCosmeticsState(); }
    cosmeticProgress(completedNormalLevel = 0): CosmeticUnlockProgress {
        const state = this.state;
        return {
            completedNormalLevel: Math.max(completedNormalLevel, state?.rewardedNormalLevel ?? 0),
            dailyCalendarStamps: state?.dailyCalendarStamps ?? 0,
            arenaWins: state?.arenaWins ?? 0,
            arenaTitleProgress: state?.arenaTitle.progress ?? 0,
        };
    }
    effectiveCosmetic(slot: CosmeticSlot, completedNormalLevel = 0): string {
        return effectiveCosmeticId(this.cosmetics, slot, this.cosmeticProgress(completedNormalLevel));
    }
    equippedBlessingSkin(completedNormalLevel = 0): EquippedBlessingSkin {
        return resolveEquippedBlessingSkin(this.cosmetics, this.cosmeticProgress(completedNormalLevel));
    }
    async equipCosmetic(slot: CosmeticSlot, itemId: string, completedNormalLevel = 0): Promise<boolean> {
        const progress = this.cosmeticProgress(completedNormalLevel);
        return this.update(state => {
            const next = equipCosmeticItem(state.cosmetics, slot, itemId, progress);
            return next ? { ...state, cosmetics: next } : null;
        });
    }
    async grantCosmeticTrial(slot: CosmeticSlot, itemId: string, rounds = COSMETIC_TRIAL_ROUNDS): Promise<boolean> {
        return this.update(state => {
            const next = grantCosmeticTrialItem(state.cosmetics, slot, itemId, rounds);
            return next ? { ...state, cosmetics: next } : null;
        });
    }
    async consumeCosmeticTrials(): Promise<readonly CosmeticSlot[]> {
        let expired: readonly CosmeticSlot[] = [];
        await this.update(state => {
            const result = consumeCosmeticTrialRound(state.cosmetics);
            expired = result.expiredSlots;
            return result.next === state.cosmetics ? null : { ...state, cosmetics: result.next };
        });
        return expired;
    }
    async mergeCloudCosmetics(remoteRaw: unknown): Promise<boolean> {
        return this.update(state => {
            const merged = mergeCosmeticsStates(state.cosmetics, remoteRaw);
            if (JSON.stringify(merged) === JSON.stringify(state.cosmetics)) return null;
            return { ...state, cosmetics: merged };
        });
    }
    dispose(): void { this.active = false; }
}

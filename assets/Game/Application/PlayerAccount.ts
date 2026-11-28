import type { RevivalBalance } from './RevivalFlow';
import {ARENA_REWARD_TOOLS,arenaRewardTool,emptyArenaToolInventory} from '../Domain/ArenaRewards';
import type {ArenaToolInventory,ArenaRewardReceipt,ArenaRewardSettlement} from '../Domain/ArenaRewards';

const INTERVAL = 15 * 60 * 1000;
function checkClock(now: number): void { if(!Number.isFinite(now)||now<0)throw new Error('Invalid account clock'); }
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
    const stars=state.balance.stars+cost.stars;if(!Number.isSafeInteger(stars))throw Error('Invalid refund balance');
    return changedBalance(state,{stars,energy:Math.min(5,state.balance.energy+cost.energy)},now);
}
export interface PlayerAccountState {
    readonly version: 2;
    readonly balance: RevivalBalance;
    readonly energyRecoveryAt: number | null;
    readonly arenaStarts: number;
    readonly arenaWins: number;
    readonly arenaPoints:number;
    readonly toolInventory:ArenaToolInventory;
    readonly arenaDefenseRewards:Readonly<Record<string,ArenaRewardReceipt>>;
    readonly activeArena: ArenaTicket | null;
}
export interface PlayerAccountPorts { load(): Promise<unknown>; save(state: PlayerAccountState): Promise<void>; }
function validBalance(b: RevivalBalance): boolean {
    return !!b && Number.isSafeInteger(b.stars) && b.stars >= 0 && Number.isSafeInteger(b.energy) && b.energy >= 0 && b.energy <= 5;
}
function freeze(state: PlayerAccountState): PlayerAccountState {
    return Object.freeze({ ...state, balance: Object.freeze({ ...state.balance }),
        toolInventory:Object.freeze({...state.toolInventory}),arenaDefenseRewards:Object.freeze(Object.fromEntries(Object.entries(state.arenaDefenseRewards).map(([id,reward])=>[id,Object.freeze({...reward})]))),
        activeArena: state.activeArena ? Object.freeze({ ...state.activeArena }) : null });
}
function recovered(state: PlayerAccountState, now: number): PlayerAccountState {
    if (state.balance.energy >= 5 || state.energyRecoveryAt === null || now < state.energyRecoveryAt) return state;
    const gain = Math.min(5 - state.balance.energy, 1 + Math.floor((now - state.energyRecoveryAt) / INTERVAL));
    const energy = state.balance.energy + gain;
    return { ...state, balance: { ...state.balance, energy }, energyRecoveryAt: energy === 5 ? null : state.energyRecoveryAt + gain * INTERVAL };
}
function changedBalance(state: PlayerAccountState, balance: RevivalBalance, now: number): PlayerAccountState {
    return { ...state, balance, energyRecoveryAt: balance.energy === 5 ? null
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
    async init(now: number): Promise<void> {
        checkClock(now);
        const raw = await this.ports.load() as Partial<PlayerAccountState> | null;
        const balance = raw?.balance ?? { stars: 0, energy: 5 };
        if (!validBalance(balance) || raw && raw.version !== 2 && (raw as {version?:number}).version !== 1) throw new Error('Invalid player account');
        let next: PlayerAccountState = raw?.version === 2 ? {...raw,arenaPoints:raw.arenaPoints??0,toolInventory:raw.toolInventory??emptyArenaToolInventory(),arenaDefenseRewards:raw.arenaDefenseRewards??{}} as PlayerAccountState : {
            version: 2, balance, energyRecoveryAt: balance.energy < 5 ? now + INTERVAL : null,
            arenaStarts: 0, arenaWins: 0, arenaPoints:0,toolInventory:emptyArenaToolInventory(),arenaDefenseRewards:{}, activeArena: null,
        };
        if (![next.arenaStarts, next.arenaWins,next.arenaPoints].every(n => Number.isSafeInteger(n) && n >= 0)
            || next.arenaWins > next.arenaStarts || next.energyRecoveryAt !== null && (!Number.isFinite(next.energyRecoveryAt) || next.energyRecoveryAt < 0)) throw new Error('Invalid arena account');
        if(!ARENA_REWARD_TOOLS.every(tool=>Number.isSafeInteger(next.toolInventory[tool])&&next.toolInventory[tool]>=0)
            ||Object.values(next.arenaDefenseRewards).some(reward=>!reward||!ARENA_REWARD_TOOLS.includes(reward.tool)||reward.count!==1))throw Error('Invalid arena reward inventory');
        const ticket = next.activeArena;
        if (ticket && (typeof ticket.id !== 'string' || !/^arena-\d+$/.test(ticket.id) || !Number.isInteger(ticket.seed) || !['loading', 'playing'].includes(ticket.status)
            ||ticket.payment!==undefined&&!['entry','retry-resources','retry-ad'].includes(ticket.payment))) throw new Error('Invalid arena ticket');
        // 加载失败/崩溃在开局前退款；已经开始的局断开也不退入场体力。
        if (ticket) {
            if (ticket.status === 'loading') next = refundEntry(next,ticket,now);
            next = { ...next, activeArena: null };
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
        if (!validBalance(balance)) throw new Error('Invalid balance mutation');
        const ok = await this.update(state => {
            if (expected && (expected.stars !== state.balance.stars || expected.energy !== state.balance.energy)) {
                // 退费与自然恢复并发时合并恢复量；同一笔星星已经退回则拒绝重复退款。
                if(balance.stars===expected.stars+1&&balance.energy===expected.energy+1&&state.balance.stars===expected.stars)
                    return changedBalance(state,{stars:balance.stars,energy:Math.min(5,state.balance.energy+1)},now);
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
        return this.update(state => state.balance.energy >= 5 ? null : changedBalance(state, { ...state.balance, energy: state.balance.energy + 1 }, now));
    }
    async reserveArena(seed: number, now: number,payment:ArenaEntryPayment='entry'): Promise<ArenaTicket | null> {
        checkClock(now);
        if (!Number.isInteger(seed)) throw new Error('Invalid arena seed');
        const cost=entryCost(payment);
        let ticket: ArenaTicket | null = null;
        const ok = await this.update(current => {
            const state = recovered(current, now);
            if (state.balance.energy < cost.energy||state.balance.stars<cost.stars || state.activeArena || state.arenaStarts >= Number.MAX_SAFE_INTEGER) return null;
            ticket = { id: 'arena-' + (state.arenaStarts + 1), seed, status: 'loading',...(payment==='entry'?{}:{payment}) };
            return { ...changedBalance(state, {stars:state.balance.stars-cost.stars,energy:state.balance.energy-cost.energy}, now), arenaStarts: state.arenaStarts + 1, activeArena: ticket };
        });
        return ok ? ticket : null;
    }
    confirmArena(id: string): Promise<boolean> {
        return this.update(state => state.activeArena?.id === id && state.activeArena.status === 'loading'
            ? { ...state, activeArena: { ...state.activeArena, status: 'playing' } } : null);
    }
    cancelLoading(id: string, now: number): Promise<boolean> {
        checkClock(now);
        return this.update(state => state.activeArena?.id === id && state.activeArena.status === 'loading'
            ? { ...refundEntry(state,state.activeArena,now), activeArena: null } : null);
    }
    finishArena(id: string, won: boolean,points=0): Promise<boolean> {
        if(!Number.isSafeInteger(points)||points<0)return Promise.reject(Error('Invalid arena points'));
        return this.update(state => {
            if(state.activeArena?.id!==id||state.activeArena.status!=='playing')return null;
            if(won&&!Number.isSafeInteger(state.arenaPoints+points))throw Error('Arena points overflow');
            return { ...state, activeArena: null, arenaWins: state.arenaWins+(won?1:0),arenaPoints:state.arenaPoints+(won?points:0) };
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
    dispose(): void { this.active = false; }
}

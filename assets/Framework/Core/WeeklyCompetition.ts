/** 通用周榜业务结算。时间只来自服务端端口；不依赖游戏、设备时区或引擎。 */
export interface CompetitionWeek { readonly id:string;readonly startsAt:number;readonly endsAt:number; }
const DAY=86400000,OFFSET=8*3600000;
export function competitionWeek(serverTime:number):CompetitionWeek {
    if(!Number.isSafeInteger(serverTime)||serverTime<0||serverTime>8640000000000000-OFFSET-7*DAY)throw Error('Invalid server time');
    const local=new Date(serverTime+OFFSET),day=local.getUTCDay();
    const midnight=Math.floor((serverTime+OFFSET)/DAY)*DAY;
    const startsAt=midnight-((day+6)%7)*DAY-OFFSET;
    return Object.freeze({id:new Date(startsAt+OFFSET).toISOString().slice(0,10),startsAt,endsAt:startsAt+7*DAY});
}
export interface VerifiedCompetitionAttempt {
    readonly id:string;readonly playerId:string;readonly status:'playing'|'verified'|'settled';
    /** 由可信玩法验证器计算的本次可入账积分，不能直接取请求参数。 */
    readonly awardedPoints:number;
    readonly challenge?:{readonly targetAttemptId:string;readonly targetPlayerId:string;readonly targetScore:number};
}
export interface WeeklyReceipt {
    readonly attemptId:string;readonly playerId:string;readonly periodId:string;
    readonly settledAt:number;readonly points:number;
    readonly challenge?:{readonly targetAttemptId:string;readonly targetPlayerId:string;readonly targetScore:number;readonly outcome:'won'|'lost'};
}
export interface WeeklyTransaction {
    receipt(attemptId:string):Promise<WeeklyReceipt|null>;
    attempt(attemptId:string):Promise<VerifiedCompetitionAttempt|null>;
    lifetime(playerId:string):Promise<number>;
    weekPoints(playerId:string,periodId:string):Promise<number>;
    /** 实现必须把以下写入作为同一原子事务提交，失败不得保留其中一项。 */
    commit(receipt:WeeklyReceipt,lifetime:number,weekPoints:number):Promise<void>;
}
export interface WeeklySettlementPorts {
    transaction<T>(work:(transaction:WeeklyTransaction)=>Promise<T>):Promise<T>;
    serverNow():number;
}
const points=(n:number):number=>{if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid points');return n;};
function identifier(id:string):void {if(typeof id!=='string'||!id.trim()||id.length>160)throw Error('Invalid identity');}
export class WeeklyCompetition {
    constructor(private readonly ports:WeeklySettlementPorts){}
    settle(playerId:string,attemptId:string):Promise<WeeklyReceipt> {
        identifier(playerId);identifier(attemptId);
        return this.ports.transaction(async tx=>{
            const previous=await tx.receipt(attemptId);
            if(previous){
                if(previous.playerId!==playerId||previous.attemptId!==attemptId)throw Error('Wrong player');
                // 只返回凭据字段，数据库可能附带_id等内部元数据；首返和重试保持一致。
                return Object.freeze({attemptId:previous.attemptId,playerId:previous.playerId,periodId:previous.periodId,
                    settledAt:previous.settledAt,points:previous.points,...(previous.challenge?{challenge:previous.challenge}:{})});
            }
            const attempt=await tx.attempt(attemptId);
            if(!attempt||attempt.id!==attemptId||attempt.playerId!==playerId)throw Error('Attempt not found');
            if(attempt.status!=='verified')throw Error('Attempt not verified');
            const amount=points(attempt.awardedPoints),lifetime=points(await tx.lifetime(playerId));
            // 这是成功事务持久化的业务结算时间，不取开局、客户端结束或响应到达时间。
            // 事务冲突重试会重新取时；已成功的重试先返回原凭据，不改周。
            const settledAt=this.ports.serverNow(),period=competitionWeek(settledAt);
            const weekly=points(await tx.weekPoints(playerId,period.id));
            const target=attempt.challenge;
            if(target && (!target.targetAttemptId||!target.targetPlayerId||!Number.isSafeInteger(target.targetScore)||target.targetScore<0))throw Error('Invalid challenge target');
            const challenge=target?{...target,outcome:amount>target.targetScore?'won' as const:'lost' as const}:undefined;
            const receipt:WeeklyReceipt=Object.freeze({attemptId,playerId,periodId:period.id,settledAt,points:amount,...(challenge?{challenge}:{})});
            await tx.commit(receipt,points(lifetime+amount),points(weekly+amount));
            return receipt;
        });
    }
}

import type { WeeklyReceipt,CompetitionWeek } from './WeeklyCompetition';
export interface CloudArenaAttempt {readonly id:string;readonly seed:number;readonly rulesVersion:string;readonly createdAt:number;readonly challenge?:{readonly targetAttemptId:string;readonly targetPlayerId:string;readonly targetScore:number};}
export interface CloudArenaTarget {readonly attemptId:string;readonly score:number;readonly publishedAt:number;}
export interface CloudArenaRow {readonly rank:number;readonly name:string;readonly score:number;readonly avatarUrl?:string;readonly self?:boolean;readonly target?:CloudArenaTarget|null;}
export interface CloudArenaBoard {readonly period:CompetitionWeek;readonly serverTime:number;readonly entries:readonly CloudArenaRow[];readonly self:CloudArenaRow|null;readonly lifetimePoints:number;}
export interface CloudArenaPublication {readonly attemptId:string;readonly periodId:string;readonly score:number;readonly publishedAt:number;readonly status:'published';}
/** 局内规则已在本地结算；云端只保存这份展示成绩。 */
export interface ArenaScorePayload {readonly basePoints:number;readonly comboPoints:number;readonly totalPoints:number;readonly moveCount:number;readonly elapsedMs:number;}
export interface ArenaCloudPorts {read():Promise<string|null>;write(value:string):Promise<void>;call(data:unknown):Promise<unknown>;nonce():string;}
interface Pending {roundId:string;nonce:string;targetAttemptId?:string;attempt?:CloudArenaAttempt;score?:ArenaScorePayload;trace?:readonly unknown[];receipt?:WeeklyReceipt;publication?:CloudArenaPublication;}
/** 持久化先于发送；新局只存紧凑分数，旧局操作记录可继续补传。 */
export class ArenaCloudQueue {
    private records:Pending[]=[];private ready=false;private tail:Promise<unknown>=Promise.resolve();
    constructor(private readonly ports:ArenaCloudPorts){}
    private serial<T>(run:()=>Promise<T>):Promise<T>{const task=this.tail.then(run);this.tail=task.catch(()=>{});return task;}
    private async init():Promise<void>{if(this.ready)return;const text=await this.ports.read();if(text){const data=JSON.parse(text);if(!Array.isArray(data))throw Error('Invalid pending arena data');this.records=data;}this.ready=true;}
    private async save(records:Pending[]):Promise<void>{await this.ports.write(JSON.stringify(records));this.records=records;}
    begin(roundId:string,targetAttemptId?:string):Promise<CloudArenaAttempt>{return this.serial(async()=>{await this.init();let record=this.records.find(r=>r.roundId===roundId);if(!record){record={roundId,nonce:this.ports.nonce(),...(targetAttemptId?{targetAttemptId}:{})};await this.save([...this.records,record]);}
        if(record.targetAttemptId!==targetAttemptId)throw Error('Challenge target changed');
        if(record.attempt)return record.attempt;
        const response=await this.ports.call({action:'start',nonce:record.nonce,...(targetAttemptId?{targetAttemptId}:{})}) as {attempt:CloudArenaAttempt};const a=response.attempt;
        if(!a||typeof a.id!=='string'||!Number.isInteger(a.seed)||typeof a.rulesVersion!=='string')throw Error('Invalid cloud attempt');
        if(a.challenge?.targetAttemptId!==targetAttemptId)throw Error('Invalid challenge target');
        await this.save(this.records.map(r=>r===record?{...r,attempt:a}:r));return a;
    });}
    capture(roundId:string,score:ArenaScorePayload|readonly unknown[]):Promise<void>{return this.serial(async()=>{await this.init();const r=this.records.find(r=>r.roundId===roundId);if(!r?.attempt)return;if(r.score||r.trace||r.receipt)return;
        // 旧版文件可能还有待同步操作记录；新局只保存紧凑成绩。两者都先落盘后发送。
        let value:Pick<Pending,'score'|'trace'>;
        if(Array.isArray(score))value={trace:score.map(c=>{const item=JSON.parse(JSON.stringify(c)) as Record<string,unknown>;delete item.sessionId;return item;})};
        else {const s=score as ArenaScorePayload;
            if(![s.basePoints,s.comboPoints,s.totalPoints,s.moveCount,s.elapsedMs].every(n=>Number.isSafeInteger(n)&&n>=0)||s.basePoints+s.comboPoints!==s.totalPoints)throw Error('Invalid arena score');
            value={score:{basePoints:s.basePoints,comboPoints:s.comboPoints,totalPoints:s.totalPoints,moveCount:s.moveCount,elapsedMs:s.elapsedMs}};
        }
        const next=this.records.map(p=>p===r?{...r,...value}:p);try{await this.save(next);}catch(error){this.records=next;throw error;}
    });}
    flush():Promise<readonly WeeklyReceipt[]>{return this.serial(async()=>{await this.init();await this.ports.write(JSON.stringify(this.records));const receipts:WeeklyReceipt[]=[];
        for(const r of Array.from(this.records)){if((!r.score&&!r.trace)||!r.attempt||r.receipt)continue;
            let result:{receipt:WeeklyReceipt};
            if(r.score)result=await this.ports.call({action:'submit',attemptId:r.attempt.id,score:r.score}) as {receipt:WeeklyReceipt};
            else { // 仅恢复升级前已经落盘的旧记录；新局不再产生操作分块。
                const chunks:string[]=[];let batch:string[]=[],size=2;
                for(const command of r.trace!){const json=JSON.stringify(command);if(json.length>100000)throw Error('Arena command too large');if(size+json.length+1>100000){chunks.push('['+batch.join(',')+']');batch=[];size=2;}batch.push(json);size+=json.length+1;}
                if(batch.length)chunks.push('['+batch.join(',')+']');if(!chunks.length||chunks.length>128)throw Error('Arena trace too large');
                for(let index=0;index<chunks.length;index++)await this.ports.call({action:'chunk',attemptId:r.attempt.id,index,payload:chunks[index]});
                result=await this.ports.call({action:'submit',attemptId:r.attempt.id,chunks:chunks.length}) as {receipt:WeeklyReceipt};
            }
            if(result.receipt?.attemptId!==r.attempt.id||typeof result.receipt.periodId!=='string')throw Error('Invalid settlement receipt');
            // 保留小型结算凭据供“立即发起”使用；审计大数据确认入账后立即丢弃。
            await this.save(this.records.map(p=>p!==r?p:{roundId:r.roundId,nonce:r.nonce,targetAttemptId:r.targetAttemptId,attempt:r.attempt,receipt:result.receipt}));receipts.push(result.receipt);
        }return receipts;
    });}
    publish(roundId:string):Promise<CloudArenaPublication>{return this.serial(async()=>{await this.init();const record=this.records.find(r=>r.roundId===roundId);
        if(!record?.attempt||!record.receipt)throw Error('本局云端成绩尚未结算，请稍后重试');
        if(record.publication?.status==='published')return record.publication;
        const response=await this.ports.call({action:'publish',attemptId:record.attempt.id}) as {publication:CloudArenaPublication};
        const publication=response.publication;
        if(!publication||publication.attemptId!==record.attempt.id||publication.periodId!==record.receipt.periodId||
            !Number.isSafeInteger(publication.score)||publication.score!==record.receipt.points||
            !Number.isSafeInteger(publication.publishedAt)||publication.status!=='published')throw Error('擂台发布回执无效');
        await this.save(this.records.map(r=>r!==record?r:{...r,publication}));
        return publication;
    });}
    receipt(roundId:string):Promise<WeeklyReceipt|null>{return this.serial(async()=>{await this.init();return this.records.find(r=>r.roundId===roundId)?.receipt??null;});}
    challengeReceipts():Promise<readonly {readonly roundId:string;readonly receipt:WeeklyReceipt}[]>{return this.serial(async()=>{await this.init();return this.records.filter(r=>r.receipt?.challenge).map(r=>({roundId:r.roundId,receipt:r.receipt!}));});}
    acknowledgeChallenge(roundId:string):Promise<void>{return this.serial(async()=>{await this.init();const record=this.records.find(r=>r.roundId===roundId);if(record?.receipt?.challenge)await this.save(this.records.filter(r=>r!==record));});}
    async board():Promise<CloudArenaBoard>{const r=await this.ports.call({action:'list'}) as CloudArenaBoard;if(!Array.isArray(r.entries)||!r.period||!Number.isFinite(r.serverTime)||r.entries.some(row=>row.target&&(!row.target.attemptId||!Number.isSafeInteger(row.target.score)||!Number.isSafeInteger(row.target.publishedAt))))throw Error('Invalid arena board');return r;}
    hasPending():Promise<boolean>{return this.serial(async()=>{await this.init();return this.records.some(r=>((!!r.score||!!r.trace)&&!r.receipt)||!!r.receipt?.challenge);});}
}

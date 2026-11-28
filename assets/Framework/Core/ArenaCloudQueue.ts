import type { WeeklyReceipt,CompetitionWeek } from './WeeklyCompetition';
export interface CloudArenaAttempt {readonly id:string;readonly seed:number;readonly rulesVersion:string;readonly createdAt:number;}
export interface CloudArenaRow {readonly rank:number;readonly name:string;readonly score:number;readonly avatarUrl?:string;readonly self?:boolean;}
export interface CloudArenaBoard {readonly period:CompetitionWeek;readonly serverTime:number;readonly entries:readonly CloudArenaRow[];readonly self:CloudArenaRow|null;readonly lifetimePoints:number;}
export interface ArenaCloudPorts {read():Promise<string|null>;write(value:string):Promise<void>;call(data:unknown):Promise<unknown>;nonce():string;}
interface Pending {roundId:string;nonce:string;attempt?:CloudArenaAttempt;trace?:readonly unknown[];}
/** 持久化先于发送；响应丢失保留原attempt和原始操作，跨周重试不新建对局。 */
export class ArenaCloudQueue {
    private records:Pending[]=[];private ready=false;private tail:Promise<unknown>=Promise.resolve();
    constructor(private readonly ports:ArenaCloudPorts){}
    private serial<T>(run:()=>Promise<T>):Promise<T>{const task=this.tail.then(run);this.tail=task.catch(()=>{});return task;}
    private async init():Promise<void>{if(this.ready)return;const text=await this.ports.read();if(text){const data=JSON.parse(text);if(!Array.isArray(data))throw Error('Invalid pending arena data');this.records=data;}this.ready=true;}
    private async save(records:Pending[]):Promise<void>{await this.ports.write(JSON.stringify(records));this.records=records;}
    begin(roundId:string):Promise<CloudArenaAttempt>{return this.serial(async()=>{await this.init();let record=this.records.find(r=>r.roundId===roundId);if(!record){record={roundId,nonce:this.ports.nonce()};await this.save([...this.records,record]);}
        if(record.attempt)return record.attempt;
        const response=await this.ports.call({action:'start',nonce:record.nonce}) as {attempt:CloudArenaAttempt};const a=response.attempt;
        if(!a||typeof a.id!=='string'||!Number.isInteger(a.seed)||typeof a.rulesVersion!=='string')throw Error('Invalid cloud attempt');
        await this.save(this.records.map(r=>r===record?{...r,attempt:a}:r));return a;
    });}
    capture(roundId:string,trace:readonly unknown[]):Promise<void>{return this.serial(async()=>{await this.init();const r=this.records.find(r=>r.roundId===roundId);if(!r?.attempt)return;if(r.trace)return;
        const copy=trace.map(c=>{const value=JSON.parse(JSON.stringify(c)) as Record<string,unknown>;delete value.sessionId;return value;});
        const next=this.records.map(p=>p===r?{...r,trace:copy}:p);try{await this.save(next);}catch(error){this.records=next;throw error;}
    });}
    flush():Promise<readonly WeeklyReceipt[]>{return this.serial(async()=>{await this.init();await this.ports.write(JSON.stringify(this.records));const receipts:WeeklyReceipt[]=[];
        for(const r of Array.from(this.records)){if(!r.trace||!r.attempt)continue;
            const chunks:string[]=[];let batch:string[]=[],size=2;
            for(const command of r.trace){const json=JSON.stringify(command);if(json.length>100000)throw Error('Arena command too large');if(size+json.length+1>100000){chunks.push('['+batch.join(',')+']');batch=[];size=2;}batch.push(json);size+=json.length+1;}
            if(batch.length)chunks.push('['+batch.join(',')+']');if(!chunks.length||chunks.length>128)throw Error('Arena trace too large');
            for(let index=0;index<chunks.length;index++)await this.ports.call({action:'chunk',attemptId:r.attempt.id,index,payload:chunks[index]});
            const result=await this.ports.call({action:'submit',attemptId:r.attempt.id,chunks:chunks.length}) as {receipt:WeeklyReceipt};
            if(result.receipt?.attemptId!==r.attempt.id||typeof result.receipt.periodId!=='string')throw Error('Invalid settlement receipt');
            await this.save(this.records.filter(p=>p!==r));receipts.push(result.receipt);
        }return receipts;
    });}
    async board():Promise<CloudArenaBoard>{const r=await this.ports.call({action:'list'}) as CloudArenaBoard;if(!Array.isArray(r.entries)||!r.period||!Number.isFinite(r.serverTime))throw Error('Invalid arena board');return r;}
}

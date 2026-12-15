import {sys} from 'cc';
import type {StorageAdapter} from '../../Framework/Kernel/StorageStore';
interface Reply {ok:boolean;owner:string;completed:number;revision:number;error?:string;}
interface Cache {version:1;owner:string;completed:number;}
export type ProgressCall=(data:Record<string,unknown>)=>Promise<Reply>;
const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
const key='majing.normal.cloud.v1';
class ProgressProtocolError extends Error {}
/** 微信启动必须先确认身份；缓存仅辅助重试，不能以离线猜测的身份合并进度。 */
export class NormalProgressSync {
    private cache?:Cache;
    private tail:Promise<unknown>=Promise.resolve();
    private closed=false;
    private dirty=false;
    constructor(private readonly storage:StorageAdapter,private readonly call:ProgressCall){}
    private serial<T>(work:()=>Promise<T>):Promise<T>{const next=this.tail.then(work);this.tail=next.catch(()=>{});return next;}
    private check(reply:Reply):Reply{if(!reply?.ok||!reply.owner||!valid(reply.completed)||!Number.isSafeInteger(reply.revision)||reply.revision<0)throw new ProgressProtocolError(reply?.error??'云进度响应无效');return reply;}
    restore(legacyCompleted:number):Promise<number>{return this.serial(async()=>{
        if(this.closed)throw Error('进度同步已关闭');if(!valid(legacyCompleted))throw Error('Invalid legacy completion');
        const remote=this.check(await this.call({action:'progress-read'}));if(this.closed)throw Error('进度同步已关闭');
        const text=await this.storage.read(key);let prior:Cache|undefined;
        if(text){try{prior=JSON.parse(text) as Cache;if(prior.version!==1||!prior.owner||!valid(prior.completed))prior=undefined;}catch{prior=undefined;}}
        // 已绑定过账号后，不再导入未分账号的旧档；账号切换只用新账号云档。
        const local=prior?(prior.owner===remote.owner?prior.completed:0):text?0:legacyCompleted;
        const completed=Math.max(remote.completed,local);
        if(text&&(!prior||prior.owner!==remote.owner)){
            await this.storage.write('majing.world.pending.v1','');
            const raw=await this.storage.read('majing.functional.v1');
            if(raw){const prefs=JSON.parse(raw);if(prefs.version!==1||!prefs.data)throw Error('功能存档损坏');prefs.data.completed=completed;delete prefs.data.friendBest;await this.storage.write('majing.functional.v1',JSON.stringify(prefs));}
        }
        if(this.closed)throw Error('进度同步已关闭');
        this.cache={version:1,owner:remote.owner,completed};this.dirty=true;await this.persist();
        // 上传失败仍保留较高本地档，后续flush/重启可重试；读取身份失败则不启动新首关。
        try{await this.push();}catch(error){if(this.closed||error instanceof ProgressProtocolError)throw error;console.warn('[NormalProgress] 上传待重试');}
        return this.cache.completed;
    });}
    record(completed:number):Promise<void>{return this.serial(async()=>{
        if(this.closed)throw Error('进度同步已关闭');if(!this.cache||!valid(completed))throw Error('进度未恢复或完成关无效');
        if(completed>this.cache.completed){this.cache={...this.cache,completed};this.dirty=true;await this.persist();}await this.push();
    });}
    flush():Promise<void>{return this.serial(()=>this.push());}
    dispose():void{this.closed=true;}
    private async persist():Promise<void>{await this.storage.write(key,JSON.stringify(this.cache));}
    private async push():Promise<void>{
        if(this.closed||!this.cache||!this.dirty)return;const local=this.cache;
        const remote=this.check(await this.call({action:'progress-merge',owner:local.owner,completed:local.completed}));
        if(this.closed)return;if(remote.owner!==local.owner)throw new ProgressProtocolError('微信身份已变化，请重新进入');
        this.cache={...local,completed:Math.max(local.completed,remote.completed)};await this.persist();this.dirty=false;
    }
}
export function createNormalProgressSync(storage:StorageAdapter):NormalProgressSync|null{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return null;
    const wx=(globalThis as {wx?:{cloud?:{init:(o:{env:string})=>void;callFunction:(o:{name:string;data:unknown;success:(v:{result:Reply})=>void;fail:(e:unknown)=>void})=>void}}}).wx;
    if(!wx?.cloud)throw Error('云存档不可用，请联网重试');const cloud=wx.cloud;
    cloud.init({env:'curly-swordfish-d0fg5hnq69a77751'});
    return new NormalProgressSync(storage,data=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('云进度读取超时，请联网重试')),10000);
        try{cloud.callFunction({name:'worldLeaderboard',data,success:v=>{clearTimeout(timer);resolve(v.result);},fail:e=>{clearTimeout(timer);reject(e);}});}catch(e){clearTimeout(timer);reject(e);}
    }));
}

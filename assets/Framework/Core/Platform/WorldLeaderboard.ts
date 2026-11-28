import { ImageAsset, Sprite, SpriteFrame, assetManager, isValid, sys } from 'cc';
import type { LifecycleScope } from '../../Kernel/LifecycleScope';

/** 中文注释：目标云开发环境；此配置只用于微信小游戏运行时的世界榜。 */
export const WORLD_CLOUD_ENV_ID = 'curly-swordfish-d0fg5hnq69a77751';
export interface WorldEntry { readonly rank:number; readonly level:number; readonly seconds:number; readonly name:string; readonly avatarUrl?:string; readonly self?:boolean; }
export interface WorldBoard { readonly entries:readonly WorldEntry[]; readonly self:WorldEntry|null; }
export interface PlayerProfile { readonly nickname:string; readonly avatarUrl:string; }
export type ProfileConsentResult = { readonly status:'accepted'; readonly profile:PlayerProfile } | { readonly status:'denied'|'unsupported'|'failed'; readonly error?:unknown };
const isWechatAvatar=(url:string):boolean=>/^https:\/\/(?:[a-z0-9-]+\.)*qlogo\.cn\//i.test(url)&&url.length<=512;
interface CloudApi { init(options:{env:string}):void; callFunction(options:{name:string;data:unknown;success:(value:{result?:unknown})=>void;fail:(error:unknown)=>void}):void; }
let initialized=false;
function cloud():CloudApi {
    if(sys.platform!==sys.Platform.WECHAT_GAME)throw Error('世界榜仅在微信小游戏中可用');
    const api=(globalThis as {wx?:{cloud?:CloudApi}}).wx?.cloud;
    if(!api||!WORLD_CLOUD_ENV_ID)throw Error('世界榜云环境尚未配置');
    if(!initialized){api.init({env:WORLD_CLOUD_ENV_ID});initialized=true;}
    return api;
}
function call(data:unknown):Promise<unknown>{return new Promise((resolve,reject)=>{
    try{cloud().callFunction({name:'worldLeaderboard',data,success:value=>{
        const result=value.result as {ok?:boolean;error?:string}|undefined;
        result?.ok?resolve(result):reject(Error(result?.error??'榜单服务无效响应'));
    },fail:reject});}catch(error){reject(error);}
});}
export function loadWorldBoard():Promise<WorldBoard>{return call({action:'list'}).then(value=>{
    const result=value as {entries?:WorldEntry[];self?:WorldEntry|null};
    if(!Array.isArray(result.entries))throw Error('榜单数据格式错误');
    return {entries:result.entries,self:result.self??null};
});}
export function submitWorldWin(level:number,seconds:number):Promise<void>{
    if(!Number.isSafeInteger(level)||level<1||!Number.isFinite(seconds)||seconds<0||seconds>360)return Promise.reject(Error('无效通关成绩'));
    // 中文注释：局内时钟记录毫秒，榜单按整秒比较；向上取整防止不足一秒被算作零秒。
    return call({action:'submit',level,seconds:Math.ceil(seconds)}).then(()=>{});
}

/** 必须直接从玩家点击处理器调用；拒绝后继续匿名游戏，不上传资料。 */
export function requestWorldProfile():Promise<ProfileConsentResult>{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return Promise.resolve({status:'unsupported'});
    const api=(globalThis as {wx?:{getUserProfile?:(options:{desc:string;lang:'zh_CN';success:(value:{userInfo?:{nickName?:string;avatarUrl?:string}})=>void;fail:(error:unknown)=>void})=>void}}).wx;
    if(!api?.getUserProfile)return Promise.resolve({status:'unsupported'});
    return new Promise(resolve=>{
        try{api.getUserProfile!({desc:'用于排行榜展示头像和昵称',lang:'zh_CN',success:value=>{
            const nickname=value.userInfo?.nickName?.trim().slice(0,16)??'';
            const avatarUrl=value.userInfo?.avatarUrl??'';
            if(!nickname||!isWechatAvatar(avatarUrl)){
                resolve({status:'failed',error:new Error('微信未返回有效头像昵称')});return;
            }
            const profile={nickname,avatarUrl};
            void call({action:'profile',profile}).then(()=>resolve({status:'accepted',profile}),error=>resolve({status:'failed',error}));
        },fail:error=>{
            const message=String((error as {errMsg?:string})?.errMsg??error);
            resolve(/deny|cancel|拒绝|取消/i.test(message)?{status:'denied'}:{status:'failed',error});
        }});}catch(error){resolve({status:'failed',error});}
    });
}

/** 远程头像按页面作用域释放；加载失败时保留文字头像。 */
export function bindWorldAvatar(sprite:Sprite,url:string,scope:LifecycleScope):void{
    if(!isWechatAvatar(url)||!scope.isActive)return;
    assetManager.loadRemote<ImageAsset>(url,{ext:'.png'},(error,image)=>{
        if(error||!image)return;
        if(!scope.isActive||!isValid(sprite,true)){assetManager.releaseAsset(image);return;}
        const frame=SpriteFrame.createWithImage(image);
        sprite.spriteFrame=frame;
        scope.add(()=>{
            if(isValid(sprite,true))sprite.spriteFrame=null;
            if(isValid(frame,true))frame.destroy();
            assetManager.releaseAsset(image);
        });
    });
}

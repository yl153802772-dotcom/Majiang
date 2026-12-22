import { ImageAsset, Sprite, SpriteFrame, assetManager, isValid, sys } from 'cc';
import type { LifecycleScope } from '../../Kernel/LifecycleScope';
import type { StorageAdapter } from '../../Kernel/StorageStore';
import { WORLD_CLOUD_ENV_ID, callWechatCloud } from './WechatCloudClient';

export { WORLD_CLOUD_ENV_ID };
/** 中文注释：普通局榜单协议上限；开放数据域和云函数独立运行，须同步为 840 秒。 */
export const NORMAL_LEADERBOARD_MAX_SECONDS = 840;
export interface WorldEntry { readonly rank:number; readonly level:number; readonly seconds:number; readonly name:string; readonly avatarUrl?:string; readonly self?:boolean; readonly avatarFrame?:string; readonly rankBanner?:string; }
export interface WorldBoard { readonly entries:readonly WorldEntry[]; readonly self:WorldEntry|null; }
export interface CloudCosmeticsPayload { readonly equipped:Record<string,string>; readonly owned:readonly string[]; }
export interface PlayerProfile { readonly nickname:string; readonly avatarUrl:string; }
export type ProfileConsentResult = { readonly status:'accepted'; readonly profile:PlayerProfile } | { readonly status:'denied'|'unsupported'|'failed'; readonly error?:unknown };
const isWechatAvatar=(url:string):boolean=>/^https:\/\/(?:[a-z0-9-]+\.)*qlogo\.cn\//i.test(url)&&url.length<=512;
interface WxUserInfo {nickName?:string;avatarUrl?:string}
interface WxUserInfoButton {onTap(callback:(value:{userInfo?:WxUserInfo;errMsg?:string})=>void):void;destroy():void;show?():void}
interface WxProfileApi {getSetting?:(options:{success:(value:{authSetting?:Record<string,boolean>})=>void;fail:(error:unknown)=>void})=>void;
    getUserInfo?:(options:{lang:'zh_CN';success:(value:{userInfo?:WxUserInfo})=>void;fail:(error:unknown)=>void})=>void;
    getUserProfile?:(options:{desc:string;lang:'zh_CN';success:(value:{userInfo?:WxUserInfo})=>void;fail:(error:unknown)=>void})=>void;
    createUserInfoButton?:(options:{type:'text';text:string;style:{left:number;top:number;width:number;height:number;backgroundColor:string;color:string;fontSize:number}})=>WxUserInfoButton}
async function call(data:unknown):Promise<unknown>{
    if(sys.platform!==sys.Platform.WECHAT_GAME)throw Error('世界榜仅在微信小游戏中可用');
    const result=await callWechatCloud<{ok?:boolean;error?:string}|undefined>({
        name:'worldLeaderboard',
        data,
        timeoutMs:12000,
        timeoutMessage:'榜单服务连接超时，请重试',
        unavailableMessage:'世界榜云环境尚未配置',
    });
    if(result?.ok)return result;
    throw Error(result?.error??'榜单服务无效响应');
}
export function loadWorldBoard():Promise<WorldBoard>{return call({action:'list'}).then(value=>{
    const result=value as {entries?:WorldEntry[];self?:WorldEntry|null};
    if(!Array.isArray(result.entries))throw Error('榜单数据格式错误');
    return {entries:result.entries,self:result.self??null};
});}
export function loadCloudCosmetics():Promise<CloudCosmeticsPayload|null>{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return Promise.resolve(null);
    return call({action:'cosmetics-read'}).then(value=>{
        const result=value as {cosmetics?:CloudCosmeticsPayload};
        return result.cosmetics??null;
    });
}
export function saveCloudCosmetics(cosmetics:CloudCosmeticsPayload):Promise<CloudCosmeticsPayload|null>{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return Promise.resolve(null);
    return call({action:'cosmetics-save',cosmetics}).then(value=>{
        const result=value as {cosmetics?:CloudCosmeticsPayload};
        return result.cosmetics??null;
    });
}
export function submitWorldWin(level:number,seconds:number):Promise<void>{
    if(!Number.isSafeInteger(level)||level<1||!Number.isFinite(seconds)||seconds<0||seconds>NORMAL_LEADERBOARD_MAX_SECONDS)return Promise.reject(Error('无效通关成绩'));
    // 中文注释：局内时钟记录毫秒，榜单按整秒比较；向上取整防止不足一秒被算作零秒。
    return call({action:'submit',level,seconds:Math.ceil(seconds)}).then(()=>{});
}

/** 只保存最高的待提交成绩；先落盘再发送，重复提交由服务端最高分规则幂等处理。 */
export class WorldScoreSync {
    private readonly key='majing.world.pending.v1';
    private tail:Promise<unknown>=Promise.resolve();
    constructor(private readonly storage:StorageAdapter){}
    private serial<T>(work:()=>Promise<T>):Promise<T>{const next=this.tail.then(work);this.tail=next.catch(()=>{});return next;}
    async record(level:number,seconds:number):Promise<void>{
        if(!Number.isSafeInteger(level)||level<1||!Number.isFinite(seconds)||seconds<0||seconds>NORMAL_LEADERBOARD_MAX_SECONDS)throw Error('无效通关成绩');
        await this.serial(async()=>{
            const current=await this.read();
            // 中文注释：360 是历史排序偏移，不能随计时上限改为 840；保留旧 score，无需迁移。
            const score=level*1000+360-Math.ceil(seconds);
            if(!current||score>current.level*1000+360-current.seconds)
                await this.storage.write(this.key,JSON.stringify({level,seconds:Math.ceil(seconds)}));
        });
        await this.flush();
    }
    flush():Promise<void>{return this.serial(async()=>{
        const pending=await this.read();if(!pending)return;
        await submitWorldWin(pending.level,pending.seconds);
        await this.storage.write(this.key,'');
    });}
    private async read():Promise<{level:number;seconds:number}|null>{
        const text=await this.storage.read(this.key);if(!text)return null;
        const value=JSON.parse(text) as {level?:number;seconds?:number};
        if(!Number.isSafeInteger(value.level)||value.level!<1||!Number.isSafeInteger(value.seconds)||value.seconds!<0||value.seconds!>NORMAL_LEADERBOARD_MAX_SECONDS)throw Error('待同步成绩损坏');
        return {level:value.level!,seconds:value.seconds!};
    }
}

/** 必须直接从玩家点击处理器调用；拒绝后继续匿名游戏，不上传资料。 */
export function requestWorldProfile():Promise<ProfileConsentResult>{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return Promise.resolve({status:'unsupported'});
    const api=(globalThis as {wx?:WxProfileApi}).wx;
    if(!api?.getUserProfile)return Promise.resolve({status:'unsupported'});
    return new Promise(resolve=>{
        try{api.getUserProfile!({desc:'用于排行榜展示头像和昵称',lang:'zh_CN',success:value=>{
            void saveWorldProfile(value.userInfo).then(resolve);
        },fail:error=>{
            const message=String((error as {errMsg?:string})?.errMsg??error);
            resolve(/deny|cancel|拒绝|取消/i.test(message)?{status:'denied'}:{status:'failed',error});
        }});}catch(error){resolve({status:'failed',error});}
    });
}

async function saveWorldProfile(info?:WxUserInfo):Promise<ProfileConsentResult>{
    const nickname=info?.nickName?.trim().slice(0,16)??'';
    const avatarUrl=info?.avatarUrl??'';
    if(!nickname||nickname==='微信用户'||!isWechatAvatar(avatarUrl))
        return {status:'failed',error:new Error('微信未返回有效头像昵称')};
    const profile={nickname,avatarUrl};
    try{await call({action:'profile',profile});return {status:'accepted',profile};}
    catch(error){return {status:'failed',error};}
}

/** 已获得微信用户资料授权时静默补齐云端展示字段；首次授权仍需玩家触摸原生按钮。 */
export async function syncAuthorizedWorldProfile():Promise<boolean>{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return false;
    const api=(globalThis as {wx?:WxProfileApi}).wx;
    if(!api?.getSetting||!api.getUserInfo)return false;
    try{
        const setting=await new Promise<{authSetting?:Record<string,boolean>}>((resolve,reject)=>api.getSetting!({success:resolve,fail:reject}));
        if(setting.authSetting?.['scope.userInfo']!==true)return false;
        const value=await new Promise<{userInfo?:WxUserInfo}>((resolve,reject)=>api.getUserInfo!({lang:'zh_CN',success:resolve,fail:reject}));
        const result=await saveWorldProfile(value.userInfo);
        if(result.status==='accepted')return true;
        console.warn('[WorldProfile] authorized profile unavailable',result.error);
    }catch(error){console.warn('[WorldProfile] automatic profile sync failed',error);}
    return false;
}

/** 小游戏原生授权按钮覆盖在游戏内的“同意展示”区域；页面关闭时必须销毁。坐标为屏幕逻辑像素。 */
export function createWorldProfileButton(rect:{left:number;top:number;width:number;height:number},onResult:(result:ProfileConsentResult)=>void):(()=>void)|null{
    if(sys.platform!==sys.Platform.WECHAT_GAME)return null;
    const api=(globalThis as {wx?:WxProfileApi}).wx;
    if(!api?.createUserInfoButton)return null;
    let button:WxUserInfoButton;
    try{
        button=api.createUserInfoButton({type:'text',text:'同意展示',style:{...rect,backgroundColor:'rgba(0,0,0,0)',color:'rgba(0,0,0,0)',fontSize:1}});
    }catch(error){console.warn('[WorldProfile] native button unavailable',error);return null;}
    let active=true;
    const destroy=():void=>{if(!active)return;active=false;try{button.destroy();}catch(error){console.warn('[WorldProfile] button cleanup failed',error);}};
    try{
        button.onTap(value=>{
            if(!active)return;
            destroy();
            if(!value.userInfo){
                const message=value.errMsg??'';
                onResult(/deny|cancel|拒绝|取消/i.test(message)?{status:'denied'}:{status:'failed',error:new Error(message||'未获得头像昵称')});
                return;
            }
            void saveWorldProfile(value.userInfo).then(onResult);
        });
        button.show?.();
    }catch(error){destroy();console.warn('[WorldProfile] native button setup failed',error);return null;}
    return destroy;
}

/** 远程头像使用有上限的 LRU 复用缓存，避免反复开关榜单重复下载同一微信头像。 */
interface SharedAvatar {
    readonly url:string;
    readonly pending:Promise<ImageAsset>;
    image?:ImageAsset;
    users:number;
}
const MAX_CACHED_AVATARS=24;
const sharedAvatars=new Map<string,SharedAvatar>();
function touchAvatar(shared:SharedAvatar):void{
    if(sharedAvatars.get(shared.url)!==shared)return;
    sharedAvatars.delete(shared.url);
    sharedAvatars.set(shared.url,shared);
}
function evictIdleAvatars():void{
    for(const [url,entry] of sharedAvatars){
        if(sharedAvatars.size<=MAX_CACHED_AVATARS)break;
        if(entry.users!==0)continue;
        sharedAvatars.delete(url);
        const image=entry.image;
        entry.image=undefined;
        if(image&&isValid(image,true))image.decRef();
    }
}
function acquireAvatar(url:string):SharedAvatar{
    let shared=sharedAvatars.get(url);
    if(shared&&shared.image&&(!isValid(shared.image,true)||!shared.image.data)){
        sharedAvatars.delete(url);
        shared=undefined;
    }
    if(!shared){
        shared={url,users:0,pending:new Promise<ImageAsset>((resolve,reject)=>{
            assetManager.loadRemote<ImageAsset>(url,{ext:'.png'},(error,image)=>error||!image?reject(error??Error('头像下载无图片')):resolve(image));
        })};
        sharedAvatars.set(url,shared);
        const entry=shared;
        void entry.pending.then(image=>{
            // 多个榜单共用同一个远程 ImageAsset；由 LRU 缓存持有引用并在淘汰时统一释放。
            if(!isValid(image,true)||!image.data)throw Error('微信头像图片数据无效');
            image.addRef();entry.image=image;
            evictIdleAvatars();
        }).catch(error=>{
            if(sharedAvatars.get(url)===entry)sharedAvatars.delete(url);
            console.warn('[WorldLeaderboard] 微信头像加载失败',error);
        });
    }else{
        touchAvatar(shared);
    }
    shared.users++;
    return shared;
}
function releaseAvatar(shared:SharedAvatar):void{
    if(shared.users>0)shared.users--;
    if(shared.users!==0)return;
    touchAvatar(shared);
    evictIdleAvatars();
}
export function bindWorldAvatar(sprite:Sprite,url:string,scope:LifecycleScope):void{
    if(!isWechatAvatar(url)||!scope.isActive)return;
    const shared=acquireAvatar(url);
    let frame:SpriteFrame|undefined;
    scope.add(()=>{
        try{
            if(frame){
                const texture=frame.texture;
                if(isValid(sprite,true)&&sprite.spriteFrame===frame)sprite.spriteFrame=null;
                if(isValid(frame,true))frame.destroy();
                if(isValid(texture,true))texture.destroy();
            }
        }finally{releaseAvatar(shared);}
    });
    void shared.pending.then(image=>{
        if(!scope.isActive||!isValid(sprite,true))return;
        // pending 的入队顺序早于图片所有权校验；这里再次拦截已释放的原生图片。
        if(!isValid(image,true)||!image.data)return;
        frame=SpriteFrame.createWithImage(image);
        sprite.spriteFrame=frame;
    }).catch(error=>console.warn('[WorldLeaderboard] 微信头像纹理创建失败',error));
}

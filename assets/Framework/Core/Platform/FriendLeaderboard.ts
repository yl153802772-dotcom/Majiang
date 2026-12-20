import { Node, SubContextView, UITransform, isValid, sys } from 'cc';
import { NORMAL_LEADERBOARD_MAX_SECONDS } from './WorldLeaderboard';

/** 微信好友资料只在开放数据域读取；主域仅传递自己的通关成绩和页面指令。 */
export class FriendLeaderboard {
    private static current = new FriendLeaderboard();
    static get Instance(): FriendLeaderboard { return this.current; }
    private view?: Node;
    private subContext?: SubContextView;
    private refreshTimer?: ReturnType<typeof setTimeout>;
    private epoch=0;

    get supported(): boolean {
        return sys.platform === sys.Platform.WECHAT_GAME && !!this.context();
    }

    private context(): { postMessage(message: object): void } | undefined {
        try {
            return (globalThis as { wx?: { getOpenDataContext?: () => { postMessage(message: object): void } } })
                .wx?.getOpenDataContext?.();
        } catch { return undefined; }
    }

    private api():{getSetting?:(options:{success:(result:{authSetting?:Record<string,boolean>})=>void;fail:(error:unknown)=>void})=>void;
        authorize?:(options:{scope:string;success:()=>void;fail:(error:unknown)=>void})=>void;
        requirePrivacyAuthorize?:(options:{success:()=>void;fail:(error:unknown)=>void})=>void;
        openSetting?:(options:{success:(result:{authSetting?:Record<string,boolean>})=>void;fail:(error:unknown)=>void})=>void}|undefined{
        return(globalThis as unknown as {wx?:ReturnType<FriendLeaderboard['api']>}).wx;
    }

    /** 开放数据域为静态 8 行榜单；仅在打开或写入新成绩后短时开启采样，随后停用组件避免常驻每帧重传纹理。 */
    private pulseRefresh(durationMs = 2500): void {
        if (this.refreshTimer !== undefined) {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = undefined;
        }
        const sub = this.subContext;
        if (!sub || !this.view || !isValid(this.view, true)) return;
        sub.fps = 4;
        sub.enabled = true;
        const currentEpoch = this.epoch;
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            if (currentEpoch !== this.epoch || this.subContext !== sub) return;
            if (this.view && isValid(this.view, true)) sub.enabled = false;
        }, durationMs);
    }

    private async permission():Promise<'ready'|'denied'|'failed'|'privacy-required'> {
        const api=this.api();
        if(!api?.getSetting)return 'ready'; // 旧基础库交给开放数据域接口反馈。
        let setting:{authSetting?:Record<string,boolean>};
        try{setting=await new Promise<{authSetting?:Record<string,boolean>}>((resolve,reject)=>api.getSetting!({success:resolve,fail:reject}));}
        catch(error){console.warn('[FriendLeaderboard] 微信授权状态读取失败',error);return 'failed';}
        const state=setting.authSetting?.['scope.WxFriendInteraction'];
        if(state===true)return 'ready';
        if(state===false)return 'denied';
        try{
            if(api.requirePrivacyAuthorize)await new Promise<void>((resolve,reject)=>api.requirePrivacyAuthorize!({success:resolve,fail:reject}));
            if(!api.authorize)return 'ready';
            await new Promise<void>((resolve,reject)=>api.authorize!({scope:'scope.WxFriendInteraction',success:resolve,fail:reject}));
            return 'ready';
        }catch(error){
            const detail=error as {errno?:number;errCode?:number;errMsg?:string}|null;
            if(detail?.errno===1026||detail?.errCode===1026||/official popup|NeedPrivacyAuthorization/i.test(detail?.errMsg??'')){
                console.warn('[FriendLeaderboard] 微信隐私授权流程返回 1026；请核对当前 AppID 的隐私保护指引声明，并刷新开发者工具项目配置',error);
                return 'privacy-required';
            }
            console.warn('[FriendLeaderboard] 微信好友关系授权失败',error);
            return 'denied';
        }
    }

    async openSettings():Promise<boolean>{
        const api=this.api();if(!api?.openSetting)return false;
        try{
            const result=await new Promise<{authSetting?:Record<string,boolean>}>((resolve,reject)=>api.openSetting!({success:resolve,fail:reject}));
            return result.authSetting?.['scope.WxFriendInteraction']===true;
        }catch(error){console.warn('[FriendLeaderboard] 微信授权设置打开失败',error);return false;}
    }

    recordWin(level: number, seconds: number): void {
        if (!Number.isSafeInteger(level) || level < 1 || !Number.isFinite(seconds) || seconds < 0 || seconds > NORMAL_LEADERBOARD_MAX_SECONDS) return;
        try {
            this.context()?.postMessage({ type: 'majing-friend-rank-v1', action: 'record', level, seconds: Math.ceil(seconds) });
            if (this.view && isValid(this.view, true)) this.pulseRefresh();
        }
        catch (error) { console.warn('[FriendLeaderboard] 成绩上报失败', error); }
    }

    async show(parent: Node): Promise<'shown'|'unsupported'|'denied'|'privacy-required'|'stale'|'failed'> {
        const context = sys.platform === sys.Platform.WECHAT_GAME ? this.context() : undefined;
        if (!context) return 'unsupported';
        this.hide();
        const epoch=this.epoch;
        const permission=await this.permission();
        if(epoch!==this.epoch)return 'stale';
        if(permission!=='ready')return permission;
        try {
            const node = new Node('FriendLeaderboardView');
            node.parent = parent;
            node.layer = parent.layer;
            node.addComponent(UITransform).setContentSize(480, 720);
            node.setPosition(0, -10, 0);
            const subContext = node.addComponent(SubContextView);
            this.view = node;
            this.subContext = subContext;
            this.pulseRefresh();
            context.postMessage({ type: 'majing-friend-rank-v1', action: 'show' });
            return 'shown';
        } catch (error) {
            this.hide();
            console.warn('[FriendLeaderboard] 页面打开失败', error);
            return 'failed';
        }
    }

    hide(): void {
        this.epoch++;
        if (this.refreshTimer !== undefined) {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = undefined;
        }
        try { this.context()?.postMessage({ type: 'majing-friend-rank-v1', action: 'hide' }); }
        catch (error) { console.warn('[FriendLeaderboard] 页面关闭消息失败', error); }
        const node = this.view;
        this.view = undefined;
        this.subContext = undefined;
        if (node && isValid(node, true)) { node.active = false; node.removeFromParent(); node.destroy(); }
    }
}

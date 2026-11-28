import { Node, SubContextView, UITransform, isValid, sys } from 'cc';

/** 微信好友资料只在开放数据域读取；主域仅传递自己的通关成绩和页面指令。 */
export class FriendLeaderboard {
    private static current = new FriendLeaderboard();
    static get Instance(): FriendLeaderboard { return this.current; }
    private view?: Node;

    get supported(): boolean {
        return sys.platform === sys.Platform.WECHAT_GAME && !!this.context();
    }

    private context(): { postMessage(message: object): void } | undefined {
        try {
            return (globalThis as { wx?: { getOpenDataContext?: () => { postMessage(message: object): void } } })
                .wx?.getOpenDataContext?.();
        } catch { return undefined; }
    }

    recordWin(level: number, seconds: number): void {
        if (!Number.isSafeInteger(level) || level < 1 || !Number.isFinite(seconds) || seconds < 0 || seconds > 360) return;
        try { this.context()?.postMessage({ type: 'majing-friend-rank-v1', action: 'record', level, seconds: Math.ceil(seconds) }); }
        catch (error) { console.warn('[FriendLeaderboard] 成绩上报失败', error); }
    }

    show(parent: Node): boolean {
        const context = sys.platform === sys.Platform.WECHAT_GAME ? this.context() : undefined;
        if (!context) return false;
        this.hide();
        try {
            const node = new Node('FriendLeaderboardView');
            node.parent = parent;
            node.layer = parent.layer;
            node.addComponent(UITransform).setContentSize(480, 720);
            node.setPosition(0, -10, 0);
            node.addComponent(SubContextView).fps = 8;
            this.view = node;
            context.postMessage({ type: 'majing-friend-rank-v1', action: 'show' });
            return true;
        } catch (error) {
            this.hide();
            console.warn('[FriendLeaderboard] 页面打开失败', error);
            return false;
        }
    }

    hide(): void {
        try { this.context()?.postMessage({ type: 'majing-friend-rank-v1', action: 'hide' }); }
        catch (error) { console.warn('[FriendLeaderboard] 页面关闭消息失败', error); }
        const node = this.view;
        this.view = undefined;
        if (node && isValid(node, true)) { node.active = false; node.removeFromParent(); node.destroy(); }
    }
}

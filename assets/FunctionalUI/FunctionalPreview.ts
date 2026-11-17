import { _decorator, Camera, Component, Node, UITransform, view, input, Input, EventKeyboard, KeyCode } from 'cc';
import { ViewportService } from '../Framework/Core/ViewportService';
import { FunctionalPage, FunctionalUIAction } from './FunctionalPage';
const { ccclass, property } = _decorator;

/** 中文注释：独立交付预览的导航。正式接入时用项目 UI 管理器替换此组件。 */
@ccclass('FunctionalPreview')
export class FunctionalPreview extends Component {
    @property(Node) content: Node | null = null;
    @property(Node) backdrop: Node | null = null;
    @property(Camera) camera: Camera | null = null;
    @property startPage = 'home';
    private viewport: ViewportService | null = null;
    private unsubscribe: (() => void) | null = null;
    public lastAction: FunctionalUIAction | null = null;
    private settingsReturnPage = 'home';
    protected onEnable(): void {
        if (this.content) for (const node of this.content.children) node.on('ui-action', this.onAction, this);
        input.on(Input.EventType.KEY_DOWN, this.onKey, this);
        this.viewport = new ViewportService({width:720,height:1280});
        this.unsubscribe = this.viewport.subscribe(() => this.resize()); this.viewport.start();
        const query = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('page') : null;
        this.showPage(query || this.startPage);
    }
    public showPage(id: string): void {
        const pages = ['home','settings','ranking','revive','rules','pause','failure'];
        if (!pages.includes(id)) id = 'home';
        if (this.content) for (const node of this.content.children) {
            const page = node.getComponent(FunctionalPage);
            node.active = !!page && (page.pageId === 'home' || page.pageId === id);
        }
    }
    private onAction(action: FunctionalUIAction): void {
        this.lastAction = action;
        if (action.action === 'settings') {
            this.settingsReturnPage = action.page === 'pause' ? 'pause' : 'home';
            this.showPage('settings');
        } else if (action.action === 'ranking') this.showPage('ranking');
        else if (action.page === 'settings' && (action.action === 'close' || action.action === 'done')) this.showPage(this.settingsReturnPage);
        else if (action.action === 'close' || action.action === 'done' || action.action === 'home' || action.action === 'resume') this.showPage('home');
        // 中文注释：开始、体力、广告、奖励等只记录意图，绝不伪造成功或发放奖励。
        console.info('[FunctionalUI preview]', JSON.stringify(action));
    }
    private onKey(event: EventKeyboard): void {
        const index = event.keyCode - KeyCode.DIGIT_1;
        if (index >= 0 && index < 6) {
            if (index === 1) this.settingsReturnPage = 'home';
            this.showPage(['home','settings','ranking','revive','rules','pause'][index]);
        }
    }
    private resize(): void {
        if (!this.viewport || !this.content) return;
        this.viewport.applyContent(this.content);
        const s = this.viewport.snapshot, w = s.physicalWidth / view.getScaleX(), h = s.physicalHeight / view.getScaleY();
        this.node.getComponent(UITransform)?.setContentSize(w,h);
        if (this.camera) this.camera.orthoHeight = h/2;
        if (this.backdrop) this.backdrop.setScale(Math.max(w/900,h/1600),Math.max(w/900,h/1600),1);
    }
    protected onDisable(): void {
        if (this.content) for (const node of this.content.children) node.off('ui-action', this.onAction, this);
        input.off(Input.EventType.KEY_DOWN, this.onKey, this);
        this.unsubscribe?.(); this.unsubscribe=null; this.viewport?.dispose(); this.viewport=null;
    }
}

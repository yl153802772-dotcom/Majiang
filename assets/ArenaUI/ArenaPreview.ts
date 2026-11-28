import { _decorator, Camera, Component, input, Input, EventKeyboard, KeyCode, Node, UITransform, view, assetManager, instantiate, Prefab } from 'cc';
import { ViewportService } from '../Framework/Core/ViewportService';
import { ArenaAction, ArenaPage } from './ArenaPage';
const { ccclass, property } = _decorator;

/** 独立美术交付预览，宿主接入时使用自己的会话与路由。 */
@ccclass('ArenaPreview')
export class ArenaPreview extends Component {
    @property(Node) content: Node | null = null;
    @property(Node) backdrop: Node | null = null;
    @property(Camera) camera: Camera | null = null;
    public lastAction: ArenaAction | null = null;
    private viewport: ViewportService | null = null;
    private unsubscribe: (() => void) | null = null;
    private page = 'lobby';
    private generation = 0;
    protected onEnable(): void {
        const generation = ++this.generation;
        void this.mount(generation);
        input.on(Input.EventType.KEY_DOWN, this.handleKey, this);
        this.viewport = new ViewportService({width:720,height:1280});
        this.unsubscribe = this.viewport.subscribe(() => this.resize());
        this.viewport.start();
        const query = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('page') : null;
        this.showPage(query ?? 'lobby');
    }
    private async mount(generation: number): Promise<void> {
        try {
            const bundle = await new Promise<import('cc').AssetManager.Bundle>((resolve,reject) => {
                assetManager.loadBundle('game-arena', (error,bundle) => error ? reject(error) : resolve(bundle));
            });
            const names = ['ArenaLobbyPage','ArenaRankingPage','ArenaVictoryPage','ArenaCreatePage'];
            const prefabs = await Promise.all(names.map(name => new Promise<Prefab>((resolve,reject) => {
                bundle.load('Prefabs/Pages/'+name, Prefab, (error,prefab) => error ? reject(error) : resolve(prefab));
            })));
            if (generation !== this.generation || !this.content || !this.enabledInHierarchy) return;
            if (this.content.children.length === 0) for (const prefab of prefabs) {
                const page = instantiate(prefab);
                page.setScale(720/941,720/941,1);
                this.content.addChild(page);
            }
            for (const node of this.content.children) node.on('arena-action',this.handleAction,this);
            this.showPage(this.page);
            this.resize();
        } catch (error) {
            if (generation === this.generation) console.error('[ArenaUI] mount failed',error);
        }
    }
    public showPage(page: string): void {
        this.page = ['lobby','ranking','victory','create'].includes(page) ? page : 'lobby';
        for (const node of this.content?.children ?? []) {
            const id = node.getComponent(ArenaPage)?.pageId;
            node.active = id === this.page;
        }
    }
    private handleAction(event: ArenaAction): void {
        this.lastAction = event;
        if (event.action === 'ranking') this.showPage('ranking');
        else if (event.action === 'create') this.showPage('create');
        else if (event.action === 'home') this.showPage('lobby');
        else if (event.action === 'close' || event.action === 'cancel') this.showPage(event.page === 'create' ? 'victory' : 'lobby');
        console.info('[ArenaUI]', JSON.stringify(event));
    }
    private handleKey(event: EventKeyboard): void {
        const index = event.keyCode - KeyCode.DIGIT_1;
        if (index >= 0 && index < 4) this.showPage(['lobby','ranking','victory','create'][index]);
    }
    private resize(): void {
        if (!this.viewport || !this.content) return;
        this.viewport.applyContent(this.content);
        const data = this.viewport.snapshot;
        const width = data.physicalWidth / view.getScaleX();
        const height = data.physicalHeight / view.getScaleY();
        this.node.getComponent(UITransform)?.setContentSize(width,height);
        if (this.camera) this.camera.orthoHeight = height/2;
        this.backdrop?.setScale(Math.max(width/900,height/1600),Math.max(width/900,height/1600),1);
    }
    protected onDisable(): void {
        this.generation++;
        for (const node of this.content?.children ?? []) node.off('arena-action', this.handleAction, this);
        input.off(Input.EventType.KEY_DOWN, this.handleKey, this);
        this.unsubscribe?.();
        this.viewport?.dispose();
        this.unsubscribe = null;
        this.viewport = null;
    }
}

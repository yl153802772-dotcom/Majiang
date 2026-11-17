import { Button, Label, Node, UITransform, Vec3, isValid } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { PauseController } from '../../../Framework/Kernel/PauseController';
import { UIManager, UILayer } from '../../../Framework/Core/UIManager';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import type { BlockID } from '../../Domain/BlockTypes';
import type { BoardTool } from '../../Domain/BoardTools';
import type { TableProjector } from '../TableProjector';
import { cardColor, cardText, createLabelNode, createUiNode, hexColor, placeAtDesign } from './HudView';
import type { SkyWhiteModalData } from './SkyWhiteModal';
import { SkyWhiteFooterBindings } from './SkyWhiteFooterBindings';
import { SkyWhiteMeldSlotBindings } from './SkyWhiteMeldSlotBindings';
import { HudTileFaces } from './MahjongUiTile';
import type { MahjongUiTile } from './MahjongUiTile';
import type { MahjongArt } from '../Table3D/MahjongModels';
// 中文注释：必须加载类注册，Prefab只保存该组件；不创建另一套UI管理器。
import './SkyWhiteModal';

export const SKY_BOARD = { x: 16, y: 156, width: 612, height: 824 } as const;
export const SKY_BUFFER = { firstX: 157.62, step: 79.575, y: 1167.95, width: 73, height: 82 } as const;
export const SKY_MELD = { firstX: 179.43, step: 124.718, y: 1063.89, width: 118, height: 78 } as const;
export function skyBufferTarget(snapshot: GameSnapshot, id: BlockID): { x: number; y: number } {
    const entry = snapshot.buffer.find(block => block.blockId === id);
    return { x: SKY_BUFFER.firstX + ((entry?.startSlot ?? 0) + ((entry?.slotCount ?? 1) - 1) / 2) * SKY_BUFFER.step, y: SKY_BUFFER.y };
}

function child(root: Node, path: string): Node {
    let node = root;
    for (const part of path.split('/')) {
        const next = node.getChildByName(part);
        if (!next) throw new Error('SkyWhite binding missing: ' + path);
        node = next;
    }
    return node;
}
function label(root: Node, path: string): Label {
    const result = child(root, path).getComponent(Label);
    if (!result) throw new Error('SkyWhite Label missing: ' + path);
    return result;
}

/** 中文注释：只绑定Main场景保存的UI字段；不以旧预览为布局依据，不在运行时替代排版。 */
export class SkyWhiteGameView {
    private readonly scope = new LifecycleScope();
    private readonly root: Node;
    private readonly remaining: Label;
    private readonly clock:Label;
    private readonly level: Label;
    private readonly phase: Label;
    private readonly toast: Label;
    private readonly bufferCount: Label;
    private readonly meldCount: Label;
    private readonly blocks: Array<{ node: Node; labels: Label[]; tiles: MahjongUiTile[] }> = [];
    private readonly melds: Array<{ node: Node; labels: Label[]; tiles: MahjongUiTile[]; index: Label }> = [];
    private readonly faces: HudTileFaces | null;
    private disposed = false;
    private toastTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(parent: Node, private readonly hud: Node, private readonly projector: TableProjector,
        private readonly pauses: PauseController, private readonly restart: () => void, art?: MahjongArt,
        useTool?: (tool: BoardTool) => void,
        private readonly pages?: { rules: () => void; pause: () => void }) {
        this.root = createUiNode(parent, 'GameHudMessages', 720, 1280);
        this.faces = null;
        try {
            if (art) { this.faces=new HudTileFaces(art.faces,!!art.variants); this.scope.add(()=>this.faces!.dispose()); }
            this.remaining = label(hud, 'TopHud/Remaining_Value');
            this.level = label(hud, 'TopHud/Level_Text');
            // 中文注释：原MVP没有计时/星级规则，保留效果图占位，不伪造运行中的计时或评分。
            this.clock=label(hud, 'TopHud/Clock_Value');this.clock.string = '06:00';
            label(hud, 'TopHud/Star_Value').string = '0';
            const native = child(hud, 'FooterExactReference/OriginalImageMapping/FooterExactNative');
            const bindings = native.getComponent(SkyWhiteFooterBindings);
            if (!bindings?.meldCount || !bindings.bufferCount || bindings.meldSlots.length !== 4
                || bindings.bufferBlocks.length !== 7 || (art ? bindings.firstTiles.length !== 7 || bindings.secondTiles.length !== 7 : bindings.firstCards.length !== 7 || bindings.secondCards.length !== 7))
                throw new Error('Footer prefab bindings incomplete');
            this.meldCount = bindings.meldCount;
            this.bufferCount = bindings.bufferCount;
            if (bindings.addButton) bindings.addButton.interactable = false;
            for (const name of ['magnet', 'remove', 'shuffle', 'flip'] as const) {
                const node = child(hud, 'ToolRail/' + name), button = node.getComponent(Button);
                if (!button) continue;
                button.interactable = !!useTool;
                if (!useTool) continue;
                const click = (): void => { if (!this.disposed) useTool(name); };
                node.on(Button.EventType.CLICK, click);
                this.scope.add(() => {
                    if (!isValid(node, true)) return;
                    node.off(Button.EventType.CLICK, click);
                    button.interactable = false;
                });
            }
            for (let i = 0; i < 7; i++) this.blocks.push({ node: bindings.bufferBlocks[i],
                labels: art ? [] : [bindings.firstCards[i], bindings.secondCards[i]], tiles:art ? [bindings.firstTiles[i],bindings.secondTiles[i]] : [] });
            for (const node of bindings.meldSlots) {
                const slot = node.getComponent(SkyWhiteMeldSlotBindings);
                if (!slot?.index || (art ? slot.tiles.length !== 4 : slot.cards.length !== 4)) throw new Error('Meld slot prefab bindings incomplete');
                this.melds.push({ node, index: slot.index, labels: art ? [] : slot.cards, tiles:art ? slot.tiles : [] });
            }
            this.phase = this.text('Phase', '', 315, 966, 20, 600, 30);
            this.toast = this.text('Toast', '', 325, 192, 22, 600, 40);
            this.toast.node.active = false;
            this.bindPause();
            const helpNode = child(hud, 'TopHud/HelpHit'), help = helpNode.getComponent(Button);
            if (help) help.interactable = !!pages;
            if (pages) {
                helpNode.on(Button.EventType.CLICK, pages.rules);
                this.scope.add(() => {
                    if (!isValid(helpNode, true)) return;
                    helpNode.off(Button.EventType.CLICK, pages.rules);
                    if (help) help.interactable = false;
                });
            }
            if (!pages) {
                UIManager.Instance.register('sky-menu', {
                    path: 'GameMenu', bundle: 'game-ui', layer: UILayer.Popup, modal: true, cache: 'keep',
                });
                this.scope.add(() => UIManager.Instance.destroyUI('sky-menu'));
            }
        } catch (error) {
            if (isValid(this.root, true)) this.root.destroy();
            throw this.scope.rollback(error);
        }
    }

    /** 中文注释：从保存的真实副槽换到动效内容根坐标，适配/预制体偏移不重复施加。 */
    meldFxTarget(index:number, effectRoot:Node):{x:number;y:number} {
        const slot=this.melds[index];
        if(!slot)throw new Error('Meld FX target missing: '+index);
        const world=slot.node.getComponent(UITransform)!.convertToWorldSpaceAR(new Vec3());
        const local=effectRoot.getComponent(UITransform)!.convertToNodeSpaceAR(world);
        return{x:local.x+360,y:640-local.y};
    }

    private text(name: string, value: string, x: number, y: number, size: number, w: number, h: number): Label {
        const result = createLabelNode(this.root, name, value, size, hexColor('#1D416A'), w, h);
        result.enableWrapText = true;
        placeAtDesign(this.projector, result.node, x, y);
        return result;
    }
    async loadArt(): Promise<void> {
        // 中文注释：皮肤由场景/Prefab序列化引用持有，无运行时切图或另一套底部。
    }
    private bindPause(): void {
        const path = 'TopHud/PauseHit';
        const node = child(this.hud, path), button = node.getComponent(Button);
        if (!button) throw new Error('SkyWhite Button missing: ' + path);
        button.interactable = true;
        let opening = false;
        const click = (): void => {
            if (opening || this.disposed) return;
            if (this.pages) { this.pages.pause(); return; }
            opening = true;
            const release = this.pauses.hold('modal-loading');
            const data: SkyWhiteModalData = { pauses: this.pauses, kind: 'menu', restart: this.restart };
            void UIManager.Instance.openUI('sky-menu', undefined, undefined, data)
                .catch(error => { if (!this.disposed) { console.error('[SKY-GAME] modal load failed', error); this.showToast('窗口加载失败，请重试'); } })
                .finally(() => { release(); opening = false; });
        };
        node.on(Button.EventType.CLICK, click);
        this.scope.add(() => {if((typeof isValid==='function'?isValid(node,true):node.isValid!==false))node.off(Button.EventType.CLICK, click);if(button.node&&(typeof isValid==='function'?isValid(button,true):button.isValid!==false))button.interactable = false; });
    }
    render(snapshot: GameSnapshot, _lastTouchMs: number | null): void {
        this.level.string = '第' + (snapshot.levelNumber??snapshot.levelId) + '关';
        const seconds=snapshot.remainingSeconds??360;this.clock.string=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
        this.remaining.string = String(snapshot.board.reduce((n, block) => n + block.definition.cards.length, 0));
        this.phase.string = snapshot.stalled ? '暂无可行动作' : snapshot.phase === 'Tenpai' ? '听牌 · 请选择将牌' : '';
        this.meldCount.string = snapshot.melds.length + '/4';
        this.bufferCount.string = snapshot.occupiedSlots + '/7';
    }
    renderBuffer(snapshot: GameSnapshot): void {
        this.blocks.forEach((block, i) => {
            const entry = snapshot.buffer[i]; block.node.active = !!entry;
            if (!entry) { block.tiles.forEach(t=>t.clear()); return; }
            const width = 96 + (entry.slotCount - 1) * 104;
            block.node.getComponent(UITransform)!.setContentSize(width, 110);
            const squeeze=Math.min(1,7/Math.max(7,snapshot.occupiedSlots));block.node.setScale(squeeze,1,1);
            block.node.setPosition((47.5+(entry.startSlot+(entry.slotCount-1)/2-(Math.max(7,snapshot.occupiedSlots)-1)/2)*104*squeeze), -40, 0);
            block.tiles.forEach((view,n)=>{
                view.setCard(entry.cards[n]??null,this.faces!,86,104);
                view.node.setPosition(entry.slotCount===1?0:(n-.5)*104,0,0);
            });
            block.labels.forEach((view, n) => {
                const card = entry.cards[n]; view.node.active = !!card;
                if (!card) return;
                view.string = cardText(card); view.color = cardColor(card);
                view.node.setPosition(entry.slotCount === 1 ? 0 : (n - 0.5) * 104, 0, 0);
            });
        });
    }
    renderMeld(snapshot: GameSnapshot): void {
        this.melds.forEach((panel, i) => {
            const meld = snapshot.melds[i]; panel.index.node.active = !meld;
            const paper = panel.node.getChildByName('IndexPaper');
            if (paper) paper.active = !meld;
            panel.tiles.forEach((view,n)=>{
                const count=meld?.cards.length??3,step=count===4?36:44;
                view.setCard(meld?.cards[n]??null,this.faces!,count===4?33:40,count===4?54:62);
                view.node.setPosition((n-(count-1)/2)*step,0,0);
            });
            panel.labels.forEach((view, n) => {
                const card = meld?.cards[n]; view.node.active = !!card;
                if (!card || !meld) return;
                const step = meld.cards.length === 4 ? 36 : 42;
                view.string = cardText(card); view.color = cardColor(card);
                view.node.setPosition((n - (meld.cards.length - 1) / 2) * step, 0, 0);
            });
        });
    }
    /** 中文注释：落槽只挤压牌组，不改预制体框架尺寸；结束恢复单位缩放。 */
    meldLanding(index:number,progress:number):void{
        const slot=this.melds[index];if(!slot)return;
        const pulse=Math.sin(Math.PI*Math.min(1,Math.max(0,progress)))*Math.exp(-progress*2);
        for(const t of slot.tiles)if(t.node&&t.node.isValid!==false)t.node.setScale(1+.18*pulse,1-.15*pulse,1);
    }
    resetMeldLanding():void{for(let i=0;i<this.melds.length;i++)this.meldLanding(i,1);}

    setMetrics(_last: number | null, _p95: number): void { /* 中文注释：指标保留在采样器，不覆盖已验收HUD。 */ }
    showToast(message: string): void {
        if (this.disposed) return;
        if (this.toastTimer !== null) clearTimeout(this.toastTimer);
        this.toast.string = message; this.toast.node.active = true;
        this.toastTimer = setTimeout(() => { this.toastTimer = null; if (!this.disposed) this.toast.node.active = false; }, 1200);
    }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.toastTimer !== null) clearTimeout(this.toastTimer);
        // 先销毁使用资产的节点，再释放scope中的handle与监听。
        for (const item of [...this.blocks,...this.melds]) item.tiles.forEach(t=>t.clear());
        if (isValid(this.root, true)) { this.root.active = false; this.root.destroy(); }
        this.scope.dispose();
    }
}

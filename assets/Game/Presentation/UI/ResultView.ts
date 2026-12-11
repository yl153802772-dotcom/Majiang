/**
 * 终局覆盖弹层：阻断牌桌输入，显示胜负原因并提供重开。
 */

import { isValid, BlockInputEvents, Label, Node, Prefab, Sprite, UITransform, instantiate, view } from 'cc';
import { FunctionalPage } from '../../../FunctionalUI/FunctionalPage';
import type { FunctionalUIAction } from '../../../FunctionalUI/FunctionalPage';
import { ResManager } from '../../../Framework/Core/ResManager';
import type { ViewportService } from '../../../Framework/Core/ViewportService';
import { bindChallengeMascot } from '../../../ChallengeMascotMotion/ChallengeMascotMotion';
import type { ChallengeMascotPlayback } from '../../../ChallengeMascotMotion/ChallengeMascotMotion';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import { COLORS } from '../../Config/PresentationConfig';
import type { TableProjector } from '../TableProjector';
import {
    createGraphicsNode,
    createLabelNode,
    createTextButton,
    createUiNode,
    drawPanel,
    hexColor,
    placeAtDesign,
} from './HudView';

export class ResultView {
    private readonly root: Node;
    private readonly fallback: Node;
    private readonly shade: Node;
    private readonly shadeGraphics: ReturnType<typeof createGraphicsNode>;
    private unsubscribeViewport?: () => void;
    private successPage?: FunctionalPage;
    private acting = false;
    private disposed = false;
    private readonly panel: ReturnType<typeof createGraphicsNode>;
    private readonly mascot: Sprite;
    private readonly title: Label;
    private readonly detail: Label;
    private readonly stats: Label;
    private readonly action:ReturnType<typeof createTextButton>;
    private won=false;
    private mascotScope?: LifecycleScope;
    private player?: ChallengeMascotPlayback;
    private presentedSession?: string;
    private starReward: {sessionId:string;text:string}|null=null;

    constructor(parent: Node, private readonly projector: TableProjector, private readonly onRestart: () => void,
        private readonly onNext:()=>void=onRestart, private readonly viewport?: ViewportService) {
        this.root = createUiNode(parent, 'ResultView', 720, 1280);
        this.root.addComponent(BlockInputEvents);
        const shade = createGraphicsNode(this.root, 'ResultShade', 720, 1280);
        this.shade = shade.node;
        this.shadeGraphics = shade;
        this.shade.addComponent(BlockInputEvents);
        const shadeColor = hexColor('#13305A');
        shadeColor.a = 116;
        shade.fillColor = shadeColor;
        shade.rect(-360, -640, 720, 1280);
        shade.fill();
        shade.node.setPosition(0, 0, 0);

        this.fallback = createUiNode(this.root, 'FallbackResult', 720, 1280);
        this.panel = createGraphicsNode(this.fallback, 'ResultPanel', 560, 330);
        placeAtDesign(projector, this.panel.node, 360, 640);

        this.mascot = createUiNode(this.fallback, 'VictoryMascot', 260, 336).addComponent(Sprite);
        this.mascot.node.active = false;
        placeAtDesign(projector, this.mascot.node, 360, 609);

        this.title = createLabelNode(this.fallback, 'ResultTitle', '', 42, hexColor(COLORS.text), 500, 62);
        placeAtDesign(projector, this.title.node, 360, 552);
        this.detail = createLabelNode(this.fallback, 'ResultDetail', '', 20, hexColor(COLORS.textDim), 500, 34);
        placeAtDesign(projector, this.detail.node, 360, 632);
        this.stats = createLabelNode(this.fallback, 'ResultStats', '', 16, hexColor(COLORS.textDim), 500, 46);
        placeAtDesign(projector, this.stats.node, 360, 682);

        this.action=createTextButton(this.fallback, projector, 'ResultRestart', '重开', 360, 750, 150, 48,()=>this.continueRound());
        this.root.active = false;
        if (this.viewport) {
            this.unsubscribeViewport = this.viewport.subscribe(() => this.resizeShade());
            this.resizeShade();
        }
    }

    private resizeShade(): void {
        if (!this.viewport) return;
        const state = this.viewport.snapshot;
        const contentRoot = this.root.parent?.parent;
        const scale = contentRoot?.scale.x ?? state.ui.scale;
        // SHOW_ALL 的 visibleSize 可能仍是设计分辨率；遮罩必须使用实际物理窗口。
        const width = state.physicalWidth / view.getScaleX() / scale;
        const height = state.physicalHeight / view.getScaleY() / scale;
        const x = contentRoot ? -contentRoot.position.x / scale : 0;
        const y = contentRoot ? -contentRoot.position.y / scale : 0;
        this.shade.getComponent(UITransform)!.setContentSize(width, height);
        this.shade.setPosition(x, y, 0);
        this.shadeGraphics.clear();
        this.shadeGraphics.rect(-width / 2, -height / 2, width, height);
        this.shadeGraphics.fill();
    }

    show(snapshot: GameSnapshot): void {
        if (this.disposed || !snapshot.terminal || this.presentedSession === snapshot.sessionId) return;
        this.stopMascot();
        this.presentedSession = snapshot.sessionId;
        const won = snapshot.terminal.outcome === 'Won';this.won=won&&snapshot.levelId!=='888';this.action.label.string=this.won?'下一关':'重开';
        this.layout(won);
        this.title.string = won ? '通关' : '失败';
        this.title.color = hexColor(won ? COLORS.resultWin : COLORS.resultLost);
        this.detail.string = won ? '桌面与底槽已清空' : snapshot.terminal?.reason==='time-expired'?`${snapshot.roundSeconds/60}分钟已到，本局结束`
            : snapshot.terminal?.reason==='no-legal-moves'?'没有可消除的牌，本局结束':'底槽已满，本局失败';
        this.stats.string = `副牌 ${snapshot.melds.length}/4 · 占位 ${snapshot.occupiedSlots}/${snapshot.bufferCapacity} · 操作 ${snapshot.moveCount??snapshot.revision} 步`;
        this.shade.active = true;
        this.fallback.active = !won;
        this.root.active = true;
        this.root.setSiblingIndex(this.root.parent ? this.root.parent.children.length - 1 : 0);
        if (won) void this.showSuccess(snapshot);
    }

    setNormalStarReward(sessionId:string,text:string):void{
        this.starReward={sessionId,text};
        if(this.presentedSession===sessionId&&this.successPage)this.successPage.setText('Content/NextHint',text);
    }

    private layout(withMascot: boolean): void {
        drawPanel(this.panel, 560, withMascot ? 632 : 330, COLORS.panel, COLORS.panelEdge, 18);
        placeAtDesign(this.projector, this.title.node, 360, withMascot ? 386 : 552);
        placeAtDesign(this.projector, this.detail.node, 360, withMascot ? 800 : 632);
        placeAtDesign(this.projector, this.stats.node, 360, withMascot ? 841 : 682);
        placeAtDesign(this.projector, this.action.node, 360, withMascot ? 904 : 750);
    }

    /** 中文注释：成功与失败共享图集/面板样式，预制体只发按钮意图；规则仍由GameRoot推进。 */
    private async showSuccess(snapshot: GameSnapshot): Promise<void> {
        const scope = this.mascotScope = new LifecycleScope();
        try {
            const asset = await ResManager.Instance.acquire('Prefabs/Pages/SuccessPage', Prefab,
                { bundle: 'game-home', scope, timeoutMs: 15000 });
            scope.assertActive();
            const node = instantiate(asset.value);
            node.active = false;
            scope.add(() => {
                if (!isValid(node, true)) return;
                node.active = false;
                node.removeFromParent();
                node.destroy();
            });
            this.root.addChild(node);
            const page = node.getComponent(FunctionalPage);
            const hero = node.getChildByPath('Content/Hero')?.getComponent(Sprite);
            if (!page || !hero) throw new Error('SuccessPage bindings incomplete');
            this.successPage = page;
            for(const name of ['Btn_daily','DailyHint']){
                const daily=node.getChildByPath('Content/'+name);if(daily)daily.active=false;
            }
            const elapsed = snapshot.elapsedSeconds;
            const time = String(Math.floor(elapsed / 60)).padStart(2, '0') + ':' + String(elapsed % 60).padStart(2, '0');
            page.setText('Content/Encouragement', '第' + (snapshot.levelNumber ?? snapshot.levelId) + '关 · 麻将已全部消除');
            page.setText('Content/Stats', '用时 ' + time + '  ·  选牌 ' + snapshot.moveCount + ' 次');
            page.setText('Content/Btn_next/Label', this.won ? '下一关' : '再玩一次');
            page.setText('Content/NextHint', this.starReward?.sessionId===snapshot.sessionId?this.starReward.text:'再接再厉，挑战下一关');
            const click = (action: FunctionalUIAction): void => {
                if (scope.isActive && action.page === 'success' && action.action === 'next') this.continueRound();
            };
            node.on('ui-action', click);
            scope.add(() => { if (isValid(node, true)) node.off('ui-action', click); });
            // 预制体自带与失败页相同的全屏遮罩，不能叠两层变暗。
            this.shade.active = false;
            node.active = true;
            void bindChallengeMascot(hero, 'Won', scope, 260).then(player => {
                if (scope.isActive) this.player = player;
            }).catch(error => {
                // 图集加载失败保留预制体内的微笑祥云，按钮始终可用。
                if (scope.isActive) console.warn('[ResultView] victory animation unavailable', error);
            });
        } catch (error) {
            if (!scope.isActive) return;
            this.stopMascot();
            this.shade.active = this.fallback.active = true;
            this.layout(false);
            console.warn('[ResultView] success page unavailable; using fallback', error);
        }
    }

    private continueRound(): void {
        if (this.disposed || this.acting || !this.presentedSession) return;
        this.acting = true;
        const page = this.successPage;
        try {
            page?.setButtonEnabled('Content/Btn_next', false);
            if (this.won) this.onNext();
            else this.onRestart();
        } finally {
            this.acting = false;
            // 下一关失败时保留按钮供重试；成功则旧页面已随hide回收。
            if (page && this.successPage === page && isValid(page, true)) page.setButtonEnabled('Content/Btn_next', true);
        }
    }

    update(dt: number): void {
        this.player?.tick(dt);
    }

    private stopMascot(): void {
        this.player = undefined;
        this.successPage = undefined;
        const scope = this.mascotScope;
        this.mascotScope = undefined;
        scope?.dispose();
        if (isValid(this.mascot?.node, true)) this.mascot.node.active = false;
    }

    hide(): void {
        if (!this.presentedSession) return;
        this.presentedSession = undefined;
        this.starReward=null;
        this.stopMascot();
        this.root.active = false;
    }

    get node(): Node {
        return this.root;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.unsubscribeViewport?.();
        this.unsubscribeViewport = undefined;
        this.stopMascot();
        if (isValid(this.root, true)) this.root.destroy();
    }
}

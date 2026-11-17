/**
 * 终局覆盖弹层：阻断牌桌输入，显示胜负原因并提供重开。
 */

import { isValid, BlockInputEvents, Label, Node, Sprite } from 'cc';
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

    constructor(parent: Node, private readonly projector: TableProjector, onRestart: () => void,onNext:()=>void=onRestart) {
        this.root = createUiNode(parent, 'ResultView', 720, 1280);
        this.root.addComponent(BlockInputEvents);
        const shade = createGraphicsNode(this.root, 'ResultShade', 720, 1280);
        const shadeColor = hexColor(COLORS.background);
        shadeColor.a = 224;
        shade.fillColor = shadeColor;
        shade.rect(-360, -640, 720, 1280);
        shade.fill();
        shade.node.setPosition(0, 0, 0);

        this.panel = createGraphicsNode(this.root, 'ResultPanel', 560, 330);
        placeAtDesign(projector, this.panel.node, 360, 640);

        this.mascot = createUiNode(this.root, 'VictoryMascot', 260, 336).addComponent(Sprite);
        this.mascot.node.active = false;
        placeAtDesign(projector, this.mascot.node, 360, 609);

        this.title = createLabelNode(this.root, 'ResultTitle', '', 42, hexColor(COLORS.text), 500, 62);
        placeAtDesign(projector, this.title.node, 360, 552);
        this.detail = createLabelNode(this.root, 'ResultDetail', '', 20, hexColor(COLORS.textDim), 500, 34);
        placeAtDesign(projector, this.detail.node, 360, 632);
        this.stats = createLabelNode(this.root, 'ResultStats', '', 16, hexColor(COLORS.textDim), 500, 46);
        placeAtDesign(projector, this.stats.node, 360, 682);

        this.action=createTextButton(this.root, projector, 'ResultRestart', '重开', 360, 750, 150, 48,()=>this.won?onNext():onRestart());
        this.root.active = false;
    }

    show(snapshot: GameSnapshot): void {
        if (!snapshot.terminal || this.presentedSession === snapshot.sessionId) return;
        this.stopMascot();
        this.presentedSession = snapshot.sessionId;
        const won = snapshot.terminal.outcome === 'Won';this.won=won&&snapshot.levelId!=='888';this.action.label.string=this.won?'下一关':'重开';
        this.layout(won);
        this.title.string = won ? '通关' : '失败';
        this.title.color = hexColor(won ? COLORS.resultWin : COLORS.resultLost);
        this.detail.string = won ? '桌面与底槽已清空' : snapshot.terminal?.reason==='time-expired'?'六分钟已到，本局结束':'底槽稳定满七格，立即失败';
        this.stats.string = `副牌 ${snapshot.melds.length}/4 · 占位 ${snapshot.occupiedSlots}/7 · 操作 ${snapshot.moveCount??snapshot.revision} 步`;
        this.root.active = true;
        this.root.setSiblingIndex(this.root.parent ? this.root.parent.children.length - 1 : 0);
        if (won) this.playVictory();
    }

    private layout(withMascot: boolean): void {
        drawPanel(this.panel, 560, withMascot ? 632 : 330, COLORS.panel, COLORS.panelEdge, 18);
        placeAtDesign(this.projector, this.title.node, 360, withMascot ? 386 : 552);
        placeAtDesign(this.projector, this.detail.node, 360, withMascot ? 800 : 632);
        placeAtDesign(this.projector, this.stats.node, 360, withMascot ? 841 : 682);
        placeAtDesign(this.projector, this.action.node, 360, withMascot ? 904 : 750);
    }

    private playVictory(): void {
        const scope = this.mascotScope = new LifecycleScope();
        void bindChallengeMascot(this.mascot, 'Won', scope, 260).then(player => {
            if (!scope.isActive) return;
            this.player = player;
            this.mascot.node.active = true;
        }).catch(error => {
            if (!scope.isActive) return;
            this.layout(false);
            console.warn('[ResultView] victory illustration unavailable', error);
        });
    }

    update(dt: number): void {
        this.player?.tick(dt);
    }

    private stopMascot(): void {
        this.player = undefined;
        const scope = this.mascotScope;
        this.mascotScope = undefined;
        scope?.dispose();
        if (isValid(this.mascot?.node, true)) this.mascot.node.active = false;
    }

    hide(): void {
        if (!this.presentedSession) return;
        this.presentedSession = undefined;
        this.stopMascot();
        this.root.active = false;
    }

    get node(): Node {
        return this.root;
    }

    dispose(): void {
        this.stopMascot();
        if (isValid(this.root, true)) this.root.destroy();
    }
}

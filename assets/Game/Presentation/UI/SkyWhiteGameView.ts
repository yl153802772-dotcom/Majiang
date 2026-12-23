import { Button, Graphics, Label, Node, Sprite, UITransform, Vec3, isValid } from 'cc';
import type { SpriteAtlas } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { PauseController } from '../../../Framework/Kernel/PauseController';
import { UIManager, UILayer } from '../../../Framework/Core/UIManager';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import type { BlockID } from '../../Domain/BlockTypes';
import type { BoardTool } from '../../Domain/BoardTools';
import { ARENA_COMBO_WINDOW_MS } from '../../Domain/ArenaScoring';
import { resolveFlowerSkin } from '../../Domain/SpecialTileSkin';
import type { EquippedBlessingSkin, FlowerSkinSet } from '../../Domain/SpecialTileSkin';
import type { TableProjector } from '../TableProjector';
import { cardColor, cardText, createLabelNode, createUiNode, drawPanel, hexColor, placeAtDesign } from './HudView';
import type { SkyWhiteModalData } from './SkyWhiteModal';
import { SkyWhiteFooterBindings } from './SkyWhiteFooterBindings';
import { SkyWhiteMeldSlotBindings } from './SkyWhiteMeldSlotBindings';
import { HudTileFaces } from './MahjongUiTile';
import type { MahjongUiTile } from './MahjongUiTile';
import type { MahjongArt } from '../Table3D/MahjongModels';
// 中文注释：必须加载类注册，Prefab只保存该组件；不创建另一套UI管理器。
import './SkyWhiteModal';

export const SKY_BOARD = { x: 16, y: 156, width: 612, height: 824 } as const;
export const SKY_BUFFER = { firstX: 360 - 271 * 720 / 941, step: 91 * 720 / 941, y: 1167.95, width: 64, height: 82 } as const;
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

/** 基础HUD绑定Main场景字段；新增积分与连击节点由本owner创建、更新和释放。 */
export class SkyWhiteGameView {
    private walletStars = 0;
    private arenaMode = false;
    private arenaTargetScore: number | null = null;
    private equippedBlessing: EquippedBlessingSkin = null;
    private dailyToolRemaining: GameSnapshot['dailyToolRemaining'];
    setStarBalance(stars: number): void {
        this.walletStars = stars;
        const text = String(stars);
        if (!this.disposed && text !== this.lastStarText) {
            this.lastStarText = text;
            this.starValue.string = text;
        }
    }
    setArenaTargetScore(targetScore: number | null): void {
        const normalized = typeof targetScore === 'number' && Number.isSafeInteger(targetScore) && targetScore >= 0 ? targetScore : null;
        if (this.arenaTargetScore === normalized) return;
        this.arenaTargetScore = normalized;
        this.lastTargetBarActive = null;
        this.lastTargetBarText = '';
        this.lastTargetBarWidth = -1;
        this.lastTargetBarColor = '';
        if (!this.disposed) this.updateArenaTargetBar(this.lastArenaScore >= 0 ? this.lastArenaScore : 0);
    }
    private readonly scope = new LifecycleScope();
    private readonly root: Node;
    private readonly remaining: Label;
    private readonly clock:Label;
    private readonly starValue: Label;
    private readonly level: Label;
    private readonly phase: Label;
    private readonly toast: Label;
    private readonly comboRoot:Node;
    private readonly comboLabel:Label;
    private readonly comboFill:Graphics;
    private lastComboWidth = -1;
    private lastBoardRef: GameSnapshot['board'] | null = null;
    private lastMode: GameSnapshot['mode'] | null = null;
    private lastDailyToolRemaining: GameSnapshot['dailyToolRemaining'];
    private toolBadgesInitialized = false;
    private lastLevelText = '';
    private lastStarText = '0';
    private lastArenaActive: boolean | null = null;
    private lastArenaScore = -1;
    private lastTargetBarActive: boolean | null = null;
    private lastTargetBarText = '';
    private lastTargetBarWidth = -1;
    private lastTargetBarColor = '';
    private lastShowCombo: boolean | null = null;
    private lastComboCount = -1;
    private lastClockSeconds = -1;
    private lastRemainingText = '';
    private lastPhaseText = '';
    private lastMeldText = '';
    private lastBufferText = '';
    private lastSlotCapacity = -1;
    private lastTerminal: boolean | null = null;
    private lastFlowerSkinSession = '';
    private readonly arenaScorePlate:Node;
    private readonly arenaScoreValue:Label;
    private readonly arenaTargetBar:Node;
    private readonly arenaTargetLabel:Label;
    private readonly arenaTargetFill:Graphics;
    private readonly bufferCount: Label;
    private readonly meldCount: Label;
    private readonly blocks: Array<{ node: Node; labels: Label[]; tiles: MahjongUiTile[] }> = [];
    private readonly melds: Array<{ node: Node; labels: Label[]; tiles: MahjongUiTile[]; index: Node; paper: Node | null }> = [];
    private readonly faces: HudTileFaces | null;
    private readonly slotLocks: {node: Node; button: Button}[] = [];
    private readonly toolBadges: Array<{tool:BoardTool;video:Node;arena:Node;arenaText:Label;global:Node;globalText:Label}> = [];
    private lastBufferSnapshot: GameSnapshot | null = null;
    private lastMeldSnapshot: GameSnapshot | null = null;
    private disposed = false;
    private toastTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(parent: Node, private readonly hud: Node, private readonly projector: TableProjector,
        private readonly pauses: PauseController, private readonly restart: () => void, art?: MahjongArt,
        private readonly pages?: { rules: () => void; huRules: () => void; pause: () => void; expandBuffer: () => void; tool: (tool:BoardTool) => void;
            toolStock:(tool:BoardTool)=>{expiring?:number;arena:number;global:number} }) {
        this.root = createUiNode(parent, 'GameHudMessages', 720, 1280);
        this.faces = null;
        try {
            if (art) {
                this.faces = new HudTileFaces(art.faces, !!art.variants,
                    art.uiStyle !== 'legacy38' && art.faceStyle === 'delivered42', art.faceRects, art.uiCards, art.specialTiles);
                this.scope.add(() => this.faces!.dispose());
            }
            this.remaining = label(hud, 'TopHud/Remaining_Value');
            this.level = label(hud, 'TopHud/Level_Text');
            // 倒计时、星星钱包和擂台积分分别绑定各自数据，不共用数值字段。
            this.clock=label(hud, 'TopHud/Clock_Value');this.clock.string = '06:00';
            this.starValue = label(hud, 'TopHud/Star_Value');
            this.starValue.string = '0';
            this.starValue.overflow = Label.Overflow.SHRINK;
            this.arenaScorePlate=createUiNode(child(hud,'TopHud'),'ArenaScorePlate',248,44);
            this.arenaScorePlate.setPosition(0,-48,0);
            if (!this.applyStaticArt(this.arenaScorePlate, 'arena_score_face')) {
                drawPanel(this.arenaScorePlate.addComponent(Graphics),248,44,'#F5FBFF','#8FCDF1',22);
                const accent=createUiNode(this.arenaScorePlate,'GoldRim',236,34);
                const rim=accent.addComponent(Graphics);rim.strokeColor=hexColor('#E6C987');rim.lineWidth=1;rim.roundRect(-118,-17,236,34,17);rim.stroke();
                createLabelNode(this.arenaScorePlate,'ArenaScoreTitle','本局积分',18,hexColor('#214C80'),100,36).node.setPosition(-54,0,0);
            }
            this.arenaScoreValue=createLabelNode(this.arenaScorePlate,'ArenaScoreValue','0',26,hexColor('#B7802F'),106,38);
            this.arenaScoreValue.node.setPosition(54,0,0);this.arenaScoreValue.isBold=true;
            this.arenaScorePlate.active=false;
            this.scope.add(()=>{if(isValid(this.arenaScorePlate,true)){this.arenaScorePlate.active=false;this.arenaScorePlate.removeFromParent();this.arenaScorePlate.destroy();}});
            this.arenaTargetBar=createUiNode(child(hud,'TopHud'),'ArenaTargetBar',276,34);
            this.arenaTargetBar.setPosition(0,-89,0);
            drawPanel(this.arenaTargetBar.addComponent(Graphics),276,34,'#F3FAFF','#8FCDF1',15);
            this.arenaTargetLabel=createLabelNode(this.arenaTargetBar,'ArenaTargetLabel','',15,hexColor('#1F4A78'),256,20);
            this.arenaTargetLabel.node.setPosition(0,6,0);
            this.arenaTargetLabel.overflow=Label.Overflow.SHRINK;
            this.arenaTargetLabel.isBold=true;
            const targetTrack=createUiNode(this.arenaTargetBar,'ArenaTargetTrack',248,8);
            targetTrack.setPosition(0,-9,0);
            drawPanel(targetTrack.addComponent(Graphics),248,8,'#D7EBF7','#B6DCF2',4);
            const targetFillNode=createUiNode(this.arenaTargetBar,'ArenaTargetFill',244,6);
            targetFillNode.setPosition(0,-9,0);
            this.arenaTargetFill=targetFillNode.addComponent(Graphics);
            this.arenaTargetBar.active=false;
            this.scope.add(()=>{if(isValid(this.arenaTargetBar,true)){this.arenaTargetBar.active=false;this.arenaTargetBar.removeFromParent();this.arenaTargetBar.destroy();}});
            const native = child(hud, 'FooterExactReference/OriginalImageMapping/FooterExactNative');
            const bindings = native.getComponent(SkyWhiteFooterBindings);
            if (!bindings?.meldCount || !bindings.bufferCount || bindings.meldSlots.length !== 4
                || bindings.bufferBlocks.length !== 8 || (art ? bindings.firstTiles.length !== 8 || bindings.secondTiles.length !== 8 : bindings.firstCards.length !== 8 || bindings.secondCards.length !== 8))
                throw new Error('Footer prefab bindings incomplete');
            this.meldCount = bindings.meldCount;
            this.bufferCount = bindings.bufferCount;
            if (bindings.addButton) {
                const button=bindings.addButton,node=button.node,sprite=node.getComponent(Sprite),wasEnabled=sprite?.enabled;
                if(sprite)sprite.enabled=false;
                const face=createUiNode(node,'HuHelpFace',78,78);
                if (!this.applyStaticArt(face, 'help_face')) {
                    drawPanel(face.addComponent(Graphics),78,78,'#2F99EC','#D8F4FF',39);
                    createLabelNode(face,'Question','?',50,hexColor('#FFFFFF'),72,72);
                }
                button.interactable=!!pages;
                const click=():void=>{if(!this.disposed)pages?.huRules();};
                node.on(Button.EventType.CLICK,click);
                this.scope.add(()=>{if(!isValid(node,true))return;node.off(Button.EventType.CLICK,click);
                    button.interactable=false;if(sprite&&isValid(sprite,true))sprite.enabled=wasEnabled??true;
                    if(isValid(face,true)){face.removeFromParent();face.destroy();}});
            }
            for (const name of ['magnet', 'remove', 'shuffle', 'flip'] as const) {
                const node = child(hud, 'ToolRail/' + name), button = node.getComponent(Button);
                if (!button) continue;
                button.interactable = !!pages;
                if (!pages) continue;
                const video=createUiNode(node,'VideoBadge',32,32);video.setPosition(21,29,0);
                if (!this.applyStaticArt(video, 'video_badge')) {
                    drawPanel(video.addComponent(Graphics),32,32,'#2588D8','#FCE9AB',16);
                    createLabelNode(video,'Play','▶',17,hexColor('#FFFFFF'),27,25);
                }
                const arena=createUiNode(node,'ArenaStockBadge',42,26);arena.setPosition(17,29,0);
                drawPanel(arena.addComponent(Graphics),42,26,'#FFF4D1','#D9A955',13);
                const arenaText=createLabelNode(arena,'ArenaStockCount','',17,hexColor('#174C83'),38,25);
                const global=createUiNode(node,'GlobalStockBadge',42,25);global.setPosition(-17,-13,0);
                drawPanel(global.addComponent(Graphics),42,25,'#E7F6FF','#7BBBEF',12);
                const globalText=createLabelNode(global,'GlobalStockCount','',16,hexColor('#174C83'),39,24);
                this.toolBadges.push({tool:name,video,arena,arenaText,global,globalText});
                const click = (): void => { if (!this.disposed) pages.tool(name); };
                node.on(Button.EventType.CLICK, click);
                this.scope.add(() => {
                    if (!isValid(node, true)) return;
                    node.off(Button.EventType.CLICK, click);
                    button.interactable = false;
                    for(const badge of [video,arena,global])if(isValid(badge,true)){badge.removeFromParent();badge.destroy();}
                });
            }
            for (let i = 0; i < 8; i++) this.blocks.push({ node: bindings.bufferBlocks[i],
                labels: art ? [] : [bindings.firstCards[i], bindings.secondCards[i]], tiles:art ? [bindings.firstTiles[i],bindings.secondTiles[i]] : [] });
            for (let index = 6; index < 8; index++) {
                const node = createUiNode(native, 'Btn_unlock_slot' + (index + 1), 86, 112);
                this.scope.add(() => {
                    if (!isValid(node, true)) return;
                    node.active = false; node.removeFromParent(); node.destroy();
                });
                node.setPosition(47.5 + (index - 3.5) * 91, -40, 0);
                if (!this.applyStaticArt(node, 'unlock_face')) {
                    drawPanel(node.addComponent(Graphics), 86, 112, '#B5D9F1', '#EDF9FF', 15);
                    createLabelNode(node, 'Label', '▶\n解锁', 23, hexColor('#174C83'), 82, 100);
                }
                const button = node.addComponent(Button);
                button.transition = Button.Transition.NONE;
                node.on(Button.EventType.CLICK, () => pages?.expandBuffer());
                this.slotLocks.push({ node, button });
            }
            for (const node of bindings.meldSlots) {
                const slot = node.getComponent(SkyWhiteMeldSlotBindings);
                if (!slot || (art ? slot.tiles.length !== 4 : slot.cards.length !== 4)) throw new Error('Meld slot prefab bindings incomplete');
                const index = slot.index?.node ?? child(node, 'Index');
                const paper = slot.index ? node.getChildByName('IndexPaper') : null;
                this.melds.push({ node, index, paper, labels: art ? [] : slot.cards, tiles:art ? slot.tiles : [] });
            }
            this.phase = this.text('Phase', '', 315, 966, 20, 600, 30);
            this.toast = this.text('Toast', '', 325, 192, 22, 600, 40);
            this.toast.node.active = false;
            this.comboRoot=createUiNode(this.root,'ArenaCombo',210,92);placeAtDesign(projector,this.comboRoot,126,255);
            this.comboLabel=createLabelNode(this.comboRoot,'ArenaComboLabel','',38,hexColor('#FFFFFF'),210,62);
            this.comboLabel.node.setPosition(0,15,0);this.comboLabel.overflow=Label.Overflow.SHRINK;
            this.comboLabel.enableOutline=true;this.comboLabel.outlineColor=hexColor('#168F9A');this.comboLabel.outlineWidth=3;
            const back=createUiNode(this.comboRoot,'ArenaComboTrack',182,12);back.setPosition(0,-29,0);
            drawPanel(back.addComponent(Graphics),182,12,'#568A9D','#D5FAFF',6);
            const fill=createUiNode(this.comboRoot,'ArenaComboFill',176,8);fill.setPosition(0,-29,0);
            this.comboFill=fill.addComponent(Graphics);this.comboRoot.active=false;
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
    bindUiCards(atlas: SpriteAtlas): void {
        this.faces?.bindCompleteAtlas(atlas);
    }
    setTileBackSkin(tileBackId: string | null): void {
        if (!this.faces) return;
        const before = this.faces.getTileBackSkin();
        this.faces.setTileBackSkin(tileBackId);
        if (this.disposed || this.faces.getTileBackSkin() === before) return;
        if (this.lastBufferSnapshot) this.renderBuffer(this.lastBufferSnapshot);
        if (this.lastMeldSnapshot) this.renderMeld(this.lastMeldSnapshot);
    }
    setSpecialTiles(atlas: SpriteAtlas | null, equippedBlessing?: EquippedBlessingSkin): void {
        if (equippedBlessing !== undefined) this.equippedBlessing = equippedBlessing;
        if (!atlas) {
            for (const item of [...this.blocks, ...this.melds]) item.tiles.forEach(t => t.clear());
        }
        this.faces?.setSpecialTiles(atlas);
        this.lastFlowerSkinSession = '';
    }
    setEquippedBlessing(equippedBlessing: EquippedBlessingSkin): void {
        if (this.equippedBlessing === equippedBlessing) return;
        this.equippedBlessing = equippedBlessing;
        this.lastFlowerSkinSession = '';
    }
    currentFlowerSkin(): FlowerSkinSet {
        return this.faces?.getFlowerSkin() ?? 'flowers';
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
        if (this.faces && snapshot.sessionId !== this.lastFlowerSkinSession) {
            this.lastFlowerSkinSession = snapshot.sessionId;
            this.faces.setFlowerSkin(resolveFlowerSkin(snapshot.generation?.tileCount ?? snapshot.audit.totalTileCount, snapshot.generation?.seed ?? 0, this.equippedBlessing));
        }
        const mode = snapshot.mode;
        this.arenaMode = mode === 'arena';
        this.dailyToolRemaining = snapshot.dailyToolRemaining;
        if (!this.toolBadgesInitialized || mode !== this.lastMode || snapshot.dailyToolRemaining !== this.lastDailyToolRemaining) {
            this.toolBadgesInitialized = true;
            this.lastMode = mode;
            this.lastDailyToolRemaining = snapshot.dailyToolRemaining;
            this.refreshToolBadges();
        }
        const dailyLabel = mode === 'daily'
            ? (snapshot.generation?.tileCount === 72 ? '每日·热身'
                : snapshot.generation?.tileCount === 132 ? '每日·进阶'
                : snapshot.generation?.tileCount === 190 ? '每日·决胜' : '每日挑战')
            : '';
        const levelText = this.arenaMode ? '擂台赛' : mode === 'daily' ? dailyLabel : '第' + (snapshot.levelNumber ?? snapshot.levelId) + '关';
        if (levelText !== this.lastLevelText) {
            this.lastLevelText = levelText;
            this.level.string = levelText;
        }
        const starText = String(this.walletStars);
        if (starText !== this.lastStarText) {
            this.lastStarText = starText;
            this.starValue.string = starText;
        }
        if (this.arenaMode !== this.lastArenaActive) {
            this.lastArenaActive = this.arenaMode;
            this.arenaScorePlate.active = this.arenaMode;
        }
        const arenaScore = snapshot.arenaScore?.totalPoints ?? 0;
        if (arenaScore !== this.lastArenaScore) {
            this.lastArenaScore = arenaScore;
            this.arenaScoreValue.string = String(arenaScore);
        }
        this.updateArenaTargetBar(arenaScore);
        const score = snapshot.arenaScore;
        const showCombo = this.arenaMode && !!score && score.comboCount > 0 && score.comboRemainingMs > 0 && !snapshot.terminal;
        if (showCombo !== this.lastShowCombo) {
            this.lastShowCombo = showCombo;
            this.comboRoot.active = showCombo;
        }
        if (showCombo && score) {
            if (score.comboCount !== this.lastComboCount) {
                this.lastComboCount = score.comboCount;
                this.comboLabel.string = score.comboCount + ' 连击';
            }
            const width = Math.round(176 * Math.min(1, Math.max(0, score.comboRemainingMs / ARENA_COMBO_WINDOW_MS)));
            if (width !== this.lastComboWidth) {
                this.lastComboWidth = width;
                this.comboFill.clear();
                if (width > 0) { this.comboFill.fillColor = hexColor('#69F0BB'); this.comboFill.roundRect(-88, -4, width, 8, Math.min(4, width / 2)); this.comboFill.fill(); }
            }
        } else if (this.lastComboWidth !== -1) {
            this.lastComboWidth = -1;
            this.lastComboCount = -1;
        }
        const seconds = snapshot.remainingSeconds ?? 360;
        if (seconds !== this.lastClockSeconds) {
            this.lastClockSeconds = seconds;
            this.clock.string = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
        }
        if (snapshot.board !== this.lastBoardRef) {
            this.lastBoardRef = snapshot.board;
            let remainingCards = 0;
            for (const block of snapshot.board) remainingCards += block.definition.cards.length;
            const remainingText = String(remainingCards);
            if (remainingText !== this.lastRemainingText) {
                this.lastRemainingText = remainingText;
                this.remaining.string = remainingText;
            }
        }
        let phaseText = snapshot.stalled ? '暂无可行动作'
            : snapshot.deferredWinningPair ? '将牌暂缓 · 请先消除其他组合'
            : snapshot.phase === 'Tenpai' ? '听牌 · 请选择将牌' : '';
        if (snapshot.generation?.tutorial && !snapshot.terminal) {
            phaseText = snapshot.phase === 'Tenpai' ? '四副已齐！选两张8筒作将，完成胡牌'
                : snapshot.melds.length === 0 ? '教学：单牌＋联牌组成吃或碰，先凑齐四副'
                : '已凑' + snapshot.melds.length + '/4副 · 吃和碰都可以隔位';
        }
        if (phaseText !== this.lastPhaseText) {
            this.lastPhaseText = phaseText;
            this.phase.string = phaseText;
        }
        const meldText = snapshot.melds.length + '/4';
        if (meldText !== this.lastMeldText) {
            this.lastMeldText = meldText;
            this.meldCount.string = meldText;
        }
        const bufferText = snapshot.occupiedSlots + '/' + snapshot.bufferCapacity;
        if (bufferText !== this.lastBufferText) {
            this.lastBufferText = bufferText;
            this.bufferCount.string = bufferText;
        }
        const terminal = !!snapshot.terminal;
        if (snapshot.bufferCapacity !== this.lastSlotCapacity || terminal !== this.lastTerminal) {
            this.lastSlotCapacity = snapshot.bufferCapacity;
            this.lastTerminal = terminal;
            this.slotLocks.forEach((lock, i) => {
                lock.node.active = snapshot.bufferCapacity <= i + 6;
                lock.button.interactable = !!this.pages && !terminal && snapshot.bufferCapacity === i + 6;
            });
        }
    }
    private updateArenaTargetBar(currentScore: number): void {
        const show = this.arenaMode && this.arenaTargetScore !== null;
        if (show !== this.lastTargetBarActive) {
            this.lastTargetBarActive = show;
            this.arenaTargetBar.active = show;
        }
        if (!show || this.arenaTargetScore === null) return;
        const target = this.arenaTargetScore;
        const needed = Math.max(0, target + 1 - currentScore);
        const overtaken = needed === 0;
        const text = overtaken ? '已反超擂主 · +' + (currentScore - target) : '目标 ' + target + ' · 差' + needed + '分反超';
        if (text !== this.lastTargetBarText) {
            this.lastTargetBarText = text;
            this.arenaTargetLabel.string = text;
            this.arenaTargetLabel.color = hexColor(overtaken ? '#1C7C4B' : '#1F4A78');
        }
        const ratio = Math.min(1, Math.max(0, currentScore / (target + 1)));
        const width = currentScore > 0 ? Math.max(6, Math.round(244 * ratio)) : 0;
        const colorHex = overtaken ? '#3CC983' : ratio >= 0.75 ? '#F5A623' : '#3FA8F5';
        if (width !== this.lastTargetBarWidth || colorHex !== this.lastTargetBarColor) {
            this.lastTargetBarWidth = width;
            this.lastTargetBarColor = colorHex;
            this.arenaTargetFill.clear();
            if (width > 0) {
                this.arenaTargetFill.fillColor = hexColor(colorHex);
                this.arenaTargetFill.roundRect(-122, -3, width, 6, Math.min(3, width / 2));
                this.arenaTargetFill.fill();
            }
        }
    }
    private applyStaticArt(node: Node, name: string): boolean {
        const frame = this.hud.getChildByPath('StaticHudArt/' + name)?.getComponent(Sprite)?.spriteFrame;
        if (!frame) return false;
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        sprite.spriteFrame = frame;
        return true;
    }

    refreshToolBadges():void {
        if(this.disposed)return;
        for(const badge of this.toolBadges){
            const stock=this.pages?.toolStock(badge.tool)??{expiring:0,arena:0,global:0};
            const expiring=stock.expiring??0;
            const remaining = this.dailyToolRemaining?.[badge.tool];
            if (remaining !== undefined) {
                const showExpiring = remaining > 0 && expiring > 0;
                if (badge.arena.active !== showExpiring) badge.arena.active = showExpiring;
                const nextExpiring = '限' + expiring;
                if (showExpiring && badge.arenaText.string !== nextExpiring) badge.arenaText.string = nextExpiring;
                if (!badge.global.active) badge.global.active = true;
                const nextGlobal = String(remaining);
                if (badge.globalText.string !== nextGlobal) badge.globalText.string = nextGlobal;
                const showVideo = remaining > 0 && !showExpiring;
                if (badge.video.active !== showVideo) badge.video.active = showVideo;
                continue;
            }
            const arena=this.arenaMode?stock.arena:0;
            const showTopBadge = expiring > 0 || arena > 0;
            if (badge.arena.active !== showTopBadge) badge.arena.active = showTopBadge;
            const nextTop = expiring > 0 ? '限' + expiring : '擂' + arena;
            if (showTopBadge && badge.arenaText.string !== nextTop) badge.arenaText.string = nextTop;
            const showGlobal = stock.global > 0;
            if (badge.global.active !== showGlobal) badge.global.active = showGlobal;
            const nextGlobal = '通' + stock.global;
            if (showGlobal && badge.globalText.string !== nextGlobal) badge.globalText.string = nextGlobal;
            const showVideo = expiring + arena + stock.global === 0;
            if (badge.video.active !== showVideo) badge.video.active = showVideo;
        }
    }
    renderBuffer(snapshot: GameSnapshot): void {
        this.lastBufferSnapshot = snapshot;
        this.blocks.forEach((block, i) => {
            const entry = snapshot.buffer[i]; block.node.active = !!entry;
            if (!entry) { block.tiles.forEach(t=>t.clear()); return; }
            const width = 96 + (entry.slotCount - 1) * 104;
            block.node.getComponent(UITransform)!.setContentSize(width, 110);
            block.node.setScale(91 / 104,1,1);
            block.node.setPosition(47.5+(entry.startSlot+(entry.slotCount-1)/2-3.5)*91, -40, 0);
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
        this.lastMeldSnapshot = snapshot;
        this.melds.forEach((panel, i) => {
            const meld = snapshot.melds[i]; panel.index.active = !meld;
            if (panel.paper) panel.paper.active = !meld;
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

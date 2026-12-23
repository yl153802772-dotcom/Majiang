/**
 * 场景级游戏根：唯一订阅快照/事件，驱动 3D 牌桌、2D UI、输入和短命效果。
 * 重开只重建 Round 表现，不重建 GameSession 或 App。
 */

import { PILE_PLAY_AREA } from '../Domain/MahjongGeometry';
import { FAN_RULES } from '../Domain/GameState';
import type { Fan } from '../Domain/GameState';
import { AudioClip, isValid, BlockInputEvents, Camera, Color, Graphics, Layers, Node, SpriteAtlas, Texture2D, UITransform, screen, sys, view, game } from 'cc';
import { resolveFlowerSkin } from '../Domain/SpecialTileSkin';
import type { EquippedBlessingSkin } from '../Domain/SpecialTileSkin';
import { ResManager } from '../../Framework/Core/ResManager';
import { LifecycleScope } from '../../Framework/Kernel/LifecycleScope';
import type { ViewportService } from '../../Framework/Core/ViewportService';
import type { PauseController } from '../../Framework/Kernel/PauseController';
import type { AcceptedCommand, CommandResult, GameSession } from '../Application/GameSession';
import type { GameSnapshot } from '../Application/GameSnapshot';
import type { RejectReason } from '../Application/GameCommand';
import type { BlockID } from '../Domain/BlockTypes';
import type { BoardTool } from '../Domain/BoardTools';
import { DESIGN_SIZE, TIMING } from '../Config/PresentationConfig';
import { TableProjector } from './TableProjector';
import { BoardResources, BoardView } from './Table3D/BoardView';
import type { MahjongArt } from './Table3D/MahjongModels';
import type { MahjongEntranceFactory } from './Table3D/MahjongEntrance';
import { EffectPresenter } from './EffectPresenter';
import { BoardInput } from './UI/BoardInput';
import { BufferView } from './UI/BufferView';
import { HudView, createUiNode, placeAtDesign } from './UI/HudView';
import { MeldView } from './UI/MeldView';
import { ResultView } from './UI/ResultView';
import { MahjongSettlement, composeSettlementSnapshot, selectedBuffer } from './UI/MahjongSettlement';
import { COMBO_FX_SECONDS } from './UI/MahjongFxTimeline';
import type { ArenaFinishReason } from '../Domain/ArenaScoring';
import { mountMahjongComboFx } from './UI/MahjongFxMount';
import type { ComboFxAnchors } from './UI/MahjongFxEventBridge';
import { TouchPerformanceRecorder } from './TouchPerformanceRecorder';
import { GameAudio } from './Audio/GameAudio';
import { GAME_AUDIO_BUNDLE, GameAudioCue } from './Audio/GameAudioCue';
import { GameAudioPromptPolicy } from './Audio/GameAudioPromptPolicy';

export interface SceneScopeLike {
    add(cleanup: () => void): () => void;
}

export interface GameRootOptions {
    readonly boardArt?: MahjongArt;
    readonly meldLanding?: (index:number,progress:number)=>void;
    readonly resetMeldLanding?:()=>void;
    readonly comboMeldTarget?: (index: number, root: Node) => { x: number; y: number };
    readonly entranceFactory?:MahjongEntranceFactory;
    readonly contentRoot: Node;
    readonly tableRoot: Node;
    readonly projector: TableProjector;
    readonly viewport?: ViewportService;
    readonly cameras?: readonly Camera[];
    readonly cameraUnits?: readonly number[];
    readonly pauses?: PauseController;
    readonly diagnostics?: boolean;
    readonly onFailure?: (snapshot: GameSnapshot, showFallback: () => void) => boolean;
    readonly onVictory?: (snapshot: GameSnapshot) => boolean;
    readonly onSelection?: () => void;
    readonly createViews?: (parent: Node, projector: TableProjector, restart: () => void) => {
        hud: Pick<HudView, 'render' | 'showToast' | 'setMetrics' | 'dispose'>;
        buffer: Pick<BufferView, 'render' | 'dispose'>;
        meld: Pick<MeldView, 'render' | 'dispose'>;
    };
    readonly inputRect?: { x: number; y: number; width: number; height: number };
    readonly effectTargets?: ConstructorParameters<typeof EffectPresenter>[2];
}

function rejectText(reason: RejectReason): string {
    if (reason === 'blocked') return '上方有麻将遮挡';
    if (reason === 'locked') return '该牌被锁定';
    if (reason === 'terminal') return '本局已结束';
    if (reason === 'insufficient-space') return '空间不足';
    if (reason === 'busy') return '正在结算';
    if (reason === 'stale-session') return '旧局输入已忽略';
    if (reason === 'unknown-block') return '未知牌块';
    if (reason === 'no-magnet-match') return '没有可以吸入并配对的牌';
    if (reason === 'empty-magnet-buffer') return '请先选择一块牌，再用磁铁补齐';
    if (reason === 'empty-buffer') return '底槽没有可移出的牌';
    if (reason === 'no-table-space') return '桌面没有可放置的位置';
    if (reason === 'no-back-tile') return '没有可翻面的背面单牌';
    if (reason === 'daily-tool-exhausted') return '本局该道具的使用次数已用完';
    if (reason === 'shuffle-unavailable') return '未生成可完整消除的牌局，原牌桌已保留';
    return '该牌不在桌面';
}

function fanText(fan: Fan, clearedGroups: number, cleanupTiles: number): string {
    const cleanup = cleanupTiles > 0 ? ` · 将牌同组收尾 ${cleanupTiles} 张` : '';
    return `胡牌！${FAN_RULES[fan].label} · 大招清除 ${clearedGroups} 组${cleanup}`;
}

export class GameRoot {
    private readonly lifetime = new LifecycleScope();
    private readonly contentRoot: Node;
    private readonly viewportRoot: Node;
    private readonly tableRoot: Node;
    private readonly projector: TableProjector;
    private readonly viewportService?: ViewportService;
    private readonly cameras: readonly Camera[];
    private readonly cameraUnits: readonly number[];
    private readonly pauses?: PauseController;
    private readonly onFailure: GameRootOptions['onFailure'];
    private readonly onVictory: GameRootOptions['onVictory'];
    private readonly onSelection: GameRootOptions['onSelection'];
    private readonly diagnostics: boolean;
    private readonly boardResources: BoardResources;
    private readonly touchPerformance = new TouchPerformanceRecorder();
    private readonly boardView: BoardView;
    private readonly hud: Pick<HudView, 'render' | 'showToast' | 'setMetrics' | 'dispose'>;
    private readonly bufferView: Pick<BufferView, 'render' | 'dispose'>;
    private readonly meldView: Pick<MeldView, 'render' | 'dispose'>;
    private readonly resultView: ResultView;
    private readonly effects: EffectPresenter;
    private readonly input: BoardInput;
    private readonly inputNode: Node;
    private session: GameSession | null = null;
    private unsubscribe: (() => void) | null = null;
    private currentSnapshot: GameSnapshot | null = null;
    private currentSessionId = '';
    private presentedFailure?: string;
    private presentedVictory?: string;
    private timeWarningSession?: string;
    private readonly audioPrompts = new GameAudioPromptPolicy();
    private resultTimer: ReturnType<typeof setTimeout> | null = null;
    private lastTouchMs: number | null = null;
    private paused = false;
    private mounted = false;
    private disposed = false;
    private effectTargets:GameRootOptions['effectTargets'];
    private flyingId:BlockID|null=null;
    private lastCollisionCount=0;
    private comboFx: Awaited<ReturnType<typeof mountMahjongComboFx>> | null = null;
    private readonly comboMeldTarget: GameRootOptions['comboMeldTarget'];
    private comboScope?: LifecycleScope;
    private specialTilesAtlas: SpriteAtlas | null = null;
    private equippedBlessing: EquippedBlessingSkin = null;
    private tileBackId: string | null = null;
    private settlements:MahjongSettlement[]=[];
    private get settlement():MahjongSettlement|null{return this.settlements[0]??null;}
    private get readyForInput():boolean{return this.boardView.canSelect??!this.boardView.isOpening;}
    get isBusyMotion():boolean{return this.boardView.isOpening||this.boardView.isFlying||this.settlements.length>0||!!this.comboFx?.fx.isPlaying;}
    private readonly meldLanding:GameRootOptions['meldLanding'];
    private readonly resetMeldLanding:GameRootOptions['resetMeldLanding'];
    private clockAt:number|null=null;
    private roundStarted=false;
    private readonly resultDelayMs = Math.min(1000, TIMING.resultPanelDelayMs);

    constructor(options: GameRootOptions) {
        this.effectTargets=options.effectTargets;this.meldLanding=options.meldLanding;this.resetMeldLanding=options.resetMeldLanding;
        this.comboMeldTarget=options.comboMeldTarget;
        this.viewportRoot = options.contentRoot;
        this.projector = options.projector;
        this.viewportService = options.viewport;
        this.cameras = options.cameras ?? [];
        this.cameraUnits = options.cameraUnits ?? [];
        this.pauses = options.pauses;
        this.onFailure = options.onFailure;
        this.onVictory = options.onVictory;
        this.onSelection = options.onSelection;
        this.diagnostics = options.diagnostics === true;
        try {
            this.boardResources = new BoardResources(options.boardArt);
            this.lifetime.add(() => this.boardResources.release());
            // Own subtrees before any child/view constructor runs. A constructor that
            // throws before returning still cannot strand its partially created nodes.
            this.contentRoot = new Node('GameContent');
            this.lifetime.add(() => this.destroyOwnedNode(this.contentRoot));
            this.contentRoot.layer = Layers.Enum.UI_2D;
            options.contentRoot.addChild(this.contentRoot);
            this.contentRoot.addComponent(UITransform).setContentSize(720, 1280);
            this.tableRoot = new Node('GameTable');
            this.lifetime.add(() => this.destroyOwnedNode(this.tableRoot));
            options.tableRoot.addChild(this.tableRoot);
            this.boardView = new BoardView(this.tableRoot, this.contentRoot, this.projector, this.boardResources,options.entranceFactory);
            this.lifetime.add(() => this.boardView.dispose());
            const hitRect = options.inputRect ?? { x: 0, y: 280, width: 720, height: 620 };
            this.inputNode = createUiNode(this.contentRoot, 'BoardInput', hitRect.width, hitRect.height);
            // 只为可落牌的区域注册触摸。三个矩形共用同一手势，右侧道具保留独立点击区。
            const { rail, left, top, right, bottom } = PILE_PLAY_AREA;
            const surface = (name: string, x: number, y: number, width: number, height: number): Node => {
                const node = createUiNode(this.inputNode, name, width, height);
                node.setPosition(x + width / 2 - hitRect.width / 2, hitRect.height / 2 - y - height / 2, 0);
                return node;
            };
            const targets = options.boardArt && hitRect.x === left && hitRect.y === top
                && hitRect.width === right - left && hitRect.height === bottom - top ? [
                surface('MainArea', 0, 0, rail.left - left, bottom - top),
                surface('AboveTools', rail.left - left, 0, right - rail.left, rail.top - top),
                surface('BelowTools', rail.left - left, rail.bottom - top, right - rail.left, bottom - rail.bottom),
            ] : [this.inputNode];
            for (const node of targets) {
                const { width, height } = node.getComponent(UITransform)!;
                const hitGraphics = node.addComponent(Graphics);
                hitGraphics.fillColor = new Color(0, 0, 0, 1);
                hitGraphics.rect(-width / 2, -height / 2, width, height);
                hitGraphics.fill();
                node.addComponent(BlockInputEvents);
            }
            placeAtDesign(this.projector, this.inputNode, hitRect.x + hitRect.width / 2, hitRect.y + hitRect.height / 2);
            const views = options.createViews?.(this.contentRoot, this.projector, () => this.restart());
            this.hud = views?.hud ?? new HudView(this.contentRoot, this.projector, () => this.restart());
            this.lifetime.add(() => this.hud.dispose());
            this.bufferView = views?.buffer ?? new BufferView(this.contentRoot, this.projector);
            this.lifetime.add(() => this.bufferView.dispose());
            this.meldView = views?.meld ?? new MeldView(this.contentRoot, this.projector);
            this.lifetime.add(() => this.meldView.dispose());
            this.effects = new EffectPresenter(this.contentRoot, this.projector, options.effectTargets, !options.boardArt);
            this.lifetime.add(() => this.effects.dispose());
            this.resultView = new ResultView(this.contentRoot, this.projector, () => this.restart(),()=>this.nextLevel(), this.viewportService);
            this.lifetime.add(() => this.resultView.dispose());
            // Touch surface sits above the passive HUD/board labels but below effects/result;
            // otherwise a full-screen HUD node can win UI hit dispatch without a listener.
            this.inputNode.setSiblingIndex(Math.max(0, this.contentRoot.children.length - 2));

            this.input = new BoardInput({
                projector: this.projector,
                hitTest:options.boardArt?(x,y)=>this.boardView.hitTest(x,y):undefined,
                getSnapshot: () => this.currentSnapshot ?? this.session!.getSnapshot(),
                onSelect: blockId => this.selectBlock(blockId),
                onReject: reason => this.hud.showToast(rejectText(reason)),
                onSample: sample => {
                    this.audioPrompts.onInteraction();
                    this.lastTouchMs = sample.elapsedMs;
                    const metrics = this.input.getMetrics();
                    this.hud.setMetrics(sample.elapsedMs, metrics.p95Ms);
                    this.touchPerformance.record(sample.elapsedMs);
                    if (this.diagnostics) console.info('[R01] TouchEnd chain', JSON.stringify(sample));
                },
            });
            this.lifetime.add(() => this.input.detach());
            this.input.setEnabled(false);
            this.input.attach(targets[0], ...targets.slice(1));
            this.lifetime.add(() => this.touchPerformance.dispose());
        } catch (error) {
            this.touchPerformance.dispose();
            throw this.lifetime.rollback(error);
        }
    }

    /** 中文注释：装饰失败保留旧提示；迟到加载由场景scope回滚，绝不复播历史事件。 */
    async loadComboFx(art: MahjongArt): Promise<void> {
        if(this.disposed||this.comboScope)return;
        const scope=this.comboScope=this.lifetime.child();
        try {
            // 在发牌期间准备特效和短音，离局时一起释放。
            const [mounted, audio]=await Promise.all([mountMahjongComboFx(this.contentRoot,art,scope),
                Promise.allSettled([GameAudioCue.VoiceChi,GameAudioCue.VoicePeng,GameAudioCue.VoiceGang,
                    GameAudioCue.VoiceHu,GameAudioCue.TileCollision].map(cue=>
                    ResManager.Instance.acquire(cue,AudioClip,{bundle:GAME_AUDIO_BUNDLE,scope,timeoutMs:15000,evictWhenUnused:true}))) ]);
            if(!scope.isActive)return;
            audio.forEach(result=>{if(result.status==='rejected')console.warn('[COMBO-FX] audio warmup unavailable',result.reason);});
            this.comboFx=mounted;
            mounted.fx.onContact=()=>{if(this.mounted&&!this.disposed&&!this.paused)GameAudio.Instance.comboCollision();};
            mounted.node.setSiblingIndex(this.contentRoot.children.indexOf(this.resultView.node));
            mounted.bridge.setSession(this.currentSessionId);
            mounted.bridge.setPaused(this.paused);
            mounted.setTileBackSkin(this.tileBackId);
            this.syncSpecialTiles();
        } catch(error) {
            if(!scope.isActive)return;
            this.comboFx=null;
            this.comboScope=undefined;
            try { scope.dispose(); }
            catch(cleanup){ console.error('[COMBO-FX] Optional art cleanup failed',cleanup); }
            console.error('[COMBO-FX] Optional art unavailable; keeping fallback',error);
        }
    }

    mount(session: GameSession, scope: SceneScopeLike, renderInitialSnapshot = true): void {
        if (this.disposed) throw new Error('GameRoot is disposed');
        if (this.mounted) throw new Error('GameRoot already mounted');
        try {
            this.session = session;
            this.mounted = true;
            this.unsubscribe = session.subscribe(result => this.onAccepted(result));
            const unsubscribe = this.unsubscribe;
            this.lifetime.add(unsubscribe);
            scope.add(() => this.unmount());
            if (this.disposed) throw new Error('Scene scope is already disposed');
            const initial = session.getSnapshot();
            this.currentSnapshot = renderInitialSnapshot ? initial : null;
            this.audioPrompts.reset();
            this.currentSessionId = initial.sessionId;
            this.comboFx?.bridge.setSession(this.currentSessionId);
            this.syncSpecialTiles(initial);
            this.touchPerformance.reset(this.currentSessionId);
            view.on('canvas-resize', this.resizeHandler);
            this.lifetime.add(() => { if (view && typeof view.off === 'function') view.off('canvas-resize', this.resizeHandler); });
            if (this.viewportService) this.lifetime.add(this.viewportService.subscribe(() => this.refreshViewport()));
            if (this.pauses) this.lifetime.add(this.pauses.subscribe(state => { if (state.paused) this.pause(); else this.resume(); }));
            this.refreshViewport();
            if (this.currentSnapshot) this.renderSnapshot(this.currentSnapshot);
            if (this.pauses?.isPaused) this.pause(); else this.input.setEnabled(!!this.currentSnapshot && this.readyForInput);
        } catch (error) {
            this.unmount();
            throw error;
        }
    }

    pause(): void {
        if (!this.mounted) return;
        this.flushClock(true);this.clockAt=null;
        this.paused = true;
        this.input.setEnabled(false);
        this.comboFx?.bridge.setPaused(true);
        this.effects.pause();this.boardView.pausePhysics?.();
        if (this.resultTimer !== null) clearTimeout(this.resultTimer);
        this.resultTimer = null;
    }

    resume(): void {
        if (!this.mounted) return;
        this.paused = false;this.clockAt=null;
        if (this.currentSnapshot) this.renderSnapshot(this.currentSnapshot);
        this.comboFx?.bridge.setPaused(false);
        this.effects.resume();this.boardView.resumePhysics?.();
        this.refreshTerminalState();
        if (this.currentSnapshot && !this.currentSnapshot.terminal) this.input.setEnabled(this.readyForInput);
    }

    /** 中文注释：唯一帧驱动；暂停不步进，结束即停更，不补后台墙钟时间。 */
    update(dt:number):void {
        if(!this.mounted||this.disposed||this.paused)return;
        this.resultView.update(dt);
        this.boardView.updateHint(dt);
        this.flushClock();
        if (this.currentSnapshot?.remainingSeconds !== undefined && this.currentSnapshot.remainingSeconds > 0
            && this.currentSnapshot.remainingSeconds <= 30 && !this.currentSnapshot.terminal
            && this.timeWarningSession !== this.currentSnapshot.sessionId) {
            this.timeWarningSession = this.currentSnapshot.sessionId;
            GameAudio.Instance.play(GameAudioCue.VoiceTimeWarning, 'voice');
        }
        if(this.boardView.isOpening){
            this.boardView.update(dt);
            const impacts=this.boardView.collisionCount;
            if (impacts < this.lastCollisionCount) this.lastCollisionCount=0;
            if (impacts > this.lastCollisionCount) GameAudio.Instance.tileCollision();
            this.lastCollisionCount=impacts;
            const tiles=this.boardView.takeSettled?.();
            if(tiles&&this.session){const s=this.session.getSnapshot();if(!s.terminal){
                // 中文注释：表现暂留的待清除牌不是规则实体，只同步本局仍在board的ID。
                const live=new Set(s.board.map(b=>b.definition.id));
                const r=this.session.dispatch({kind:'settle-layout',sessionId:s.sessionId,baseRevision:s.revision,tiles:tiles.filter(t=>live.has(t.id))});
                if(!r.accepted){this.hud.showToast('落位同步失败，请重开');return;}
                if(this.diagnostics)console.info('[TABLE] settled',JSON.stringify(r.snapshot));
            }}
            if(!this.boardView.isFlying&&this.flyingId){this.flyingId=null;if(this.currentSnapshot)this.renderSnapshot(this.currentSnapshot);}
            if(!this.boardView.isOpening&&this.currentSnapshot&&!this.currentSnapshot.terminal)this.input.setEnabled(this.readyForInput);
        }
        this.advanceSettlement(dt);
        if(!this.roundStarted&&this.readyForInput&&!this.currentSnapshot?.terminal){this.roundStarted=true;this.clockAt=game.totalTime;}
        if(this.roundStarted&&!this.currentSnapshot?.terminal&&this.readyForInput&&!this.boardView.isOpening
            &&!this.boardView.isFlying&&!this.settlement&&(this.currentSnapshot?.remainingSeconds??Infinity)>30){
            const prompt=this.audioPrompts.advance(dt*1000);
            if(prompt)GameAudio.Instance.play(prompt==='idle-visible'?GameAudioCue.VoiceIdleVisible:GameAudioCue.VoiceIdleTool,'voice');
        }
    }
    private settlementAnchors(job: MahjongSettlement): ComboFxAnchors {
        return { blockCards: id => job.cardsForEffect(id), origin: { x: 360, y: 792 },
            meld: index => this.comboMeldTarget?.(index, this.contentRoot) ?? { x: 179.43 + 124.718 * index, y: 1063.89 } };
    }
    private advanceSettlement(dt:number):void{
        const job = this.settlement, combo = this.comboFx;
        if (!job || !combo) return;
        const previousStage = job.stage, previousAge = job.age;
        if (job.update(dt, !this.boardView.isFlying, !combo.fx.isPlaying)) {
            if (job.stage === 'effect') {
                combo.bridge.present(job.event, job.effectSnapshot, this.settlementAnchors(job));
                this.playCombination(job.event, job.isTenthArenaComboBeat);
            }
            if (job.stage === 'done') {
                this.settlements.shift();
                const next = this.settlement;
                if (next) this.flySelection(next.before, next.result);
            }
            this.resetMeldLanding?.();
            if(this.currentSnapshot)this.renderSnapshot(this.currentSnapshot);
        }
        const event = job.event;
        if (job.stage === 'landing' && event.kind === 'combination-resolved' && event.payload.counted) {
            const index = job.meldsForDisplay.findIndex(m => m.meldId === event.payload.meld.meldId);
            if (index >= 0) this.meldLanding?.(index, job.age / .26);
        }
        if (job.stage === 'clear') {
            this.boardView.shrinkRemoved(job.removed, Math.min(1, job.age / .24));
            if (previousStage === 'clear' && previousAge < .08 && job.age >= .08) {
                const points = job.removed.flatMap(entry => {
                    const at = entry.placement.pile ?? this.projector.logicalToArt(entry.placement.x, entry.placement.y);
                    const angle=(entry.placement.pile?.angle??0)*Math.PI/180;
                    return entry.definition.cards.map((_,i) => {
                        const offset=(i-(entry.definition.cards.length-1)/2)*(entry.placement.pile?.width??64);
                        return {x:at.x+Math.cos(angle)*offset,y:at.y+Math.sin(angle)*offset};
                    });
                });
                combo.fx.playPetalBurst(points);
            }
        }
        if(!this.settlements.length&&this.currentSnapshot){if(this.currentSnapshot.terminal)this.presentResult(this.currentSnapshot);else if(!this.paused)this.input.setEnabled(this.readyForInput);}
    }

    private playCombination(event: MahjongSettlement['event'], tenthArenaCombo = false): void {
        if (event.kind === 'ultimate-resolved') {
            GameAudio.Instance.play(GameAudioCue.VoiceHu, 'voice');
            return;
        }
        const voices = { chi: GameAudioCue.VoiceChi, peng: GameAudioCue.VoicePeng,
            kong: GameAudioCue.VoiceGang } as const;
        // 十连击配音占用同一人声通道，这一拍取代吃／碰／杠短人声，避免相互截断。
        GameAudio.Instance.play(tenthArenaCombo ? GameAudioCue.VoiceCombo10 : voices[event.payload.meld.kind], 'voice');
    }

    unmount(): void {
        if (this.disposed) return;
        this.audioPrompts.reset();
        this.settlements=[];this.resetMeldLanding?.();
        this.disposed = true;
        this.mounted = false;
        // Cocos may destroy the scene subtree before the owning component's onDestroy.
        // In that case node/view cleanup is already being performed by the engine; still
        // release the non-node ownership (recorder/board resources) and do not aggregate
        // predictable invalid-node failures into a misleading lifecycle error.
        if (!this.contentRoot || !this.contentRoot.isValid) {
            try { this.clearResultTimer(); } catch (error) { console.error('[R01] early timer cleanup failed', error); }
            try { this.touchPerformance.dispose(); } catch (error) { console.error('[R01] early recorder cleanup failed', error); }
            try { this.boardResources.release(); } catch (error) { console.error('[R01] early board cleanup failed', error); }
            try { this.input.detach(); } catch (error) { console.error('[R01] early input cleanup failed', error); }
            try { this.lifetime.dispose(); } catch (error) { console.error('[SKY-GAME] early scene ownership cleanup failed', error); }
            this.unsubscribe = null;
            this.session = null;
            this.currentSnapshot = null;
            this.currentSessionId = '';
            return;
        }
        const failures: unknown[] = [];
        const step = (label: string, action: () => void): void => {
            try {
                action();
            } catch (error) {
                failures.push(error);
                console.error('[R01] cleanup step failed: ' + label, error, (error as { causes?: unknown }).causes);
            }
        };
        step('result-timer', () => this.clearResultTimer());
        step('owned-lifetime', () => this.lifetime.dispose());
        this.unsubscribe = null;
        this.session = null;
        this.currentSnapshot = null;
        this.currentSessionId = '';
        if (failures.length > 0) {
            console.error('[R01] cleanup completed with failures', failures.length);
        }
    }

    refreshViewport(): void {
        if (this.viewportService) {
            const snapshot = this.viewportService.snapshot;
            this.projector.setViewport(snapshot);
            // 中文注释：安全区只施加在场景内容根，子根不能再次fit。
            this.viewportService.applyContent(this.viewportRoot);
            this.tableRoot.setScale(1, 1, 1);
            this.tableRoot.setPosition(0, 0, 0);
            for (let index = 0; index < this.cameras.length; index++) {
                const unit = this.cameraUnits[index] ?? 0.01;
                if (unit === 1) {
                    // 中文注释：SHOW_ALL的visibleSize不含上下/左右留白，相机却渲染全物理窗口。
                    // UI使用物理窗口/view缩放换回UI单位，不能用固定visibleHeight裁切长屏。
                    this.cameras[index].orthoHeight = snapshot.physicalHeight / view.getScaleY() / 2;
                    this.cameras[index].node.setPosition(0, 0, 1000);
                } else this.viewportService.applyCamera(this.cameras[index], unit);
            }
            this.boardView.refreshLayout();
            return;
        }
        // Compatibility path for isolated presentation tests only. Production always
        // supplies the shared framework viewport above.
        const visible = view.getVisibleSize();
        const safe = sys.getSafeAreaRect();
        this.projector.configure({
            visibleWidth: visible.width,
            visibleHeight: visible.height,
            safeX: safe.x,
            safeY: safe.y,
            safeWidth: safe.width,
            safeHeight: safe.height,
        });
        const scale = this.projector.scale;
        const offset = this.projector.contentOffset;
        this.contentRoot.setScale(scale, scale, 1);
        this.contentRoot.setPosition(offset.x, offset.y, 0);
        this.tableRoot.setScale(1, 1, 1);
        this.tableRoot.setPosition(0, 0, 0);
        const camera = this.projector.getCamera();
        if (camera) {
            const physicalSize = screen.windowSize;
            const dpr = screen.devicePixelRatio;
            const frame = { width: physicalSize.width / dpr, height: physicalSize.height / dpr };
            const bottomLeft = this.projector.designToUi(0, DESIGN_SIZE.height);
            const topRight = this.projector.designToUi(DESIGN_SIZE.width, 0);
            const viewport = view.getViewportRect();
            const contentWidthPx = (topRight.x - bottomLeft.x) * view.getScaleX();
            const contentHeightPx = (topRight.y - bottomLeft.y) * view.getScaleY();
            if (contentWidthPx > 0 && contentHeightPx > 0 && frame.width > 0 && frame.height > 0) {
                const halfHeight = this.projector.cameraOrthoHalfHeight * frame.height / contentHeightPx;
                const unitsPerPixel = (halfHeight * 2) / frame.height;
                camera.orthoHeight = halfHeight;
                camera.node.setPosition(
                    this.projector.designToWorld(360, 640).x - (viewport.x + bottomLeft.x * view.getScaleX() + contentWidthPx / 2 - frame.width / 2) * unitsPerPixel,
                    this.projector.designToWorld(360, 640).y - (viewport.y + bottomLeft.y * view.getScaleY() + contentHeightPx / 2 - frame.height / 2) * unitsPerPixel,
                    10,
                );
            }
        }
        this.boardView.refreshLayout();
    }

    getPerformanceMetrics() {
        return this.input.getMetrics();
    }

    getLastTouchSample() {
        return this.input.lastSample;
    }

    getTouchSamples() {
        return this.input.getSamples();
    }

    getBoardResourceCounts() {
        return BoardResources.counts();
    }

    getTimingStats() {
        return this.touchPerformance.getStats();
    }

    getBoardMotionStats(){return this.boardView.motionStats;}

    private destroyOwnedNode(node: Node): void {
        if (!isValid(node, true)) return;
        node.active = false;
        node.removeFromParent();
        node.destroy();
    }

    private readonly resizeHandler = (): void => {
        this.refreshViewport();
    };

    private flushClock(force = false):void{
        if(!this.roundStarted||this.paused||!this.session||this.currentSnapshot?.terminal){this.clockAt=null;return;}
        const now=game.totalTime;
        if(this.clockAt===null){this.clockAt=now;return;}
        const elapsed=now-this.clockAt;
        if(!force){
            const arenaComboActive=this.currentSnapshot?.mode==='arena'&&(this.currentSnapshot.arenaScore?.comboRemainingMs??0)>0;
            const minInterval=arenaComboActive?100:250;
            if(elapsed<minInterval)return;
        }
        this.clockAt=now;
        if(elapsed>0){const elapsedMs=Math.min(360000,elapsed);this.session.dispatch({kind:'advance-time',sessionId:this.session.getSnapshot().sessionId,elapsedMs,comboElapsedMs:this.readyForInput?elapsedMs:0});}
    }
    finishArena(reason:ArenaFinishReason):boolean {
        if(!this.session||this.disposed)return false;
        return this.session.dispatch({kind:'finish-arena',sessionId:this.session.getSnapshot().sessionId,reason}).accepted;
    }
    private nextLevel():void{
        if(!this.session)return;
        const s=this.session.getSnapshot();
        try{const r=this.session.dispatch({kind:'next-level',sessionId:s.sessionId});if(!r.accepted)this.hud.showToast('下一关尚不可进入');}
        catch(error){console.error('[LEVEL] next level failed',error);this.hud.showToast('关卡生成失败，请重试');}
    }
    setNormalStarReward(sessionId:string,text:string):void{
        this.resultView.setNormalStarReward(sessionId,text);
    }
    private selectBlock(blockId: BlockID): CommandResult {
        this.flushClock(true);
        if (!this.session) {
            return { accepted: false, reason: 'terminal', sessionId: '', revision: 0 };
        }
        const snapshot = this.session.getSnapshot();
        const poses=this.boardView.takeMovingLayout?.();
        const live=poses?new Set(snapshot.board.map(b=>b.definition.id)):null;
        try {
            return this.session.dispatch({ kind: 'select', sessionId: snapshot.sessionId, blockId,
                ...(poses&&live?{movingFrame:{baseRevision:snapshot.revision,tiles:poses.filter(t=>live.has(t.id))}}:{}) });
        } catch (error) {
            console.error('[R0] select transaction failed', error);
            this.hud.showToast('内部错误');
            return { accepted: false, reason: 'busy', sessionId: snapshot.sessionId, revision: snapshot.revision };
        }
    }

    restart(): boolean {
        if (!this.session) return false;
        this.input.cancelGesture();
        const snapshot = this.session.getSnapshot();
        const result = this.session.dispatch({ kind: 'restart', sessionId: snapshot.sessionId });
        if (!result.accepted) this.hud.showToast(rejectText(result.reason));
        return result.accepted;
    }

    leaveFailedRound(): void {
        if (this.currentSnapshot?.terminal?.outcome !== 'Lost') return;
        this.clearRoundPresentation();
    }

    leaveDailyRound(roundId: string): void {
        if (this.currentSnapshot?.mode !== 'daily' || this.currentSnapshot.roundId !== roundId) return;
        this.clearRoundPresentation();
        this.releaseComboFx();
    }

    releaseComboFx(): void {
        const scope=this.comboScope;
        this.comboScope=undefined;
        this.comboFx=null;
        try { scope?.dispose(); }
        catch(error){ console.error('[COMBO-FX] Round cleanup failed',error); }
    }

    /** 应用局内 3D 牌背纹样、特效牌背皮肤与特色牌图集；离桌释放时传 null 还原默认贴图并解绑引用。 */
    applyCosmetics(tileBackTexture: Texture2D | null, tileBackPalette: Texture2D | null, specialTilesAtlas: SpriteAtlas | null, equippedBlessing: EquippedBlessingSkin, tileBackId?: string | null): void {
        this.specialTilesAtlas = specialTilesAtlas;
        this.equippedBlessing = equippedBlessing;
        this.tileBackId = tileBackId ?? null;
        const artwork = this.boardResources.artwork;
        if (artwork) artwork.setTileBackSkin(tileBackTexture, tileBackPalette);
        this.comboFx?.setTileBackSkin(this.tileBackId);
        this.syncSpecialTiles();
    }

    private syncSpecialTiles(snapshot?: GameSnapshot | null): void {
        const snap = snapshot ?? this.currentSnapshot ?? this.session?.getSnapshot();
        const tileCount = snap?.generation?.tileCount ?? snap?.audit.totalTileCount ?? 0;
        const seed = snap?.generation?.seed ?? 0;
        const flowerSkin = resolveFlowerSkin(tileCount, seed, this.equippedBlessing);
        this.boardResources.artwork?.setSpecialTiles(this.specialTilesAtlas, flowerSkin);
        this.comboFx?.setSpecialTiles(this.specialTilesAtlas, flowerSkin);
    }

    trimMemory(aggressive: boolean): void {
        this.boardView.trimViewPool(aggressive ? 0 : 40);
    }

    private clearRoundPresentation(): void {
        this.input.cancelGesture();
        this.input.setEnabled(false);
        this.clockAt=null;
        this.roundStarted=false;
        this.audioPrompts.reset();
        this.clearResultTimer();
        this.resultView.hide();
        this.effects.cancelSession(this.currentSessionId);
        this.comboFx?.fx.cancelAll();
        this.boardView.clearRound();
        this.flyingId=null;
        this.settlements=[];
        this.resetMeldLanding?.();
        this.currentSnapshot = null;
    }

    revive(sessionId: string, failureRevision: number): boolean {
        if (this.disposed || !this.session) return false;
        return this.session.dispatch({ kind: 'revive', sessionId, failureRevision }).accepted;
    }

    expandBuffer(sessionId: string, expectedCapacity: number): boolean {
        if (this.disposed || !this.session) return false;
        this.input.cancelGesture();
        return this.session.dispatch({ kind: 'expand-buffer', sessionId, expectedCapacity }).accepted;
    }

    canUseTool(tool: BoardTool): boolean {
        if (!this.session || this.disposed || this.session.getSnapshot().terminal) return false;
        if (!this.readyForInput || (tool !== 'magnet' && this.settlement)) {
            this.hud.showToast('当前动画结束后可使用道具');
            return false;
        }
        return true;
    }

    applyRewardedTool(tool: BoardTool): boolean { return this.useTool(tool, true); }

    private useTool(tool: BoardTool, rewarded = false): boolean {
        if (!this.session || this.disposed || (this.paused && !rewarded) || !this.canUseTool(tool)) return false;
        this.flushClock(true);
        this.input.cancelGesture();
        const snapshot = this.session.getSnapshot();
        const poses = this.boardView.takeMovingLayout?.();
        const live = new Set(snapshot.board.map(block => block.definition.id));
        try {
            const result = this.session.dispatch({ kind: 'use-tool', tool, sessionId: snapshot.sessionId,
                ...(poses ? { movingFrame: { baseRevision: snapshot.revision, tiles: poses.filter(tile => live.has(tile.id)) } } : {}) });
            if (!result.accepted) this.hud.showToast(rejectText(result.reason));
            return result.accepted;
        } catch (error) {
            console.error('[TABLE] tool transaction failed', error);
            this.hud.showToast('道具使用失败，请重试');
            return false;
        }
    }

    private flySelection(before: GameSnapshot, result: AcceptedCommand): void {
        const selected = result.events.find(event => event.kind === 'block-selected');
        if (!selected) return;
        const id = selected.payload.blockId;
        const entry = before.board.find(b => b.definition.id === id);
        if (!entry) return;
        const snapshot = result.snapshot;
        const landing = snapshot.buffer.some(b => b.blockId === id) ? snapshot : {
            ...snapshot, buffer: selectedBuffer(before, result),
        };
        const target = this.effectTargets?.buffer(landing, id) ?? { x: 360, y: 1166 };
        this.boardView.fly?.({ ...entry, placement: selected.payload.from }, target);
        this.flyingId = id;
    }

    private onAccepted(result: AcceptedCommand): void {
        const snapshot = result.snapshot;
        if(result.events.some(event=>event.kind==='arena-finished')){
            this.currentSnapshot=snapshot;this.clearResultTimer();this.input.setEnabled(false);
            this.hud.render(snapshot,this.lastTouchMs);
            if(this.presentedVictory!==snapshot.sessionId){this.presentedVictory=snapshot.sessionId;this.onVictory?.(snapshot);}
            return;
        }
        if(this.currentSnapshot&&snapshot.sessionId===this.currentSessionId&&snapshot.board===this.currentSnapshot.board&&!result.events.length&&!snapshot.terminal){this.currentSnapshot=snapshot;this.hud.render(snapshot,this.lastTouchMs);return;}
        const previousSessionId = this.currentSessionId;
        if (snapshot.sessionId !== previousSessionId) {
            this.audioPrompts.reset();
            this.input.cancelGesture();this.roundStarted=false;this.clockAt=null;
            this.presentedFailure = undefined;
            this.presentedVictory = undefined;
            this.timeWarningSession = undefined;
            this.touchPerformance.reset(snapshot.sessionId);
            this.clearResultTimer();
            this.resultView.hide();
            this.effects.cancelSession(previousSessionId);
            this.currentSessionId = snapshot.sessionId;this.flyingId=null;this.settlements=[];this.resetMeldLanding?.();
            this.lastCollisionCount=0;
            this.comboFx?.bridge.setSession(snapshot.sessionId);
            this.syncSpecialTiles(snapshot);
        }
        if (this.currentSnapshot?.sessionId === snapshot.sessionId && result.events.some(e => e.kind === 'ultimate-resolved')) {
            const remaining = new Set(snapshot.board.map(b => b.definition.id));
            this.boardView.retireHuTargets?.(this.currentSnapshot.board.filter(b => !remaining.has(b.definition.id)).map(b => b.definition.id));
        }
        const tool = result.events.find(event => event.kind === 'tool-used')?.payload;
        if (result.events.some(event => event.kind === 'session-revived')) {
            this.presentedFailure = undefined;
            this.clockAt = null;
            this.clearResultTimer();
            this.resultView.hide();
        }
        const back = result.events.find(event => event.kind === 'deal-back-placed')?.payload;
        if (back) this.boardView.applyToolLayout?.(back.blockIds, false);
        if (tool && tool.tool !== 'magnet') {
            if (tool.tool === 'shuffle') this.flyingId = null;
            if (tool.tool === 'remove' && this.flyingId && tool.blockIds.includes(this.flyingId)) {
                this.boardView.cancelFlight?.();
                this.flyingId = null;
            }
            this.boardView.applyToolLayout?.(tool.blockIds, tool.tool === 'shuffle', tool.tool === 'remove');
        }
        const selected=result.events.find(e=>e.kind==='block-selected');
        const resolved=result.events.some(e=>e.kind==='combination-resolved'||e.kind==='ultimate-resolved');
        if (selected) {
            const prompt=this.audioPrompts.onSelection(resolved);
            GameAudio.Instance.tileContact();
            if(prompt==='retry')GameAudio.Instance.play(GameAudioCue.VoiceRetry,'voice');
            this.onSelection?.();
        } else if(resolved) this.audioPrompts.onResolved();
        else if(tool) this.audioPrompts.reset();
        const before = this.currentSnapshot;
        if (before?.sessionId === snapshot.sessionId) {
            if (this.comboFx && result.events.some(e => e.kind === 'combination-resolved' || e.kind === 'ultimate-resolved')) {
                this.settlements.push(new MahjongSettlement(before, result));
                if (this.settlements.length === 1) this.flySelection(before, result);
            } else if (!this.settlement && selected) {
                this.flySelection(before, result);
            }
        }
        this.currentSnapshot = snapshot;
        this.lastTouchMs = this.input.lastSample ? this.input.lastSample.elapsedMs : this.lastTouchMs;
        this.renderSnapshot(snapshot);
        const combo=this.comboFx;
        this.effects.present(combo?result.events.filter(e=>e.kind!=='combination-resolved'&&e.kind!=='ultimate-resolved'):result.events, snapshot);
        if (!combo) {
            let comboCount=before?.sessionId===snapshot.sessionId?(before.arenaScore?.comboCount??0):0;
            for (const event of result.events) if (event.kind==='combination-resolved'||event.kind==='ultimate-resolved') {
                if(event.kind==='combination-resolved')comboCount++;
                GameAudio.Instance.comboCollision();
                this.playCombination(event,snapshot.mode==='arena'&&event.kind==='combination-resolved'&&comboCount===10);
            }
        }
        for (const event of result.events) {
            if (event.kind === 'endgame-planned' && event.payload.changes.length) this.hud.showToast('已调整残局牌面');
            if (event.kind === 'session-restarted') this.hud.showToast('已重开');
            if (event.kind === 'special-bonus-triggered') this.hud.showToast(event.payload.label);
            if (event.kind === 'ultimate-resolved' && !combo) {
                const cleanupTiles = event.payload.pairCleanup
                    .reduce((total, entry) => total + entry.cards.length, 0);
                this.hud.showToast(fanText(event.payload.fan, event.payload.targets.length, cleanupTiles));
            }
        }
        if (tool) this.hud.showToast({ magnet: '已吸入配牌', remove: '底槽全部牌已移回桌面', shuffle: '已重发桌面剩牌', flip: '已翻正当前露出的暗牌' }[tool.tool]);
        if (result.events.some(event => event.kind === 'buffer-expanded')) this.hud.showToast('本局底槽已扩为' + snapshot.bufferCapacity + '格');
        if (snapshot.stalled && selected) this.hud.showToast('暂无可行动作，可从暂停菜单重开');
        this.refreshTerminalState();
    }

    private renderSnapshot(snapshot: GameSnapshot): void {
        this.boardView.setInputSnapshot?.(snapshot);
        const facts=snapshot;
        snapshot=composeSettlementSnapshot(snapshot,this.settlements);
        this.boardView.render(snapshot);
        this.hud.render({...snapshot,levelId:facts.levelId,levelNumber:facts.levelNumber,remainingSeconds:facts.remainingSeconds,board:facts.board,arenaScore:facts.arenaScore,arenaOutcome:facts.arenaOutcome}, this.lastTouchMs);
        this.bufferView.render(this.flyingId?{...snapshot,buffer:snapshot.buffer.filter(b=>b.blockId!==this.flyingId)}:snapshot);
        this.meldView.render(snapshot);
    }

    private refreshTerminalState(): void {
        if (!this.currentSnapshot) return;
        if(this.settlement&&this.currentSnapshot.terminal?.outcome!=='Lost'){this.clearResultTimer();this.input.setEnabled(!this.paused&&!this.currentSnapshot.terminal&&this.readyForInput);return;}
        if (!this.currentSnapshot.terminal) {
            this.clearResultTimer();
            this.resultView.hide();
            if (!this.paused) this.input.setEnabled(this.readyForInput);
            return;
        }
        this.input.setEnabled(false);
        if (this.paused) return;
        const sessionId = this.currentSnapshot.sessionId;
        if (this.currentSnapshot.terminal?.outcome === 'Lost') {
            if (this.presentedFailure === sessionId) return;
            this.presentedFailure = sessionId;
            GameAudio.Instance.play(GameAudioCue.ResultLose);
            this.boardView.cancelFlight?.();
            this.flyingId = null;
            this.settlements=[];this.resetMeldLanding?.();this.renderSnapshot(this.currentSnapshot);
            this.clearResultTimer();
            this.effects.cancelSession(sessionId);
            this.comboFx?.fx.cancelAll();
            const showFallback = (): void => {
                const snapshot = this.currentSnapshot;
                if (!this.disposed && snapshot?.sessionId === sessionId && snapshot.terminal?.outcome === 'Lost') {
                    this.resultView.show(snapshot);
                }
            };
            if (!this.onFailure?.(this.currentSnapshot, showFallback)) showFallback();
            return;
        }
        if (this.resultTimer !== null) return;
        this.resultTimer = setTimeout(() => {
            this.resultTimer = null;
            if (!this.currentSnapshot || this.currentSnapshot.sessionId !== sessionId) return;
            this.effects.cancelSession(sessionId);
            this.comboFx?.fx.cancelAll();
            this.presentResult(this.currentSnapshot);
        }, this.comboFx ? Math.max(Math.ceil(COMBO_FX_SECONDS.hu*1000)+100,this.resultDelayMs) : this.resultDelayMs);
    }

    private clearResultTimer(): void {
        if (this.resultTimer !== null) clearTimeout(this.resultTimer);
        this.resultTimer = null;
    }
    private presentResult(snapshot: GameSnapshot): void {
        if(snapshot.mode==='daily'&&snapshot.phase==='Won'){
            if(this.presentedVictory===snapshot.sessionId)return;
            if(this.onVictory?.(snapshot)){this.presentedVictory=snapshot.sessionId;return;}
        }
        if(snapshot.mode==='arena'&&snapshot.phase==='Won') {
            if(this.presentedVictory===snapshot.sessionId)return;
            if(this.finishArena('cleared'))return;
        }
        if (snapshot.terminal?.outcome === 'Won' && this.presentedVictory !== snapshot.sessionId) {
            this.presentedVictory = snapshot.sessionId;
            GameAudio.Instance.play(GameAudioCue.ResultWin);
        }
        this.resultView.show(snapshot);
    }
}

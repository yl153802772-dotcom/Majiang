import {generateDailyLevel} from '../Config/DailyConfig';
import {createNormalProgressSync} from '../Presentation/NormalProgressSync';
import type {NormalProgressSync} from '../Presentation/NormalProgressSync';
import { loadMahjongArt, loadMahjongUiCards } from '../Presentation/Table3D/MahjongModels';
import type { MahjongArt } from '../Presentation/Table3D/MahjongModels';
import { createMahjongEntrance, MahjongEntranceStyle } from '../Presentation/Table3D/MahjongEntrance';
import { PILE_TABLE } from '../Presentation/Table3D/MahjongPileLayout';
import '../Presentation/UI/MainUiShape';
/**
 * 唯一游戏启动入口：替换 FrameworkBootstrap，构造三相机/2D+3D 场景，
 * 用同一个 App 帧驱动；本批不启用刚体。
 */

import { isValid,
    _decorator,
    Camera,
    Canvas,
    Color,
    Component,
    DirectionalLight,
    Director,
    Enum,
    Graphics,
    Layers,
    Node,
    ResolutionPolicy,
    Sprite,
    SpriteFrame,
    UITransform,
    director,
    game,
    Game,
    view,
    Prefab,
    instantiate,
    profiler,
    screen,
    sys,
    macro,
} from 'cc';
macro.CLEANUP_IMAGE_CACHE = true;
import { DEBUG } from 'cc/env';
import { App } from '../../Framework/Core/App';
import { AudioSystem } from '../../Framework/Core/AudioSystem';
import { ViewportService } from '../../Framework/Core/ViewportService';
import { RuntimeLifecycle } from '../../Framework/Core/RuntimeLifecycle';
import { SkyWhiteGameView, SKY_BOARD, SKY_MELD, skyBufferTarget } from '../Presentation/UI/SkyWhiteGameView';
import { GameAppLifecycle } from './GameAppLifecycle';
import { PauseController } from '../../Framework/Kernel/PauseController';
import {runCleanups} from '../../Framework/Kernel/Contracts';
import type { Module } from '../../Framework/Kernel/Contracts';
import { LifecycleScope } from '../../Framework/Kernel/LifecycleScope';
import { GameSession } from '../Application/GameSession';
import { generateLevel } from '../Config/GeneratedLevel';
import { generateArenaLevel } from '../Config/ArenaConfig';
import {chooseDifficulty,LEVEL_POLICY} from '../Config/DifficultyProfiles';
import type {CompletionMetric,DifficultyProfile} from '../Config/DifficultyProfiles';
import {StorageStore} from '../../Framework/Kernel/StorageStore';
import {PlatformManager} from '../../Framework/Core/Platform/PlatformManager';
import { PlatformRuntime } from '../../Framework/Core/Platform/PlatformRuntime';
import { SubpackageLoader } from '../../Framework/Core/Platform/SubpackageLoader';
import { COLORS, UI_LAYOUT } from '../Config/PresentationConfig';
import { GameRoot } from '../Presentation/GameRoot';
import { CosmeticsLoader } from '../Presentation/CosmeticsLoader';
import { FunctionalPages } from '../Presentation/UI/FunctionalPages';
import { REWARDED_AD_UNITS } from '../Presentation/UI/RewardedAdUnits';
import { ResManager } from '../../Framework/Core/ResManager';
import { TableProjector } from '../Presentation/TableProjector';
import {
    createLabelNode,
    createTextButton,
    createUiNode,
    drawPanel,
    hexColor,
} from '../Presentation/UI/HudView';

const { ccclass, property } = _decorator;

function colorFromHex(hex: string): Color {
    return new Color().fromHEX(hex);
}

@ccclass('GameBootstrap')
export class GameBootstrap extends Component {
    @property(Node) sceneContentRoot: Node | null = null;
    @property(Node) sceneHud: Node | null = null;
    @property(Node) sceneBoardRoot: Node | null = null;
    @property(Node) sceneBackground: Node | null = null;
    @property(Node) sceneBackgroundCanvas: Node | null = null;
    @property(Node) sceneOverlayCanvas: Node | null = null;
    @property(Camera) sceneBackgroundCamera: Camera | null = null;
    @property(Camera) sceneBoardCamera: Camera | null = null;
    @property(Camera) sceneOverlayCamera: Camera | null = null;
    @property(Prefab) legacyBackground: Prefab | null = null;
    @property({ tooltip: '仅在Main内检查第一层UI与第三层背景；关闭后运行原MVP。' }) layoutOnly = false;
    @property({type:Enum(MahjongEntranceStyle),tooltip:'麻将出场：Drop重力落牌，Ripple两侧汇入，Instant立即摆放。后续可替换出场接口。'})
    mahjongEntrance=MahjongEntranceStyle.Drop;
    private startupCover: Node | null = null;
    private managedUiRoot: Node | null = null;
    private skyView: SkyWhiteGameView | null = null;
    private functionalPages: FunctionalPages | null = null;
    private boardArt: MahjongArt | undefined;
    private runtime: RuntimeLifecycle | null = null;
    private backgroundInstance: Node | null = null;
    private tableBgOverlay: Sprite | null = null;
    private authoredHud: Node | null = null;
    private authoredAssets = new LifecycleScope();
    private static owner: GameBootstrap | null = null;
    private readonly projector = new TableProjector();
    private diagnosticsEnabled = false;
    private lifetime = new LifecycleScope();
    private session: GameSession | null = null;
    private gameRoot: GameRoot | null = null;
    private contentRoot: Node | null = null;
    private uiCanvasNode: Node | null = null;
    private tableRoot: Node | null = null;
    private backgroundRoot: Node | null = null;
    private viewport: ViewportService | null = null;
    private readonly cameras: Camera[] = [];
    private pauses: PauseController | null = null;
    private sceneLifetime = new LifecycleScope();
    private errorLifetime = new LifecycleScope();
    private diagnosticsObject: object | null = null;
    private generation = 0;
    private backgrounded = false;
    private nextStartupFault: 'init' | 'start' | null = null;
    private diagnosticReportFrames = 0;
    @property({tooltip:'普通关牌量上限：108、132或190。'}) maxTiles:number=LEVEL_POLICY.maxTiles;
    @property({tooltip:'默认激励视频广告位ID（复活、扩槽、擂台开局）；四种道具使用各自广告位。'}) reviveAdUnitId = REWARDED_AD_UNITS.other;
    private sessionCounter = 0;
    private progressStore:StorageStore|null=null;
    private levelNumber=1;
    private normalProgress:NormalProgressSync|null=null;
    private normalProgressLegacy=0;
    private normalProgressSyncing?:Promise<void>;
    private normalCompleted:number|undefined;
    private levelSeed=20261105;
    private history:CompletionMetric[]=[];
    private currentProfile:DifficultyProfile|null=null;
    private driving = false;
    private tableVisible = false;
    private currentFps = 60;
    private tableIdleSeconds = 0;
    private gcTimer: ReturnType<typeof setTimeout> | null = null;
    private comboFxTimer: ReturnType<typeof setTimeout> | null = null;
    private prefetchTimer: ReturnType<typeof setTimeout> | null = null;
    private starting = false;
    private retrying = false;
    private gameCleaned = false;
    private sceneCleaned = false;
    private owns = false;
    private lifecycleToken: symbol | null = null;

    protected onLoad(): void {
        if (this.owns) return;
        this.owns = true;
        if (!this.layoutOnly) {
            if (this.sceneHud) this.sceneHud.active = false;
            if (this.sceneBoardRoot) this.sceneBoardRoot.active = false;
            if (this.sceneBackground) this.sceneBackground.active = false;
            this.showStartupCover(0);
        }
        const token = GameAppLifecycle.tryClaim();
        if (token) {
            this.becomeOwner(token);
            return;
        }
        void GameAppLifecycle.waitForClaim().then(next => {
            if (!this.owns) return;
            if (!next) {
                this.owns = false;
                this.enabled = false;
                console.error('[GAME-UI-01] Duplicate GameBootstrap driver');
                return;
            }
            this.becomeOwner(next);
        }).catch(error => {
            if (!this.owns) return;
            this.owns = false;
            this.enabled = false;
            console.error('[GAME-UI-01] scene ownership wait failed', error);
        });
    }

    private showStartupCover(progress: number): void {
        if (!this.sceneContentRoot) return;
        if (!this.startupCover) {
            const root=createUiNode(this.sceneContentRoot,'StartupLoadingCover',3000,3000);
            drawPanel(root.addComponent(Graphics),3000,3000,'#000000','#000000',0);
            const title=createLabelNode(root,'StartupTitle','正在加载资源…',28,hexColor('#FFFFFF'),600,60);
            title.node.setPosition(0,20,0);
            const track=createUiNode(root,'StartupTrack',440,18);track.setPosition(0,-45,0);
            drawPanel(track.addComponent(Graphics),440,18,'#1D3448','#1D3448',9);
            const fill=createUiNode(root,'StartupFill',1,12);fill.setPosition(-216,-45,0);fill.addComponent(Graphics);
            this.startupCover=root;
        }
        const fill=this.startupCover.getChildByName('StartupFill')!,width=Math.max(1,432*progress);
        fill.setPosition(-216+width/2,-45,0);
        drawPanel(fill.getComponent(Graphics)!,width,12,'#46B9FF','#46B9FF',6);
        this.startupCover.setSiblingIndex(this.sceneContentRoot.children.length-1);
    }
    private clearStartupCover(): void {
        if(this.startupCover&&isValid(this.startupCover,true))this.destroyOwnedNode(this.startupCover);
        this.startupCover=null;
    }

    private becomeOwner(token: symbol): void {
        if (!this.owns || !GameAppLifecycle.owns(token)) return;
        this.lifecycleToken = token;
        GameBootstrap.owner = this;
        try {
            if (sys.platform === sys.Platform.WECHAT_GAME) {
                console.info('[MajingPerf]', {
                    tier: (globalThis as { __majingDeviceTier?: string }).__majingDeviceTier ?? 'high',
                    maxDpr: (globalThis as { __majingMaxDpr?: number }).__majingMaxDpr ?? 0,
                    isIOSHighPerformanceMode: !!(globalThis as { isIOSHighPerformanceMode?: boolean }).isIOSHighPerformanceMode,
                    dpr: screen.devicePixelRatio,
                    width: screen.windowSize.width,
                    height: screen.windowSize.height,
                });
            }
            view.setDesignResolutionSize(720, 1280, ResolutionPolicy.SHOW_ALL);
            this.disableLegacySceneNodes();
            this.diagnosticsEnabled = DEBUG && this.readDiagnosticsSwitch();
            if (DEBUG) profiler.hideStats();
            if (DEBUG && this.diagnosticsEnabled && typeof window !== 'undefined') {
                if (window.location.search.includes('r03fault=init')) this.nextStartupFault = 'init';
                else if (window.location.search.includes('r03fault=start')) this.nextStartupFault = 'start';
            }
            this.composeGame();
            if (!this.layoutOnly) void this.startApp();
        } catch (error) {
            console.error('[R0] scene composition failed', error);
            this.cleanupGame();
            this.cleanupScene();
            this.showError(error);
        }
    }

    private syncDynamicFrameRate(dt = 0): void {
        if (sys.platform !== sys.Platform.WECHAT_GAME) return;
        const tier = (globalThis as { __majingDeviceTier?: string }).__majingDeviceTier ?? 'high';
        // 避免云测 3-6 秒自动点击或对局思考期间反复 60/30 FPS 切换触发 Android VSync 卡顿（Jank）：
        // 连续无操作满 15 秒后再平滑降为 30 FPS，操作/动效时立刻回 60 FPS 并重置计时。
        if (!this.tableVisible) {
            this.tableIdleSeconds = 0;
        } else if (this.gameRoot?.isBusyMotion) {
            this.tableIdleSeconds = 0;
        } else if (dt > 0) {
            this.tableIdleSeconds += Math.min(dt, 0.25);
        }
        const throttleIdle = tier === 'low' || tier === 'mid';
        const desired = this.tableVisible && (!throttleIdle || this.tableIdleSeconds < 15) ? 60 : 30;
        if (desired === this.currentFps) return;
        this.currentFps = desired;
        game.frameRate = desired;
        PlatformRuntime.Instance.setPreferredFramesPerSecond(desired);
    }

    protected update(dt: number): void {
        if (!this.driving) return;
        try {
            App.Instance.update(Math.min(dt, 0.25));
            this.gameRoot?.update(dt);
            this.functionalPages?.update(dt);
            this.syncDynamicFrameRate(dt);
            if (DEBUG && this.diagnosticsEnabled && this.diagnosticReportFrames > 0 && --this.diagnosticReportFrames === 0) {
                this.reportDiagnostics();
            }
        } catch (error) {
            console.error('[R0] frame update failed', error);
        }
    }

    protected onDestroy(): void {
        if (!this.owns) return;
        this.owns = false;
        this.generation++;
        const token = this.lifecycleToken;
        this.lifecycleToken = null;
        if (GameBootstrap.owner === this) GameBootstrap.owner = null;
        this.driving = false;
        if (this.gcTimer !== null) { clearTimeout(this.gcTimer); this.gcTimer = null; }
        if (this.comboFxTimer !== null) { clearTimeout(this.comboFxTimer); this.comboFxTimer = null; }
        if (this.prefetchTimer !== null) { clearTimeout(this.prefetchTimer); this.prefetchTimer = null; }
        if (game && typeof game.off === 'function') {
            game.off(Game.EVENT_HIDE, this.hide, this);
            game.off(Game.EVENT_SHOW, this.show, this);
        }
        // 中文注释：编辑器停播会将Component字段置null；异步清理只使用此刻捕获的普通对象/句柄。
        const root=this.gameRoot,pages=this.functionalPages,assets=this.authoredAssets,lifetime=this.lifetime,sceneScope=this.sceneLifetime,errorScope=this.errorLifetime,viewport=this.viewport,pauses=this.pauses;
        const background=this.backgroundInstance;
        const diagnostics=this.diagnosticsObject,global=globalThis as typeof globalThis&{__R0__?:object};
        if(diagnostics&&global.__R0__===diagnostics)delete global.__R0__;this.diagnosticsObject=null;
        this.applyTableBgOverlay(null);
        this.tableBgOverlay=null;
        this.backgroundInstance=null;
        this.gameRoot=null;this.functionalPages=null;this.session=null;this.skyView=null;this.runtime=null;this.viewport=null;this.pauses=null;
        const close = async (): Promise<void> => {
            let cleanupError:unknown;
            try{runCleanups('Game owners teardown',[
                ()=>CosmeticsLoader.Instance.releaseAll(),
                ()=>root?.unmount(),()=>pages?.dispose(),()=>assets?.dispose(),
                ()=>{if(isValid(background, true)){background!.active=false;background!.removeFromParent();background!.destroy();}},
            ]);}catch(error){cleanupError=error;}
            try{await App.Instance.dispose();}
            finally{runCleanups('Scene owners teardown',[()=>lifetime?.dispose(),()=>sceneScope?.dispose(),()=>errorScope?.dispose(),()=>viewport?.dispose(),()=>pauses?.dispose()]);}
            if(cleanupError)throw cleanupError;
        };
        if (token) {
            void GameAppLifecycle.release(token, close).catch(error => {
                console.error('[GAME-UI-01] scene close failed', error);
            });
        } else {
            void close().catch(error => console.error('[GAME-UI-01] unowned scene close failed', error));
        }
    }

    private readonly hide = (): void => {
        this.backgrounded = true;
        this.pauses?.set('background', true);
    };

    private readonly show = (): void => {
        this.backgrounded = false;
        this.pauses?.set('background', false);
        if (this.normalProgress && !this.normalProgress.isRestored) {
            void this.syncNormalProgressInBackground(this.normalProgress, Math.max(this.normalProgressLegacy, this.normalCompleted ?? 0, this.levelNumber - 1));
        } else {
            void this.normalProgress?.flush().catch(()=>console.warn('[NormalProgress] 同步待重试'));
        }
    };

    private readDiagnosticsSwitch(): boolean {
        if (typeof window === 'undefined' || !window.location) return false;
        return window.location.search.includes('r01diag=1');
    }

    private installReadOnlyDiagnostics(): void {
        const diagnostics = {
            getSnapshot: () => this.session?.getSnapshot() ?? null,
            metrics: () => this.gameRoot?.getPerformanceMetrics() ?? null,
            lastSample: () => this.gameRoot?.getLastTouchSample() ?? null,
            samples: () => this.gameRoot?.getTouchSamples() ?? [],
            resources: () => this.gameRoot?.getBoardResourceCounts() ?? null,
            timing: () => this.gameRoot?.getTimingStats() ?? null,
            reinit: () => this.retry(),
            failStartup: () => {
                if (!this.owns || this.starting || this.retrying) return Promise.resolve();
                const generation = ++this.generation;
                this.driving = false;
                this.releaseBackground();
                return App.Instance.dispose()
                    .catch(error => console.error('[R01] diagnostic startup dispose failed', error))
                    .then(() => {
                        if (!this.owns || this.generation !== generation) return;
                        this.cleanupGame();
                        this.cleanupScene();
                        this.showError(new Error('diagnostic startup failure'));
                    });
            },
            restart: () => {
                if (!this.owns || !this.driving) return;
                const snapshot = this.session?.getSnapshot();
                if (this.session && snapshot) {
                    this.session.dispatch({ kind: 'restart', sessionId: snapshot.sessionId });
                }
            },
            layout: () => {
                const camera = this.projector.getCamera();
                const physicalSize = screen.windowSize;
                const dpr = screen.devicePixelRatio;
                return {
                    projectorScale: this.projector.scale,
                    projectorOffset: this.projector.contentOffset,
                    visible: view.getVisibleSize(),
                    frame: { width: physicalSize.width / dpr, height: physicalSize.height / dpr },
                    viewport: view.getViewportRect(),
                    camera: camera ? {
                        orthoHeight: camera.orthoHeight,
                        x: camera.node.position.x,
                        y: camera.node.position.y,
                    } : null,
                };
            },
            designToCss: (x: number, y: number) => {
                const ui = this.projector.designToUi(x, y);
                const viewport = view.getViewportRect();
                const screenX = ui.x * view.getScaleX() + viewport.x;
                const screenY = ui.y * view.getScaleY() + viewport.y;
                const height = typeof window !== 'undefined' ? window.innerHeight : 1280;
                return { x: screenX, y: height - screenY };
            },
        };
        Object.defineProperty(globalThis, '__R0__', {
            value: diagnostics,
            configurable: true,
            enumerable: false,
            writable: false,
        });
        this.diagnosticsObject = diagnostics;
    }

    private mountLegacyBackground(): void {
        if (this.sceneHud || !this.backgroundRoot || !this.legacyBackground) return;
        const node = this.backgroundInstance = instantiate(this.legacyBackground);
        const applyLayer = (child: Node): void => {
            child.layer = Layers.Enum.UI_3D;
            for (const descendant of child.children) applyLayer(descendant);
        };
        applyLayer(node);
        node.setPosition(0, 0, 0);
        this.backgroundRoot.addChild(node);
    }

    private releaseBackground(): void {
        if (this.backgroundInstance?.isValid) this.destroyOwnedNode(this.backgroundInstance);
        this.backgroundInstance = null;
    }

    private createSession(): GameSession {
        const make=(number:number,seed:number,history:readonly CompletionMetric[])=>this.makeNormalLevel(number,seed,history);
        const level=make(this.levelNumber,this.levelSeed,this.history);
        let lastCompletion:CompletionMetric|null=null;
        const session=new GameSession({level,nextSessionId:()=> 'r0-'+(++this.sessionCounter),nowMs:()=>Date.now(),
            nextLevel:(current,stats)=>{
                const number=current.generation!.levelNumber+1;
                const metric={level:number-1,tier:current.generation!.difficulty,seconds:stats.seconds,moves:stats.moves};
                lastCompletion=metric;
                return make(number,(Math.imul(current.generation!.seed,1664525)+1013904223)|0,this.history.concat(metric).slice(-3));
            }});
        session.subscribe(result=>{
            const snapshot=result.snapshot;
            if (snapshot.mode !== 'normal') {
                if(snapshot.mode==='daily'&&snapshot.phase==='Won')this.functionalPages?.recordDailyWin(snapshot);
                if(snapshot.phase==='Won'||snapshot.arenaOutcome?.outcome==='won')this.functionalPages?.recordArenaWin(snapshot);
                return;
            }
            if(result.events.some(event=>event.kind==='combination-resolved'&&event.payload.counted))this.functionalPages?.recordNormalMeld();
            if(snapshot.phase==='Won') {
                lastCompletion={level:snapshot.levelNumber!,tier:snapshot.generation!.difficulty,seconds:snapshot.elapsedSeconds,moves:snapshot.moveCount};
                this.normalCompleted=Math.max(this.normalCompleted??0,lastCompletion.level);
                const sync=this.normalProgress;
                if(sync){
                    const completedLevel=lastCompletion.level;
                    const report=sync.isRestored
                        ?sync.record(completedLevel)
                        :this.syncNormalProgressInBackground(sync,Math.max(this.normalProgressLegacy,completedLevel)).then(()=>sync.isRestored?sync.record(completedLevel):Promise.reject(Error('进度尚未恢复')));
                    void report.catch(()=>this.skyView?.showToast('进度同步未完成，请联网后重试'));
                }
                this.functionalPages?.recordWin(lastCompletion.level,lastCompletion.seconds,snapshot.sessionId);
            }
            if(snapshot.levelNumber!==this.levelNumber){
                if(lastCompletion)this.history=this.history.concat(lastCompletion).slice(-3);
                this.levelNumber=snapshot.levelNumber!;
                // 从不可变关卡内容版本读取种子，后续重开/刷新保持同局。
                this.levelSeed=snapshot.generation!.seed;this.currentProfile=snapshot.generation!.profile??null;
                if(this.progressStore){this.progressStore.set('progress',{level:this.levelNumber,seed:this.levelSeed,history:this.history,profile:this.currentProfile,generationVersion:LEVEL_POLICY.normalProfileVersion});void this.progressStore.flush().catch(error=>{console.error('[LEVEL] progress save failed',error);this.skyView?.showToast('进度保存失败，本次仍可继续');});}
            }
        });
        return session;
    }
    private makeNormalLevel(number=this.levelNumber,seed=this.levelSeed,history:readonly CompletionMetric[]=this.history) {
        const cap=[108,132].includes(this.maxTiles)?this.maxTiles:LEVEL_POLICY.maxTiles;
        const profile=number!==1&&number===this.levelNumber&&this.currentProfile?{...this.currentProfile,tiles:Math.min(this.currentProfile.tiles,cap)}:chooseDifficulty(number,history,cap);
        let error:unknown;for(let i=0;i<4;i++)try{return generateLevel(number,(seed+i*7919)|0,profile).level;}catch(e){error=e;}
        throw error;
    }
    private async loadProgress():Promise<void>{
        const store=new StorageStore(PlatformManager.Instance.adapter,'majing.endless.v1');
        try{
            await store.init();const value=store.get<{level:number;seed:number;history:CompletionMetric[];profile?:DifficultyProfile;generationVersion?:string}|null>('progress',null);
            if(value){if(!Number.isSafeInteger(value.level)||value.level<1||!Number.isInteger(value.seed)||!Array.isArray(value.history))throw Error('Invalid saved progress');
                if(value.profile&&value.generationVersion===LEVEL_POLICY.normalProfileVersion&&value.level!==1){const p=value.profile;if(!Number.isInteger(p.tier)||p.tier<0||p.tier>4||!Number.isInteger(p.tiles)||p.tiles<48||p.tiles>LEVEL_POLICY.maxTiles||(p.tiles!==LEVEL_POLICY.maxTiles&&p.tiles%12!==0)||![p.gapRatio,p.backRatio,p.edgeRatio,p.scatter].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||p.backRatio+p.edgeRatio>1||!Number.isFinite(p.angle)||p.angle<0||p.angle>45)throw Error('Invalid saved profile');this.currentProfile={...p};}
                this.levelNumber=value.level;this.levelSeed=value.seed;this.history=value.history.filter(h=>Number.isSafeInteger(h.level)&&h.level>0&&Number.isInteger(h.tier)&&h.tier>=0&&h.tier<=4&&Number.isFinite(h.seconds)&&h.seconds>0&&h.seconds<=LEVEL_POLICY.maxRoundSeconds&&Number.isInteger(h.moves)&&h.moves>0).slice(-3);}
            this.progressStore=store;
        }catch(error){console.error('[LEVEL] progress unavailable; using session progress',error);this.progressStore=null;}
        let sync:NormalProgressSync|null=null;
        try{sync=this.normalProgress=createNormalProgressSync(PlatformManager.Instance.adapter);}
        catch(error){console.warn('[NormalProgress] 云存档初始化暂不可用，先使用本地进度进入大厅',error);this.normalProgress=null;}
        if(sync){
            this.lifetime.add(()=>sync.dispose());
            const prefs=new StorageStore(PlatformManager.Instance.adapter,'majing.functional.v1');
            let savedCompleted=0;
            try{await prefs.init();savedCompleted=prefs.get<number>('completed',0);}
            catch(error){console.warn('[NormalProgress] 本地功能存档读取失败，先按本地关卡进度启动',error);}
            const legacy=Math.max(this.levelNumber-1,Number.isSafeInteger(savedCompleted)&&savedCompleted>=0?savedCompleted:0);
            this.normalProgressLegacy=legacy;
            this.normalCompleted=legacy;
            // 启动阶段不阻塞等待云函数，先用本地进度秒进大厅，云端合并结果到达后再无感刷新。
            void this.syncNormalProgressInBackground(sync,legacy);
        }
    }
    private syncNormalProgressInBackground(sync:NormalProgressSync,legacy:number):Promise<void>{
        if(this.normalProgressSyncing)return this.normalProgressSyncing;
        const generation=this.generation;
        const task=(async()=>{
            try{
                const restored=await sync.restore(legacy);
                if(!this.owns||this.generation!==generation||this.normalProgress!==sync)return;
                const latest=this.tableVisible?Math.max(restored,this.normalCompleted??0):restored;
                this.normalCompleted=latest;
                const prefs=new StorageStore(PlatformManager.Instance.adapter,'majing.functional.v1');
                try{await prefs.init();prefs.set('completed',latest);await prefs.flush();}
                catch(error){console.warn('[NormalProgress] 同步回写功能存档失败',error);}
                const target=latest+1;
                if(!this.tableVisible&&target!==this.levelNumber){
                    this.levelNumber=target;
                    this.levelSeed=(Math.imul(target,1664525)+1013904223)|0;
                    this.currentProfile=null;
                    this.history=[];
                    if(this.progressStore){
                        this.progressStore.set('progress',{level:this.levelNumber,seed:this.levelSeed,history:this.history,profile:this.currentProfile,generationVersion:LEVEL_POLICY.normalProfileVersion});
                        void this.progressStore.flush().catch(error=>console.warn('[NormalProgress] 同步回写关卡存档失败',error));
                    }
                }
                this.functionalPages?.syncNormalProgress(latest);
            }catch(error){
                console.warn('[NormalProgress] 启动后台云同步待重试',error);
            }
        })().finally(()=>{if(this.normalProgressSyncing===task)this.normalProgressSyncing=undefined;});
        this.normalProgressSyncing=task;
        return task;
    }

    private composeGame(): void {
        this.gameCleaned = false;
        this.buildScene();
        this.pauses = new PauseController();
        this.runtime = new RuntimeLifecycle({ pauses: this.pauses, audio: this.sceneHud ? AudioSystem.Instance : undefined,
            shouldSuspendAudio: reasons => reasons.some(reason => reason === 'background' || reason.startsWith('reward-ad:')),
            onError: error => console.error('[SKY-GAME] lifecycle', error) });
        this.viewport = new ViewportService({ width: 720, height: 1280 }, () => {
            const metrics = PlatformRuntime.Instance.readWindow();
            if (!metrics?.menu) return 0;
            // 中文注释：微信胶囊从屏幕顶部量起，先换成同一物理像素坐标，再扣除安全区已留的空间。
            const scale = view.getScaleY();
            const visible = view.getVisibleSize(), origin = view.getVisibleOrigin(), safe = sys.getSafeAreaRect(false);
            const safeTop = Math.min(origin.y + visible.height, safe.y + safe.height);
            const capsuleBottom = screen.windowSize.height - (metrics.menu.top + metrics.menu.height + 8) * metrics.pixelRatio;
            return Math.max(0, safeTop - (capsuleBottom - view.getViewportRect().y) / scale);
        });
        this.viewport.start();
        this.viewport.applyContent(this.contentRoot!);
        if (this.sceneHud) {
            this.projector.setArtBoard(SKY_BOARD);
            this.viewport.subscribe(() => this.refreshAuthoredScene());
            this.refreshAuthoredScene();
        }
        this.lifetime = new LifecycleScope();
        if (this.layoutOnly) return; // 中文注释：场景排版检查不创建局、不生成牌面或输入。
        this.session = this.createSession();
        if (!this.sceneHud) this.createGameRoot();
        if (this.diagnosticsEnabled) this.installReadOnlyDiagnostics();
    }

    private createGameRoot(): void {
        const boardCamera = this.sceneContentRoot && this.sceneBoardCamera;
        this.gameRoot = new GameRoot({
            boardArt: this.boardArt,
            entranceFactory:()=>createMahjongEntrance(this.mahjongEntrance),
            contentRoot: this.contentRoot!,
            tableRoot: this.tableRoot!,
            projector: this.projector,
            viewport: this.viewport ?? undefined,
            cameras: boardCamera ? [boardCamera] : this.cameras,
            cameraUnits: boardCamera ? undefined : [1, 0.01, 1],
            pauses: this.pauses ?? undefined,
            onFailure: (snapshot, showFallback) => this.functionalPages?.showFailure(snapshot, showFallback) ?? false,
            onVictory: snapshot => snapshot.mode==='daily'?(this.functionalPages?.showDailyVictory(snapshot)??false):(this.functionalPages?.showArenaVictory(snapshot)??false),
            onSelection: () => { this.tableIdleSeconds = 0; this.functionalPages?.onSelection(); },
            diagnostics: this.diagnosticsEnabled,
            inputRect: this.boardArt?{x:PILE_TABLE.left,y:PILE_TABLE.top,width:PILE_TABLE.right-PILE_TABLE.left,height:PILE_TABLE.bottom-PILE_TABLE.top}:this.sceneHud ? SKY_BOARD : undefined,
            meldLanding:(index,progress)=>this.skyView?.meldLanding(index,progress),
            resetMeldLanding:()=>this.skyView?.resetMeldLanding(),
            comboMeldTarget: (index,root)=>this.skyView!.meldFxTarget(index,root),
            effectTargets: this.sceneHud ? { buffer: skyBufferTarget, meld: { x: 360, y: SKY_MELD.y } } : undefined,
            createViews: this.sceneHud ? (parent, projector, restart) => {
                const view = this.skyView = new SkyWhiteGameView(parent, this.authoredHud!, projector, this.pauses!, restart, this.boardArt!, {
                    rules: () => this.functionalPages?.openRules(),
                    huRules: () => this.functionalPages?.openHuRules(),
                    pause: () => this.functionalPages?.openPause(),
                    expandBuffer: () => this.functionalPages?.requestBufferExpansion(),
                    tool: tool => this.functionalPages?.requestTool(tool),
                    toolStock: tool => this.functionalPages?.toolStock(tool)??{expiring:0,arena:0,global:0},
                });
                return { hud: view,
                    buffer: { render: snapshot => view.renderBuffer(snapshot), dispose: () => {} },
                    meld: { render: snapshot => view.renderMeld(snapshot), dispose: () => {} } };
            } : undefined,
        });
        this.managedUiRoot?.setSiblingIndex(this.contentRoot!.children.length - 1);
    }

    private async loadAuthoredViews(current: () => boolean, captureOwners: () => void, preparingDaily: boolean): Promise<void> {
        if (!this.sceneHud || !this.sceneBackground) return;
        // 中文注释：Main直接保存本地可编辑UI；禁止按历史预览再次加载/替换布局。
        const assets = this.authoredAssets = new LifecycleScope();captureOwners();
        if (this.sceneHud.getChildByName('TopHud')) {
            const art = await loadMahjongArt(assets, !preparingDaily);
            if (!current() || !assets.isActive) return;
            this.boardArt = art;
            this.authoredHud = this.sceneHud;
            this.createGameRoot();captureOwners();
            return;
        }
        for (const [path, parent, isHud] of [
            ['GameHUD', this.sceneHud, true], ['SkyBackground', this.sceneBackground, false],
        ] as const) {
            const handle = await ResManager.Instance.acquire(path, Prefab,
                { bundle: 'game-ui', scope: assets, timeoutMs: 15000 });
            if (!current() || !assets.isActive) { handle.release(); return; }
            const node = instantiate(handle.value);
            // 该回收在handle之后登记，LIFO保证实例先销毁，资源后释放。
            assets.add(() => this.destroyOwnedNode(node));
            parent.addChild(node);
            if (isHud) this.authoredHud = node;
        }
        if (!current()) return;
        this.createGameRoot();captureOwners();
        await this.skyView?.loadArt();
    }

    private async startApp(): Promise<void> {
        if (this.starting || !this.owns) return;
        this.starting = true;
        const generation = this.generation;
        const current = (): boolean => this.owns && this.generation === generation;
        let session = this.session;
        const scope = this.lifetime;
        if (!session) {
            this.starting = false;
            return;
        }
        let ownedRoot=this.gameRoot,ownedAssets=this.authoredAssets,ownedPages: FunctionalPages | null = null;
        const captureOwners=():void=>{ownedRoot=this.gameRoot;ownedAssets=this.authoredAssets;};
        const gameModule: Module = {
            dependencies: ['resources', 'timers', 'presentation', 'runtime', ...(this.managedUiRoot ? ['ui'] : [])],
            init: async () => {
                this.injectStartupFault('init');
                await this.loadProgress();
                if (!current()) return;
                session!.dispose();
                session = this.session = this.createSession();
            },
            start: async () => {
                if (!current()) return;
                if (this.sceneHud) {
                    let entered = false;
                    let uiCardsLoading: Promise<void> | undefined;
                    const authoredHud = this.sceneHud, table = this.tableRoot!;
                    scope.add(CosmeticsLoader.Instance.onBeforeReleaseGameplay(() => {
                        this.applyTableBgOverlay(null);
                        ownedRoot?.applyCosmetics(null, null, null, null, null);
                        this.skyView?.setTileBackSkin(null);
                        this.skyView?.setSpecialTiles(null, null);
                    }));
                    const applyGameplayCosmetics = (): void => {
                        const active = ownedPages?.activeGameplayCosmetics();
                        if (!active) return;
                        this.skyView?.setTileBackSkin(active.tileBack);
                        this.skyView?.setSpecialTiles(CosmeticsLoader.Instance.currentGameplayAssets?.specialTilesAtlas ?? null, active.blessingSkin);
                        void CosmeticsLoader.Instance.loadGameplaySet(active.tileBack, active.tableBg).then(assets => {
                            if (!current() || !this.tableVisible || !assets) return;
                            const latest = ownedPages?.activeGameplayCosmetics() ?? active;
                            this.applyTableBgOverlay(assets.tableBgFrame);
                            ownedRoot?.applyCosmetics(assets.tileBackTexture, assets.tileBackPalette, assets.specialTilesAtlas, latest.blessingSkin, latest.tileBack);
                            this.skyView?.setTileBackSkin(latest.tileBack);
                            this.skyView?.setSpecialTiles(assets.specialTilesAtlas, latest.blessingSkin);
                        });
                    };
                    scope.add(PlatformRuntime.Instance.subscribeMemoryWarning(level => {
                        if (!current()) return;
                        const severe = level >= 10;
                        ownedRoot?.trimMemory(severe);
                        if (severe && this.tableVisible) {
                            ResManager.Instance.releaseBundle('game-daily');
                            ResManager.Instance.releaseBundle('game-arena');
                        } else if (severe && !this.tableVisible) {
                            CosmeticsLoader.Instance.releaseAll();
                        }
                    }));
                    const loadComboFx = (): void => {
                        if (!this.boardArt) return;
                        if (this.comboFxTimer !== null) clearTimeout(this.comboFxTimer);
                        // 错峰 350ms 预热连击特效与语音，避免与开局物理发牌首帧撞车造成单帧卡顿。
                        this.comboFxTimer = setTimeout(() => {
                            this.comboFxTimer = null;
                            if (current() && this.boardArt) void ownedRoot?.loadComboFx(this.boardArt);
                        }, 350);
                    };
                    const ensureUiCards = async (): Promise<void> => {
                        const art = this.boardArt, owner = ownedAssets;
                        if (!art || art.uiCards || !owner) return;
                        uiCardsLoading ??= loadMahjongUiCards(owner).then(uiCards => {
                            if (!current() || !owner.isActive || this.boardArt !== art) return;
                            this.skyView?.bindUiCards(uiCards);
                            this.boardArt = { ...art, uiCards };
                        }).finally(() => { uiCardsLoading = undefined; });
                        await uiCardsLoading;
                    };
                    const loadDailyExtras = async (roundId: string): Promise<void> => {
                        const playingRound = () => current() && table.active && session!.getSnapshot().roundId === roundId;
                        if (!playingRound()) return;
                        try {
                            await ensureUiCards();
                        } catch (error) {
                            if (playingRound()) console.warn('[MAHJONG] deferred HUD cards unavailable', error);
                        }
                        if (playingRound()) loadComboFx();
                    };
                    const setTableVisible = (visible: boolean): void => {
                        const wasVisible = this.tableVisible;
                        this.tableVisible = visible;
                        this.tableIdleSeconds = 0;
                        authoredHud.active = table.active = visible;
                        if (this.sceneBoardCamera) this.sceneBoardCamera.enabled = visible;
                        if(this.sceneBackground)this.sceneBackground.active=visible;
                        this.syncDynamicFrameRate(0);
                        if (this.gcTimer !== null) { clearTimeout(this.gcTimer); this.gcTimer = null; }
                        if (visible) {
                            // 进 3D 牌局时按需加载当前装扮三件套（自动先释放 UI/衣橱图集保持显存 <= 1.2 MB 互斥）。
                            applyGameplayCosmetics();
                            if (!wasVisible) {
                                // 仅释放已退出的远程大厅/地图 Bundle，不在此刻同步 triggerGC，避免发牌首帧 BigJank。
                                ResManager.Instance.releaseBundle('game-daily');
                                ResManager.Instance.releaseBundle('game-arena');
                            }
                        } else {
                            CosmeticsLoader.Instance.releaseGameplaySet();
                            if (wasVisible) {
                                // 退回静态首页/结算页后再延迟 500ms 触发 GC，避开场景切换敏感帧。
                                this.gcTimer = setTimeout(() => {
                                    this.gcTimer = null;
                                    if (this.owns && !this.tableVisible) PlatformRuntime.Instance.triggerGC();
                                }, 500);
                            }
                        }
                        if(visible && session!.getSnapshot().mode==='daily'){
                            const roundId=session!.getSnapshot().roundId;
                            // 空底槽无需完整牌图。地图退场后，在发牌期间加载底槽牌图和组合特效。
                            director.once(Director.EVENT_END_FRAME,()=>{
                                void loadDailyExtras(roundId);
                            });
                        }
                    };
                    setTableVisible(false);
                    const ensureMounted = async (preparingDaily=false): Promise<void> => {
                        if (entered) {
                            if (!preparingDaily) {
                                await ensureUiCards();
                                if (current()) loadComboFx();
                            }
                            return;
                        }
                        try {
                            await this.loadAuthoredViews(current, captureOwners, preparingDaily);
                            if(!current())return;
                            const root=ownedRoot;if(!root)throw Error('Game views unavailable');
                            // 首进每日挑战直接构造每日牌局，避免先构造待替换的普通局牌桌。
                            root.refreshViewport();root.mount(session!,scope,!preparingDaily);
                            // 装饰与语音不阻塞开局。未就绪时GameRoot使用基础反馈，退出由其作用域取消。
                            if(!preparingDaily)loadComboFx();
                            if(!current())return;
                            entered=true;
                        } catch(error) {
                            if(!current())return;
                            const failedRoot=ownedRoot,failedAssets=ownedAssets;
                            this.gameRoot=ownedRoot=null;this.boardArt=undefined;this.authoredHud=this.skyView=null;
                            runCleanups('Round load rollback',[()=>failedRoot?.unmount(),()=>failedAssets?.dispose()]);throw error;
                        }
                    };
                    ownedPages = this.functionalPages = new FunctionalPages({
                        canvas: this.uiCanvasNode!, viewport: this.viewport!, pauses: this.pauses!,
                        storage: PlatformManager.Instance.adapter,
                        snapshot: () => session!.getSnapshot(),
                        normalLevel: () => this.levelNumber,
                        normalCompleted: () => this.normalCompleted,
                        arenaTest: DEBUG && PlatformManager.Instance.adapter.kind==='web' && typeof window!=='undefined' && new URLSearchParams(window.location.search).get('arenaTest')==='1',
                        restart: () => ownedRoot?.restart() ?? false,
                        revive: (id, revision) => ownedRoot?.revive(id, revision) ?? false,
                        expandBuffer: (id, capacity) => ownedRoot?.expandBuffer(id, capacity) ?? false,
                        canUseTool: tool => ownedRoot?.canUseTool(tool) ?? false,
                        applyTool: tool => ownedRoot?.applyRewardedTool(tool) ?? false,
                        reviveAdUnitId: this.reviveAdUnitId,
                        onBalanceChanged: balance => this.skyView?.setStarBalance(balance.stars),
                        onToolStockChanged: () => this.skyView?.refreshToolBadges(),
                        onNormalStarReward: (sessionId,text)=>ownedRoot?.setNormalStarReward(sessionId,text),
                        revivalTest: DEBUG && PlatformManager.Instance.adapter.kind === 'web' && typeof window !== 'undefined'
                            ? new URLSearchParams(window.location.search).get('reviveTest') ?? undefined : undefined,
                        leaveFailedRound: () => ownedRoot?.leaveFailedRound(),
                        leaveDailyRound: roundId => ownedRoot?.leaveDailyRound(roundId),
                        releaseTableEffects: () => ownedRoot?.releaseComboFx(),
                        start: async () => {
                            const wasEntered=entered;await ensureMounted();if(!current())return;
                            this.skyView?.setArenaTargetScore(null);
                            const snapshot=session!.getSnapshot();
                            if(snapshot.mode!=='normal'||snapshot.levelNumber!==this.levelNumber) {
                                const result=session!.dispatch({kind:'start-round',sessionId:snapshot.sessionId,mode:'normal',roundId:'normal-'+(this.sessionCounter+1),level:this.makeNormalLevel()});
                                if(!result.accepted)throw Error('Normal round restore failed');
                            }else if(wasEntered&&!ownedRoot?.restart())throw Error('Round restart failed');
                        },
                        startArena: async (ticket, challengeTargetScore = null) => {
                            const generated=generateArenaLevel(ticket.seed,ticket.id);
                            await ensureMounted();if(!current())throw Error('Game view closed');
                            this.skyView?.setArenaTargetScore(challengeTargetScore);
                            const snapshot=session!.getSnapshot();
                            const result=session!.dispatch({kind:'start-round',sessionId:snapshot.sessionId,level:generated.level,mode:'arena',roundId:ticket.id});
                            if(!result.accepted)throw Error('Arena round rejected');
                        },
                        startDaily: async ticket => {
                            const generated=generateDailyLevel(ticket.seed,ticket.tier??0);await ensureMounted(true);if(!current())throw Error('页面已关闭');
                            this.skyView?.setArenaTargetScore(null);
                            const snap=session!.getSnapshot();const r=session!.dispatch({kind:'start-round',sessionId:snap.sessionId,mode:'daily',roundId:ticket.id,level:generated.level});
                            if(!r.accepted)throw Error('每日牌局启动失败');
                        },
                        finishArena: reason => ownedRoot?.finishArena(reason)??false,
                        setTableVisible,
                        showToast: message => this.skyView?.showToast(message),
                    });
                    await ownedPages.start();
                    if (!current()) return;
                } else {
                    const root = ownedRoot!;
                    root.refreshViewport();
                    root.mount(session!, scope);
                    this.mountLegacyBackground();
                }
                this.injectStartupFault('start');
            },
            dispose: () => {
                runCleanups('Game module teardown',[()=>CosmeticsLoader.Instance.releaseAll(),()=>ownedRoot?.unmount(),()=>ownedPages?.dispose(),()=>ownedAssets?.dispose(),()=>session?.dispose()]);
            },
        };
        try {
            await App.Instance.init({
                uiRoot: this.managedUiRoot ?? undefined,
                audioRoot: this.sceneHud ? this.node : undefined,
                modules: [{ name: 'runtime', module: this.runtime! }, { name: 'game', module: gameModule }],
            });
            if (!current()) return;
            this.showStartupCover(.5);
            await App.Instance.start();
            if (!current()) return;
            this.clearStartupCover();
            this.driving = true;
            this.clearError();
            if (sys.platform === sys.Platform.WECHAT_GAME && this.sceneHud) {
                if (this.prefetchTimer !== null) clearTimeout(this.prefetchTimer);
                // 首页渲染稳定后 1.5s 利用空闲带宽静默预取 game-3d 分包，缩短首次开局等待。
                this.prefetchTimer = setTimeout(() => {
                    this.prefetchTimer = null;
                    if (current() && !this.tableVisible) {
                        void SubpackageLoader.Instance.load('game-3d', { scope, timeoutMs: 30000 }).catch(() => {});
                    }
                }, 1500);
            }
            if (DEBUG && this.diagnosticsEnabled) {
                this.mountDiagnosticControls();
                this.diagnosticReportFrames = 2;
            }
        } catch (error) {
            if (!current()) return;
            this.driving = false;
            console.error('[R0] startup failed', error);
            this.releaseBackground();
            await App.Instance.dispose().catch(failure => console.error('[R03] failed startup dispose', failure));
            if (!current()) return;
            this.cleanupGame();
            this.cleanupScene();
            this.showError(error);
        } finally {
            if (this.generation === generation) this.starting = false;
        }
    }

    private async retry(): Promise<void> {
        if (this.retrying || this.starting || !this.owns) return;
        this.retrying = true;
        this.driving = false;
        const generation = ++this.generation;
        try {
            this.releaseBackground();
            await App.Instance.dispose().catch(error => console.error('[R0] retry dispose failed', error));
            if (!this.owns || generation !== this.generation) return;
            this.cleanupGame();
            this.cleanupScene();
            this.clearError();
            this.composeGame();
            await this.startApp();
        } catch (error) {
            if (!this.owns || generation !== this.generation) return;
            console.error('[R03] retry composition failed', error);
            this.cleanupGame();
            this.cleanupScene();
            this.showError(error);
        } finally {
            this.retrying = false;
        }
    }

    private buildScene(): void {
        this.sceneCleaned = false;
        this.sceneLifetime = new LifecycleScope();
        try {
            if (this.sceneContentRoot) {
                if (!this.sceneHud || !this.sceneBoardRoot || !this.sceneOverlayCanvas || !this.sceneBackgroundCamera
                    || !this.sceneBoardCamera || !this.sceneOverlayCamera || !this.sceneBackground || !this.sceneBackgroundCanvas)
                    throw new Error('SkyWhite scene bindings incomplete');
                this.contentRoot = this.sceneContentRoot;
                this.uiCanvasNode = this.sceneOverlayCanvas;
                this.tableRoot = this.sceneBoardRoot;
                this.cameras.push(this.sceneBackgroundCamera, this.sceneBoardCamera, this.sceneOverlayCamera);
                this.sceneBoardCamera.node.setPosition(0, 0, Math.max(64,PILE_TABLE.cameraZ));
                // Creator 3.8 构建可能省略场景中的 HDR 光强，启动时按实际管线补齐主光。
                const keyLight = this.node.getChildByName('BoardKeyLight')?.getComponent(DirectionalLight);
                if (keyLight) keyLight.illuminance = director.root?.pipeline.pipelineSceneData.isHDR ? 75000 : 1.414;
                this.projector.setCamera(this.sceneBoardCamera);
                this.managedUiRoot = createUiNode(this.sceneContentRoot, 'ManagedUI', 720, 1280);
                const managed = this.managedUiRoot;
                this.sceneLifetime.add(() => this.destroyOwnedNode(managed));
                return;
            }
            const sceneRoot = new Node('GameScene');
            this.sceneLifetime.add(() => this.destroyOwnedNode(sceneRoot));
            this.node.addChild(sceneRoot);
            const bgCamera = this.createCamera(sceneRoot, 'BackgroundCamera', 0, Camera.ClearFlag.SOLID_COLOR, Layers.Enum.UI_3D, 1000);
            this.cameras.push(bgCamera);
            bgCamera.clearColor = colorFromHex(COLORS.background);
            const tileCamera = this.createCamera(sceneRoot, 'TileCamera', 1, Camera.ClearFlag.DEPTH_ONLY, Layers.Enum.DEFAULT, 10);
            this.cameras.push(tileCamera);
            tileCamera.orthoHeight = this.projector.cameraOrthoHalfHeight;
            this.projector.setCamera(tileCamera);
            const uiCamera = this.createCamera(sceneRoot, 'UiCamera', 2, Camera.ClearFlag.DEPTH_ONLY, Layers.Enum.UI_2D, 1000);
            this.cameras.push(uiCamera);

            const bgCanvasNode = this.createCanvas(sceneRoot, 'BackgroundCanvas', bgCamera, Layers.Enum.UI_3D);
            const bgNode = new Node('Background');
            bgNode.layer = Layers.Enum.UI_3D;
            bgCanvasNode.addChild(bgNode);
            this.backgroundRoot = bgNode;
            const bgTransform = bgNode.addComponent(UITransform);
            bgTransform.setContentSize(720, 1280);
            const bgGraphics = bgNode.addComponent(Graphics);
            bgGraphics.fillColor = colorFromHex(COLORS.background);
            bgGraphics.rect(-360, -640, 720, 1280);
            bgGraphics.fill();
            bgGraphics.fillColor = colorFromHex(COLORS.table);
            const tableTop = 640 - UI_LAYOUT.board.bottom;
            const tableBottom = 640 - UI_LAYOUT.board.top;
            bgGraphics.rect(-360, tableBottom, 720, tableTop - tableBottom);
            bgGraphics.fill();

            const uiCanvasNode = this.createCanvas(sceneRoot, 'OverlayCanvas', uiCamera, Layers.Enum.UI_2D);
            this.uiCanvasNode = uiCanvasNode;
            const contentRoot = new Node('ContentRoot');
            contentRoot.layer = Layers.Enum.UI_2D;
            uiCanvasNode.addChild(contentRoot);
            const contentTransform = contentRoot.addComponent(UITransform);
            contentTransform.setContentSize(720, 1280);
            this.contentRoot = contentRoot;
            this.tableRoot = new Node('TableWorld');
            sceneRoot.addChild(this.tableRoot);
        } catch (error) {
            this.contentRoot = null;
            this.uiCanvasNode = null;
            this.tableRoot = null;
            this.sceneLifetime.rollback(error);
        }
    }

    private refreshAuthoredScene(): void {
        if (!this.viewport) return;
        const state = this.viewport.snapshot;
        const size = { width: state.physicalWidth / view.getScaleX(), height: state.physicalHeight / view.getScaleY() };
        for (const canvas of [this.sceneBackgroundCanvas, this.sceneOverlayCanvas])
            canvas?.getComponent(UITransform)?.setContentSize(size.width, size.height);
        // 首页先于牌桌分包打开，两台全屏 UI 相机在场景准备时就要适配。
        for (const camera of [this.sceneBackgroundCamera, this.sceneOverlayCamera]) {
            if (!camera) continue;
            camera.orthoHeight = size.height / 2;
            camera.node.setPosition(0, 0, 1000);
        }
        const cover = Math.max(size.width / 940, size.height / 1672);
        this.sceneBackground?.setScale(cover, cover, 1);
    }

    /** 在 sceneBackground 顶层叠加远程桌布覆盖层；传 null 时立即解绑引用并回退默认晴空背景。 */
    private applyTableBgOverlay(frame: SpriteFrame | null): void {
        if (!frame) {
            if (this.tableBgOverlay && isValid(this.tableBgOverlay, true)) {
                this.tableBgOverlay.spriteFrame = null;
                this.tableBgOverlay.node.active = false;
            }
            return;
        }
        if (!this.sceneBackground || !isValid(this.sceneBackground, true)) return;
        if (!this.tableBgOverlay || !isValid(this.tableBgOverlay, true)) {
            const node = new Node('CosmeticTableBgOverlay');
            node.layer = this.sceneBackground.layer;
            this.sceneBackground.addChild(node);
            node.addComponent(UITransform).setContentSize(940, 1672);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            this.tableBgOverlay = sprite;
        }
        this.tableBgOverlay.spriteFrame = frame;
        this.tableBgOverlay.node.active = true;
        this.tableBgOverlay.node.setSiblingIndex(this.sceneBackground.children.length - 1);
    }

    private createCanvas(parent: Node, name: string, camera: Camera, layer: number): Node {
        const node = new Node(name);
        node.layer = layer;
        parent.addChild(node);
        const transform = node.addComponent(UITransform);
        transform.setContentSize(720, 1280);
        const canvas = node.addComponent(Canvas);
        canvas.cameraComponent = camera;
        canvas.alignCanvasWithScreen = false;
        return node;
    }

    private createCamera(parent: Node, name: string, priority: number, clearFlags: number, visibility: number, z: number): Camera {
        const node = new Node(name);
        node.layer = Layers.Enum.DEFAULT;
        parent.addChild(node);
        node.setPosition(0, 0, z);
        const camera = node.addComponent(Camera);
        camera.projection = Camera.ProjectionType.ORTHO;
        camera.priority = priority;
        camera.clearFlags = clearFlags;
        camera.visibility = visibility;
        camera.near = 0.1;
        camera.far = 2000;
        return camera;
    }

    private disableLegacySceneNodes(): void {
        const scene = director.getScene();
        if (!scene) return;
        const legacyCamera = scene.getChildByName('Main Camera');
        if (legacyCamera) legacyCamera.active = false;
    }

    private injectStartupFault(phase: 'init' | 'start'): void {
        if (!DEBUG || this.nextStartupFault !== phase) return;
        this.nextStartupFault = null;
        throw new Error('R03 injected App.' + phase + ' failure');
    }

    private reportDiagnostics(): void {
        if (!DEBUG || !this.diagnosticsEnabled || !this.owns) return;
        const snapshot = this.session?.getSnapshot();
        console.info('[R03] lifecycle', JSON.stringify({
            sessionId: snapshot?.sessionId, revision: snapshot?.revision,
            resources: this.gameRoot?.getBoardResourceCounts(),
            timing: this.gameRoot?.getTimingStats(),
            cameras: this.node.getComponentsInChildren(Camera).length,
        }));
    }

    private mountDiagnosticControls(): void {
        if (!DEBUG || !this.diagnosticsEnabled || !this.uiCanvasNode) return;
        const root = createUiNode(this.uiCanvasNode, 'R03DebugControls', 720, 80);
        createTextButton(root, this.projector, 'DebugReinit', '重建场景', 120, 1140, 160, 40, () => { void this.retry(); });
        createTextButton(root, this.projector, 'DebugStartupFault', '启动故障演练', 360, 1140, 210, 40, () => {
            if (!this.owns || this.starting || this.retrying) return;
            this.nextStartupFault = 'start';
            void this.retry();
        });
        createTextButton(root, this.projector, 'DebugStats', '状态', 600, 1140, 120, 40, () => this.reportDiagnostics());
    }

    private showError(error: unknown): void {
        if (!this.owns) return;
        this.clearError();
        this.errorLifetime = new LifecycleScope();
        try {
            let canvas = this.uiCanvasNode;
            if (!canvas) {
                // Scene composition can fail before the normal overlay exists.
                const fallback = new Node('StartupFallback');
                this.errorLifetime.add(() => this.destroyOwnedNode(fallback));
                this.node.addChild(fallback);
                const camera = this.createCamera(fallback, 'ErrorCamera', 3, Camera.ClearFlag.SOLID_COLOR, Layers.Enum.UI_2D, 1000);
                camera.clearColor = colorFromHex(COLORS.background);
                canvas = this.createCanvas(fallback, 'ErrorCanvas', camera, Layers.Enum.UI_2D);
            }
            const root = new Node('StartupError');
            this.errorLifetime.add(() => this.destroyOwnedNode(root));
            root.layer = Layers.Enum.UI_2D;
            canvas.addChild(root);
            root.addComponent(UITransform).setContentSize(720, 1280);
            const shadeNode = createUiNode(root, 'StartupErrorShade', 720, 1280);
            const shade = shadeNode.addComponent(Graphics);
            const shadeColor = colorFromHex(COLORS.background);
            shadeColor.a = 240;
            shade.fillColor = shadeColor;
            shade.rect(-360, -640, 720, 1280);
            shade.fill();
            const panelNode = createUiNode(root, 'StartupErrorPanel', 560, 260);
            const panel = panelNode.addComponent(Graphics);
            drawPanel(panel, 560, 260, COLORS.panel, COLORS.resultLost, 16);
            const message = error instanceof Error ? error.message : String(error);
            const label = createLabelNode(
                root,
                'StartupErrorText',
                '启动失败\n' + message,
                18,
                hexColor(COLORS.resultLost),
                520,
                160,
            );
            label.node.setPosition(0, 100, 0);
            createTextButton(root, this.projector, 'RetryButton', '重试', 360, 760, 150, 48, () => {
                void this.retry();
            });
        } catch (uiError) {
            this.clearError();
            console.error('[R03] startup error UI failed', error, uiError);
        }
    }

    private destroyOwnedNode(node: Node): void {
        if (!isValid(node, true)) return;
        node.active = false;
        node.removeFromParent();
        node.destroy();
    }

    private clearError(): void {
        const lifetime = this.errorLifetime as LifecycleScope | null;
        try { lifetime?.dispose(); }
        catch (error) { console.error('[R03] error UI cleanup failed', error); }
    }

    private cleanupScene(): void {
        this.clearStartupCover();
        if (this.sceneCleaned) return;
        this.sceneCleaned = true;
        const sceneLifetime = this.sceneLifetime as LifecycleScope | null;
        try { sceneLifetime?.dispose(); }
        catch (error) { console.error('[R03] scene cleanup failed', error); }
        this.contentRoot = null;
        this.uiCanvasNode = null;
        this.tableRoot = null;
        this.backgroundRoot = null;
        this.managedUiRoot = null;
        this.projector?.setCamera(null);
        try { this.viewport?.dispose(); } catch (error) { console.error('[GAME-UI-01] viewport cleanup failed', error); }
        this.viewport = null;
        if (this.cameras) this.cameras.length = 0;
    }

    private cleanupGame(): void {
        if (this.gameCleaned) return;
        this.gameCleaned = true;
        const step = (label: string, action: () => void): void => {
            try {
                action();
            } catch (error) {
                console.error('[R01] bootstrap cleanup step failed: ' + label, error);
            }
        };
        this.releaseBackground();
        step('game-root', () => this.gameRoot?.unmount());
        step('functional-pages', () => this.functionalPages?.dispose());
        this.functionalPages = null;
        step('authored-views', () => this.authoredAssets?.dispose());
        this.authoredHud = null;
        this.boardArt = undefined;
        step('session', () => this.session?.dispose());
        const lifetime = this.lifetime as LifecycleScope | null;
        step('lifetime', () => { if (lifetime?.isActive) lifetime.dispose(); });
        step('diagnostics', () => {
            const global = globalThis as typeof globalThis & { __R0__?: object };
            if (this.diagnosticsObject && global.__R0__ === this.diagnosticsObject) delete global.__R0__;
            this.diagnosticsObject = null;
        });
        this.gameRoot = null;
        this.skyView = null;
        this.runtime = null;
        this.session = null;
        this.normalProgress = null;
        this.normalProgressSyncing = undefined;
        try { this.pauses?.dispose(); } catch (error) { console.error('[GAME-UI-01] pause cleanup failed', error); }
        this.pauses = null;
    }
}

import {createDailyService} from '../DailyChallengeService';
import type {DailyChallengeService,DailyState,DailyTicket} from '../DailyChallengeService';
import { DailyChallengeLobby } from './DailyChallengeLobby';
import { BlockInputEvents, Color, Graphics, Label, Layers, Node, Prefab, Sprite, SpriteFrame, UITransform, instantiate, isValid, sys, view } from 'cc';
import { DEBUG } from 'cc/env';
import { FunctionalPage } from '../../../FunctionalUI/FunctionalPage';
import type { FunctionalUIAction } from '../../../FunctionalUI/FunctionalPage';
import { bindChallengeMascot } from '../../../ChallengeMascotMotion/ChallengeMascotMotion';
import type { ChallengeMascotPlayback } from '../../../ChallengeMascotMotion/ChallengeMascotMotion';
import { GameAudio } from '../Audio/GameAudio';
import { GameAudioCue } from '../Audio/GameAudioCue';
import { AdManager } from '../../../Framework/Core/AdManager';
import { ShareManager } from '../../../Framework/Core/ShareManager';
import { ResManager } from '../../../Framework/Core/ResManager';
import type { ViewportService } from '../../../Framework/Core/ViewportService';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import type { PauseController } from '../../../Framework/Kernel/PauseController';
import { StorageStore } from '../../../Framework/Kernel/StorageStore';
import { FriendLeaderboard } from '../../../Framework/Core/Platform/FriendLeaderboard';
import { ArenaOverlay } from '../../../ArenaUI/ArenaOverlay';
import type { ArenaMatchResult } from '../../../ArenaUI/ArenaPage';
import type { StorageAdapter } from '../../../Framework/Kernel/StorageStore';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import {DailyChallengeRanking} from './DailyChallengeRanking';
import { loadTitleArtwork,TitleArtworkView } from './TitleArtwork';
import { arenaTitleStage } from '../../Config/ArenaTitles';
import { ENERGY_POLICY } from '../../Domain/EnergyPolicy';
import { MAX_NORMAL_ROUND_SECONDS } from '../../Domain/RoundTiming';
import { RevivalFlow } from '../../Application/RevivalFlow';
import type { RevivalBalance, RevivalResult } from '../../Application/RevivalFlow';
import { RewardedActionFlow } from '../../Application/RewardedActionFlow';
import type { RewardedActionResult } from '../../Application/RewardedActionFlow';
import type { BoardTool } from '../../Domain/BoardTools';
import { showPlacementAd } from './RewardedAdUnits';
import { PlayerAccount,ARENA_RETRY_COST,MAX_STARS } from '../../Application/PlayerAccount';
import type { StarRewardResult } from '../../Application/PlayerAccount';
import type { ArenaTicket,ArenaEntryPayment } from '../../Application/PlayerAccount';
import {arenaRewardTool} from '../../Domain/ArenaRewards';
import type { ArenaFinishReason } from '../../Domain/ArenaScoring';
import { ARENA_TIMEOUT_REVIVE_SECONDS, ARENA_BASE_POINTS, ARENA_HU_POINTS } from '../../Domain/ArenaScoring';
import { FAN_RULES } from '../../Domain/GameState';
import type {ArenaRewardSettlement} from '../../Domain/ArenaRewards';
import { createGraphicsNode, createLabelNode, createUiNode, drawPanel, hexColor } from './HudView';
import { CosmeticsLoader } from '../CosmeticsLoader';
import { CosmeticsModal } from './CosmeticsModal';
import { COSMETIC_SLOT_LABELS, COSMETIC_TRIAL_ROUNDS } from '../../Domain/CosmeticCatalog';
import type { CosmeticSlot } from '../../Domain/CosmeticCatalog';
import type { EquippedBlessingSkin } from '../../Domain/SpecialTileSkin';
import { bindWorldAvatar, createWorldProfileButton, loadCloudCosmetics, loadWorldBoard, requestWorldProfile, saveCloudCosmetics, syncAuthorizedWorldProfile, WorldScoreSync } from '../../../Framework/Core/Platform/WorldLeaderboard';
import type { WorldEntry,WorldBoard } from '../../../Framework/Core/Platform/WorldLeaderboard';
import {createArenaCloud} from '../../../Framework/Core/Platform/ArenaLeaderboard';
import type {ArenaCloudQueue,CloudArenaBoard,CloudArenaAttempt,ArenaScorePayload} from '../../../Framework/Core/ArenaCloudQueue';

const bundle = 'game-home';
const startLabel = 'Content/Btn_start/Label';
// 中文注释：更换游戏圈入口时，只替换此处的微信后台 openlink。
const GAME_CLUB_OPENLINK = 'FM09ILkjlQxM0OIigsWiuGIdFe7FV0HoNKXS8V9PYRGFS15zlBpO5Ykobk-eR-cNL48fba7QdPi9V9-8jCx5Q7SdaQeA3o6nzWOPJxp7t9SPfPaueDZNRTbm18aZNfzjaDDiMJ1FXzc_wMCLELuCfq0-gi_zkcwpPkhaS2d4fcTbyI9lmxx1-R-lVQkn-mzYwdqFafK6xwwfp2Tex2h9xDNoQdQ0pQY7TXdPSd7wukWREOH4raOyLsNWC_5q8YFclpm3EBXAXZa2gjGnmD6PkKtcF0zkCEUGv4GeNtbuxrqlEAvqT14QLKpbC73nY0R2MpUcE3fFaR1_gbhvznFqoiLSU16tpr6YV8x_KWxujEBnI5imT2c4AXBcwQZMXheWQQONKZJAYouj-NJMA3T5VA';
const prefabs = { home: 'HomePage', pause: 'PausePage', settings: 'SettingsPage', ranking: 'RankingPage', rules: 'RulesPage', failure: 'FailurePage' } as const;
function arenaScorePayload(basePoints:number,comboPoints:number,totalPoints:number,moveCount:number,elapsedSeconds:number):ArenaScorePayload {
    return {basePoints,comboPoints,totalPoints,moveCount,elapsedMs:Math.round(elapsedSeconds*1000)};
}
type Modal = Exclude<keyof typeof prefabs, 'home'>;
type Preference = 'sound' | 'vibration';

interface OpenModal {
    id: Modal;
    scope: LifecycleScope;
    page?: FunctionalPage;
    parent?: OpenModal;
    transitioning?: boolean;
    failureSessionId?: string;
    failureRevision?: number;
    normalRevivalPrompt?: FailurePresentation;
    mascot?: ChallengeMascotPlayback;
    arenaInfo?: 'rules' | 'energy';
    energySignature?: string;
    arenaRetry?:boolean;
    arenaEntryFromLobby?:boolean;
    arenaEntryTargetId?:string;
}

interface FailurePresentation {
    snapshot: GameSnapshot;
    showFallback: () => void;
    showFinalFailure?: boolean;
    retry?:boolean;
    entryFromLobby?:boolean;
    targetAttemptId?:string;
}

interface PageHost {
    canvas: Node;
    viewport: ViewportService;
    pauses: PauseController;
    storage: StorageAdapter;
    snapshot: () => GameSnapshot;
    start: () => Promise<void>;
    startArena: (ticket: ArenaTicket, challengeTargetScore?: number | null) => Promise<void>;
    startDaily: (ticket:DailyTicket) => Promise<void>;
    finishArena: (reason:ArenaFinishReason) => boolean;
    normalLevel: () => number;
    normalCompleted?: () => number|undefined;
    arenaTest?: boolean;
    restart: () => boolean;
    revive: (sessionId: string, failureRevision: number) => boolean;
    expandBuffer: (sessionId: string, expectedCapacity: number) => boolean;
    canUseTool: (tool: BoardTool) => boolean;
    applyTool: (tool: BoardTool) => boolean;
    reviveAdUnitId: string;
    revivalTest?: string;
    onBalanceChanged: (balance: RevivalBalance) => void;
    onToolStockChanged: () => void;
    onNormalStarReward: (sessionId: string, text: string) => void;
    leaveFailedRound: () => void;
    leaveDailyRound: (roundId:string) => void;
    releaseTableEffects: () => void;
    setTableVisible: (visible: boolean) => void;
    showToast: (message: string) => void;
}

interface GameClubPage {
    load(options: { openlink: string }): Promise<unknown>;
    show(): Promise<unknown>;
    destroy(): void;
}

interface GameClubApi {
    createPageManager?: () => GameClubPage;
    showModal?: (options: { title: string; content: string; showCancel: boolean }) => void;
}

declare const wx: GameClubApi | undefined;

function haptic(): (() => void) | undefined {
    if (sys.platform === sys.Platform.WECHAT_GAME) {
        const api = (globalThis as { wx?: {
            getDeviceInfo?: () => { platform?: string };
            getSystemInfoSync?: () => { platform?: string };
            vibrateShort?: (options: { type: 'light'; fail: () => void }) => void;
        } }).wx;
        if (!api?.vibrateShort) return;
        try {
            const platform = api.getDeviceInfo?.()?.platform ?? api.getSystemInfoSync?.()?.platform;
            // 开发者工具用模拟器画面反馈震动，牌局在此环境只播放自身动效。
            if (platform === 'devtools') return;
        } catch {
            return;
        }
        return () => api.vibrateShort!({ type: 'light', fail: () => {} });
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        return () => { navigator.vibrate(15); };
    }
    return undefined;
}

/** Main owns navigation; the delivered prefab only emits UI intent. */
export class FunctionalPages {
    private readonly scope = new LifecycleScope();
    private readonly store: StorageStore;
    private readonly pulse = haptic();
    private gameClubPage?: GameClubPage;
    private gameClubPending = false;
    private readonly preferences = { sound: true, vibration: true };
    private readonly layer: Node;
    private readonly safe: Node;
    private readonly backdrop: Node;
    private lobbyMascot?: SpriteFrame;
    private lobbyLoading?: { node: Node; background: Node; content: Node };
    private home?: FunctionalPage;
    private arena?: ArenaOverlay;
    private arenaCleanup?: () => void;
    private arenaPageWarmup?: LifecycleScope;
    private arenaNavigation = 0;
    private arenaResult: ArenaMatchResult | null = null;
    private activeChallenge:CloudArenaAttempt['challenge']|null=null;
    private challengeSettling=false;
    private entering = false;
    private homePause?: () => void;
    private modal?: OpenModal;
    private cosmeticsModal?: CosmeticsModal;
    private storageReady = false;
    private completed = 0;
    private friendBest?:{level:number;seconds:number};
    private rankingTab:'world'|'friends'='world';
    private friendPermissionDenied=false;
    private profilePrompt?: Node;
    private worldRows?: Node;
    private worldRowsScope?: LifecycleScope;
    private readonly revival: RevivalFlow;
    private readonly account: PlayerAccount;
    private readonly rewardedActions: RewardedActionFlow;
    private readonly revivalTest?: string;
    private energyAge = 0;
    private adStartedAt: number | null = null;
    private arenaEntering = false;
    private toolUsePending=false;
    private dailyLobby?:DailyChallengeLobby;
    private dailyRanking?:DailyChallengeRanking;
    private dailyRankingOpening=false;
    private dailyHomeDay:number|null=null;
    private dailyHomeRemaining:number|null=null;
    private dailyHomeRefreshAt=0;
    private dailyHomePending?:Promise<void>;
    private dailyBackground?:Node;
    private daily:DailyChallengeService;
    private dailyTitleHost?:Node;
    private dailyTitleScope?:LifecycleScope;
    private dailyTitleView?:Promise<TitleArtworkView>;
    private dailyTitleRequest=0;
    private dailyEntryIcon?:Node;
    private dailyEntryCue?:Node;
    private dailyLockFrame:SpriteFrame|null=null;
    private dailyChallengeFrame:SpriteFrame|null=null;
    private dailyEntryAge=0;
    private dailyEntering=false;
    private dailyOpening=false;
    private dailyChestClaimPending=false;
    private dailyResult?:{scope:LifecycleScope; onAction(action:string):void; mascot?:ChallengeMascotPlayback};
    private activeDaily?:DailyTicket;
    private dailyToolClaimPending=false;
    private dailyToolCount?:Label;
    private readonly cloudArena:ArenaCloudQueue|null;
    private cloudBoard:CloudArenaBoard|null=null;
    private cloudBoardAt=0;
    private cloudBoardRequest?:Promise<void>;
    private worldBoard:WorldBoard|null=null;
    private worldBoardAt=0;
    private worldBoardRequest?:Promise<WorldBoard>;
    private worldProfileConsentDismissed=false;
    private worldProfileAutoChecked=false;
    private worldProfileAutoSaved=false;
    private worldProfileAutoPending?:Promise<boolean>;
    private readonly worldScores:WorldScoreSync;
    private readonly capturedCloudRounds=new Set<string>();
    private cloudRetryAge=0;
    private cloudRetryInterval=60;
    private cloudRetryPending=false;

    constructor(private readonly host: PageHost) {
        this.daily=createDailyService(host.storage);
        this.cloudArena=createArenaCloud(host.storage);
        this.worldScores=new WorldScoreSync(host.storage);
        this.store = new StorageStore(host.storage, 'majing.functional.v1');
        this.revivalTest = DEBUG && sys.platform !== sys.Platform.WECHAT_GAME
            && ['resources', 'ad-completed', 'ad-canceled', 'ad-failed'].includes(host.revivalTest ?? '')
            ? host.revivalTest : undefined;
        const accountKey = host.arenaTest ? 'majing.wallet.test-arena.v2' : 'majing.wallet.v1';
        this.account = new PlayerAccount({
            load: async () => {
                if (this.revivalTest && !host.arenaTest) return {version:1,balance:this.revivalTest==='resources'?{stars:2,energy:2}:{stars:0,energy:0}};
                const text = await host.storage.read(accountKey);
                if (!text) return null;
                return JSON.parse(text) as unknown;
            },
            save: async state => {
                if (!this.revivalTest || host.arenaTest) await host.storage.write(accountKey, JSON.stringify(state));
            },
        });
        this.scope.add(() => this.account.dispose());
        this.revival = new RevivalFlow({
            load: async () => this.account.balance,
            balance: () => this.account.balance,
            save: (balance, expected) => this.account.setBalance(balance, expected, Date.now()),
            showAd: () => this.showRewardAd('revival'),
        });
        this.scope.add(() => this.revival.dispose());
        this.rewardedActions = new RewardedActionFlow(placement => this.showRewardAd(placement));
        this.scope.add(() => this.rewardedActions.dispose());
        this.layer = createUiNode(host.canvas, 'FunctionalPages', 720, 1280);
        this.scope.add(() => this.destroy(this.layer));
        this.layer.active = false;
        this.layer.addComponent(BlockInputEvents);
        this.backdrop = createUiNode(this.layer, 'HomeBackdrop', 900, 1600);
        this.safe = createUiNode(this.layer, 'FunctionalSafeContent', 720, 1280);
        this.scope.add(host.viewport.subscribe(() => this.resize()));
        this.resize();
    }

    async start(): Promise<void> {
        // 首页素材尚未就绪时，先用场景内绘制的蓝白面板反馈真实完成项。
        this.layer.active = true;
        const loading = createUiNode(this.safe, 'HomeLoading', 560, 150);
        // 安全区由 ViewportService 缩放与居中；加载面板保持在安全区中心。
        loading.setPosition(0, 0, 0);
        drawPanel(loading.addComponent(Graphics), 560, 150, '#F4FAFF', '#6AADEB', 28);
        const title = createLabelNode(loading, 'Title', '正在加载首页 0/4', 27, hexColor('#1D416A'), 500, 42);
        title.node.setPosition(0, 32, 0);
        const track = createUiNode(loading, 'Track', 460, 22);
        track.setPosition(0, -32, 0);
        drawPanel(track.addComponent(Graphics), 460, 22, '#D9EAFB', '#A8CDEE', 11);
        const fill = createUiNode(loading, 'Fill', 1, 16);
        fill.setPosition(-227, -32, 0);
        const fillGraphics = fill.addComponent(Graphics);
        let completed = 0;
        const advance = (): void => {
            if (!this.scope.isActive || !isValid(loading, true)) return;
            completed++;
            title.string = `正在加载首页 ${completed}/4`;
            const fillWidth=454*Math.min(completed,4)/4;
            fill.getComponent(UITransform)!.setContentSize(fillWidth,16);
            fill.setPosition(-227+fillWidth/2,-32,0);
            drawPanel(fillGraphics,fillWidth,16,'#46B9FF','#1686DA',8);
        };
        const step = async <T>(task: Promise<T>): Promise<T> => {
            const value = await task;
            advance();
            return value;
        };
        const load = async (): Promise<void> => {
            try { await this.store.init(); }
            catch (error) { if (this.scope.isActive) console.warn('[FunctionalPages] preferences unavailable', error); return; }
            if (!this.scope.isActive) return;
            this.storageReady = true;
            for (const key of ['sound', 'vibration'] as const) {
                const value = this.store.get<unknown>(key, true);
                if (typeof value === 'boolean') this.preferences[key] = value;
            }
            const completed = this.store.get('completed', 0);
            if (Number.isSafeInteger(completed) && completed >= 0) this.completed = completed;
            const restored=this.host.normalCompleted?.();if(restored!==undefined)this.completed=restored;
            this.worldProfileConsentDismissed=this.store.get<boolean>('worldProfileConsentDismissed',false);
            const friendBest=this.store.get<{level:number;seconds:number}|null>('friendBest',null);
            if(friendBest&&Number.isSafeInteger(friendBest.level)&&friendBest.level>0
                &&Number.isSafeInteger(friendBest.seconds)&&friendBest.seconds>=0&&friendBest.seconds<=MAX_NORMAL_ROUND_SECONDS){
                this.friendBest=friendBest;
                FriendLeaderboard.Instance.recordWin(friendBest.level,friendBest.seconds);
            }
        };
        const loadPreferences=step(load());
        type SpriteHandle = Awaited<ReturnType<typeof ResManager.Instance.acquire<SpriteFrame>>>;
        let home: FunctionalPage, art: [SpriteHandle, SpriteHandle | undefined];
        const loadHomeSprite = (name: string): Promise<SpriteHandle> => ResManager.Instance.acquire(
            'Textures/' + name + '/spriteFrame', SpriteFrame, { bundle, scope: this.scope, timeoutMs: 15000 });
        try {
            [home, art] = await Promise.all([
                step(this.mount('home', this.scope)),
                step(Promise.all([loadHomeSprite('sky_home'), loadHomeSprite('lobby_loading_mascot').catch(error => {
                    if (this.scope.isActive) console.warn('[LobbyLoading] mascot unavailable', error);
                    return undefined;
                })])),
                loadPreferences,
                step(loadPreferences.then(()=>this.account.init(Date.now(),Math.max(this.completed,this.host.normalLevel()-1))).then(()=>this.revival.init()).catch(error => console.error('[Revival] wallet unavailable', error))),
            ]);
        } finally {
            if (isValid(loading, true)) loading.destroy();
        }
        this.scope.assertActive();
        this.home = home;
        // 每日称号与挑战大厅共用云端地区/等级；未选区不冒充获得默认重庆称号。
        const titleHost=createUiNode(home.node.getChildByName('Content')!,'DailyTitle',280,68);titleHost.setPosition(0,-50,0);titleHost.active=false;this.dailyTitleHost=titleHost;
        for(const name of ['Btn_daily','Btn_arena']){const n=home.node.getChildByPath('Content/'+name)!;n.setPosition(n.position.x,-178,0);}
        for(const name of ['Btn_start','LevelPlate','Level']){const n=home.node.getChildByPath('Content/'+name)!;n.setPosition(n.position.x,n.position.y-25,0);}
        const sprite = this.backdrop.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = art[0].value;
        this.lobbyMascot = art[1]?.value;
        this.scope.add(() => { if (isValid(sprite, true)) sprite.spriteFrame = null; });
        for (const name of ['EnergyPlate', 'EnergyIcon', 'EnergyCount', 'Btn_energy_add']) {
            home.node.getChildByPath('Content/' + name)!.active = false;
        }
        home.setButtonEnabled('Content/Btn_daily',true);
        this.installDailyChallengeEntry(home);
        this.installDailyToolButton(home);
        this.installWardrobeButton(home);
        home.setText('Content/Btn_more/Label', '游戏圈');
        home.setText('Content/Btn_daily/Subtitle', '全国挑战');
        home.setText('Content/Btn_arena/Subtitle', '擂台赛');
        GameAudio.Instance.setEnabled(this.preferences.sound);
        this.showHome();
        void this.syncCloudCosmetics();
        void this.worldScores.flush().catch(error=>console.warn('[WorldLeaderboard] pending score retained',error));
        if(this.cloudArena)void this.cloudArena.flush().catch(error=>console.warn('[ArenaCloud] pending records retained',error))
            .then(()=>this.syncChallengeReceipts()).then(()=>this.refreshArenaCloud()).catch(error=>console.warn('[ArenaCloud] challenge reconciliation retained',error));
    }

    /** 后台普通关云进度合并完成后无感刷新首页关卡显示与全国挑战解锁状态。 */
    syncNormalProgress(completed: number): void {
        if (!this.scope.isActive || !Number.isSafeInteger(completed) || completed < 0) return;
        this.completed = completed;
        if (!this.home || !this.home.node.active || !isValid(this.home.node, true)) return;
        this.home.setText('Content/Level', '第' + this.host.normalLevel() + '关');
        const dailyUnlocked = Math.max(this.completed, this.host.normalLevel() - 1) >= 3;
        this.setDailyChallengeUnlocked(dailyUnlocked);
        this.home.setText('Content/Btn_daily/Subtitle', dailyUnlocked ? this.dailyFreeCaption() : '通关3关解锁');
        void this.refreshDailyTitle(dailyUnlocked);
    }

    private showHome(): void {
        if (!this.home || !this.scope.isActive) return;
        const dailyResult=this.dailyResult;
        this.dailyResult=undefined;
        dailyResult?.scope.dispose();
        this.dailyRanking?.dispose();this.dailyRanking=undefined;
        this.dailyLobby?.dispose();this.dailyLobby=undefined;
        if(this.dailyBackground)this.dailyBackground.active=false;
        this.arenaNavigation++;
        this.releaseArenaPageWarmup();
        GameAudio.Instance.setScene(GameAudioCue.HomeBgm);
        this.disposeArena();
        this.homePause ??= this.host.pauses.hold('home');
        this.closeWardrobe();
        this.closeModal();
        this.host.setTableVisible(false);
        const snapshot = this.host.snapshot();
        this.home.setText('Content/Level', '第' + this.host.normalLevel() + '关');
        this.home.setText(startLabel, '开始游戏');
        this.home.setText('Content/Btn_skin/Label','每日道具');
        const dailyUnlocked=Math.max(this.completed,this.host.normalLevel()-1)>=3;
        this.setDailyChallengeUnlocked(dailyUnlocked);
        this.home.setText('Content/Btn_daily/Subtitle',dailyUnlocked?this.dailyFreeCaption():'通关3关解锁');
        this.refreshDailyToolButton();
        this.backdrop.active = this.home.node.active = this.layer.active = true;
        void this.refreshDailyTitle(dailyUnlocked);
    }

    private refreshDailyTitle(unlocked:boolean):Promise<void>{
        if(!unlocked){
            this.dailyTitleRequest++;
            this.clearHomeTitle();
            return Promise.resolve();
        }
        if(this.dailyHomePending)return this.dailyHomePending;
        this.dailyHomeRefreshAt=Date.now()+30000;const request=++this.dailyTitleRequest;
        this.dailyHomePending=(async()=>{
            try{
                // 免费次数不等待称号图集，避免首次资源加载时按钮一直显示占位符。
                const data=await this.daily.readHome();this.dailyHomeDay=data.day;this.dailyHomeRemaining=data.remaining;
                if(!this.scope.isActive||request!==this.dailyTitleRequest||!this.home?.node.active)return;
                this.home.setText('Content/Btn_daily/Subtitle',this.dailyFreeCaption());
                if(data.region&&data.titleLevel)void this.showHomeTitle(data.region,data.titleLevel,request);
                else this.clearHomeTitle();
            }catch(error){if(this.scope.isActive){console.warn('[DailyTitle] cloud home data unavailable',error);
                if(request===this.dailyTitleRequest&&this.home?.node.active)this.home.setText('Content/Btn_daily/Subtitle',this.dailyFreeCaption(true));}}
            finally{this.dailyHomePending=undefined;}
        })();
        return this.dailyHomePending;
    }
    private async showHomeTitle(regionId:string,titleLevel:number,request:number):Promise<void>{
        const host=this.dailyTitleHost;
        if(!host)return;
        const scope=this.dailyTitleScope??=this.scope.child();
        this.dailyTitleView??=loadTitleArtwork(scope).then(art=>{
            scope.assertActive();
            const view=new TitleArtworkView(host,art);
            scope.add(()=>view.dispose());
            return view;
        });
        try{
            const view=await this.dailyTitleView;
            if(!scope.isActive||request!==this.dailyTitleRequest||!this.home?.node.active)return;
            view.show({kind:'daily',regionId,titleLevel},280);
            host.active=true;
        }catch(error){
            if(scope.isActive){
                this.clearHomeTitle();
                console.warn('[DailyTitle] artwork unavailable',error);
            }
        }
    }
    private clearHomeTitle():void{
        if(this.dailyTitleHost)this.dailyTitleHost.active=false;
        const scope=this.dailyTitleScope;
        this.dailyTitleScope=undefined;
        this.dailyTitleView=undefined;
        scope?.dispose();
    }
    private dailyFreeCaption(failed=false):string{
        const day=Math.floor((Date.now()+8*3600000)/86400000),known:number[]=[];
        if(this.dailyHomeDay===day&&this.dailyHomeRemaining!==null)known.push(this.dailyHomeRemaining);
        if(this.daily.state?.day===day)known.push(3-this.daily.state.used);
        // 同一服务端日内次数只会减少，优先保留已确认的消耗，避免迟到读取将旧3/3盖回去。
        return known.length?'今日免费 '+Math.min(...known)+'/3':failed?'次数读取失败':'正在读取次数';
    }

    private installDailyChallengeEntry(home:FunctionalPage):void{
        const button=home.node.getChildByPath('Content/Btn_daily')!,icon=button.getChildByName('Icon')!;
        this.dailyEntryIcon=icon;this.dailyLockFrame=icon.getComponent(Sprite)!.spriteFrame;
        // 复用首页已加载的奖杯美术，不把解锁后的图标直接隐藏。
        this.dailyChallengeFrame=home.node.getChildByPath('Content/Btn_ranking/Icon')!.getComponent(Sprite)!.spriteFrame;
        const cue=createUiNode(button,'DailyChallengeCue',180,34);cue.setPosition(30,38,0);
        drawPanel(cue.addComponent(Graphics),180,34,'#FFF1C7','#E5C273',16);
        createLabelNode(cue,'Caption','为家乡争光',20,hexColor('#80541D'),170,30);
        this.dailyEntryCue=cue;cue.active=false;
    }
    private setDailyChallengeUnlocked(unlocked:boolean):void{
        const icon=this.dailyEntryIcon,cue=this.dailyEntryCue;if(!icon||!cue)return;
        icon.active=true;icon.getComponent(Sprite)!.spriteFrame=unlocked?this.dailyChallengeFrame:this.dailyLockFrame;
        icon.getComponent(UITransform)!.setContentSize(unlocked?66:60.46875,unlocked?66:72);
        icon.setPosition(unlocked?-101:0,unlocked?32:41,0);icon.setScale(1,1,1);cue.active=unlocked;
    }
    private tickDailyChallengeEntry(dt:number,suspended:boolean):void{
        const icon=this.dailyEntryIcon,cue=this.dailyEntryCue;
        if(suspended||!this.scope.isActive||!this.home?.node.active||!icon||!cue?.active||!Number.isFinite(dt)||dt<=0)return;
        this.dailyEntryAge+=Math.min(dt,.05);
        const wave=Math.sin(this.dailyEntryAge*Math.PI);
        icon.setPosition(-101,32+wave*4,0);icon.setScale(1+wave*.025,1+wave*.025,1);
        cue.setPosition(30,38+wave*1.5,0);
    }

    openPause(): void {
        if (!this.scope.isActive || this.homePause || this.host.snapshot().terminal) return;
        void this.open('pause');
    }

    openRules(): void { void this.open('rules'); }
    openHuRules(): void { void this.open('rules',undefined,undefined,true); }

    recordDailyWin(snapshot:GameSnapshot):void{
        if(snapshot.mode!=='daily'||snapshot.phase!=='Won'||!this.activeDaily)return;
        void this.daily.settle(snapshot.roundId,'won',snapshot.elapsedSeconds,snapshot.moveCount,snapshot.board.length+snapshot.buffer.length)
            .catch(()=>this.host.showToast('挑战已完成，结果待联网同步'));
    }
    showDailyVictory(snapshot:GameSnapshot):boolean{
        if(snapshot.mode!=='daily'||snapshot.phase!=='Won'||!this.scope.isActive)return false;
        void this.showDailyResult(snapshot,'won');return true;
    }
    showFailure(snapshot: GameSnapshot, showFallback: () => void): boolean {
        if (!this.scope.isActive || this.homePause || snapshot.terminal?.outcome !== 'Lost') return false;
        void this.open('failure', { snapshot, showFallback });
        return true;
    }

    update(dt: number): void {
        this.cloudRetryAge+=dt;
        if(this.cloudArena&&this.homePause&&!this.challengeSettling&&!this.cloudRetryPending&&this.cloudRetryAge>=this.cloudRetryInterval){
            this.cloudRetryAge=0;this.cloudRetryPending=true;
            void this.cloudArena.hasPending().then(pending=>pending?this.cloudArena!.flush().then(()=>this.syncChallengeReceipts()):undefined)
                .then(()=>{this.cloudRetryInterval=60;})
                .catch(error=>{this.cloudRetryInterval=Math.min(this.cloudRetryInterval*2,300);console.warn('[ArenaCloud] retry retained',error);})
                .finally(()=>{this.cloudRetryPending=false;});
        }
        const hasActiveUi = !!(this.homePause || this.arena || this.modal || this.dailyResult);
        let suspended = false;
        if (hasActiveUi) {
            const reasons = this.host.pauses.snapshot.reasons;
            for (let i = 0; i < reasons.length; i++) {
                const r = reasons[i];
                if (r === 'background' || r.startsWith('reward-ad:')) { suspended = true; break; }
            }
            this.tickDailyChallengeEntry(dt, !!this.modal || suspended);
            this.arena?.update(dt, suspended);
        }
        this.energyAge += dt;
        if (this.energyAge >= 1) {
            this.energyAge = 0;
            if(this.homePause)this.refreshDailyToolButton();
            if(this.home?.node.active&&Math.max(this.completed,this.host.normalLevel()-1)>=3&&this.dailyHomeDay!==Math.floor((Date.now()+8*3600000)/86400000)&&Date.now()>=this.dailyHomeRefreshAt)void this.refreshDailyTitle(true);
            if (this.account.snapshot && !this.account.busy && this.adStartedAt === null) {
                void this.account.recover(Date.now()).then(changed=>{if(changed)this.updateWalletDisplay();})
                    .catch(error=>console.warn('[Arena] energy recovery save failed',error));
            }
        }
        const modal = this.modal;
        if(modal?.arenaInfo==='energy'&&modal.page)this.updateArenaEnergyPage(modal);
        if (modal?.failureSessionId && this.host.snapshot().sessionId !== modal.failureSessionId) {
            this.closeModal();
            return;
        }
        // 失败页可播放角色动画；广告和切后台时连同角色动画一起暂停。
        if (hasActiveUi && !suspended) {
            modal?.mascot?.tick(dt);
            this.dailyResult?.mascot?.tick(dt);
        }
    }

    private updateWalletDisplay(balance = this.revival.balance): void {
        if (!this.scope.isActive || !balance) return;
        this.host.onBalanceChanged(balance);
        const modal = this.modal;
        if (modal?.id === 'failure' && modal.page && !modal.transitioning && !modal.arenaRetry
            && this.host.snapshot().mode === 'normal') this.configureRevival(modal.page, this.host.snapshot());
    }

    private get hasRevivalAd(): boolean {
        const id = this.host.reviveAdUnitId.trim();
        return /^adunit-[0-9a-f]{16}$/i.test(id);
    }

    private async showRewardAd(placement: string): Promise<{ status: 'completed' | 'canceled' | 'failed' | 'unsupported' | 'requested' }> {
        if (this.adStartedAt !== null || !this.scope.isActive) return { status: 'failed' };
        const startedAt = Date.now(); this.adStartedAt = startedAt;
        const release = this.host.pauses.hold('reward-ad:' + placement);
        const disposeRelease = this.scope.add(release);
        this.layer.active = true;
        try {
            if (this.revivalTest?.startsWith('ad-')) {
                // 明确模拟2秒等待，以验证时钟、物理、触摸都在广告期间暂停。
                await new Promise<void>(resolve => setTimeout(resolve, 2000));
                return { status: this.revivalTest.slice(3) as 'completed' | 'canceled' | 'failed' };
            }
            if (!this.hasRevivalAd) return { status: 'unsupported' };
            return await showPlacementAd(placement,id=>AdManager.Instance.showRewardAd(id),
                (name,id,error)=>console.warn('[RewardAd] unavailable',name,id,error));
        } finally {
            try { await this.account.pauseRecovery(Math.max(0,Date.now()-startedAt)); }
            catch(error){console.warn('[Arena] ad recovery clock save failed',error);}
            this.adStartedAt = null;
            disposeRelease();
            if (this.scope.isActive) this.layer.active = !!(this.homePause || this.modal);
        }
    }

    requestBufferExpansion(): void {
        const snapshot = this.host.snapshot();
        if (!this.scope.isActive || this.homePause || this.modal || snapshot.terminal || snapshot.bufferCapacity >= 8) return;
        const { sessionId, bufferCapacity } = snapshot;
        void this.runRewarded('expand-buffer', () => this.host.snapshot().sessionId === sessionId
            && this.host.snapshot().bufferCapacity === bufferCapacity, () => this.host.expandBuffer(sessionId, bufferCapacity));
    }

    toolStock(tool:BoardTool):{expiring:number;arena:number;global:number}{
        const state=this.account.snapshot;
        return{expiring:this.account.expiringToolStock(tool,Date.now()),arena:state?.toolInventory[tool]??0,global:state?.globalToolInventory[tool]??0};
    }

    requestTool(tool:BoardTool):void {
        const snapshot = this.host.snapshot();
        if (!this.scope.isActive || this.homePause || this.modal || snapshot.terminal || this.toolUsePending) return;
        const remaining = snapshot.dailyToolRemaining?.[tool];
        if (remaining === 0) {
            this.host.showToast('本局该道具的使用次数已用完');
            return;
        }
        if (!this.host.canUseTool(tool)) return;
        if(tool==='flip'&&!snapshot.board.some(block => block.selectable && !!block.concealed)){
            this.host.showToast('当前没有可翻正的倒扣牌或侧立牌');
            return;
        }
        if(tool==='magnet'&&!snapshot.buffer.length){this.host.showToast('请先手动选择一张牌');return;}
        if(tool==='remove'&&!snapshot.buffer.length){this.host.showToast('底槽没有可移出的牌');return;}
        const sessionId = snapshot.sessionId;
        const showToolAd = (): Promise<void> => this.runRewarded('tool-'+tool,
            () => this.host.snapshot().sessionId === sessionId, () => this.host.applyTool(tool));
        const stock=this.toolStock(tool),arena=snapshot.mode==='arena';
        if (remaining !== undefined && stock.expiring === 0) {
            this.toolUsePending = true;
            void showToolAd().finally(() => { this.toolUsePending = false; });
            return;
        }
        if(remaining === undefined && stock.expiring+(arena?stock.arena:0)+stock.global===0){
            void showToolAd();
            return;
        }
        this.toolUsePending=true;
        void (async()=>{
            let source:Awaited<ReturnType<PlayerAccount['consumeTool']>>=null;
            let applied=false,restored=false;
            try{
                const now=Date.now();
                source=await this.account.consumeTool(tool,arena,now);
                if(!source){this.host.showToast('道具库存已变化，请重试');return;}
                if(this.scope.isActive&&!this.homePause&&!this.modal&&this.host.snapshot().sessionId===sessionId&&!this.host.snapshot().terminal)
                    applied=this.host.applyTool(tool);
                if(!applied){
                    await this.account.restoreTool(tool,source,now);restored=true;
                    this.host.showToast('本次未使用，已退回道具');
                }else if(!await this.account.confirmToolUse(tool,source))throw Error('Tool use confirmation failed');
            }catch(error){
                console.error('[Tools] use or refund failed',error);
                if(source&&!applied&&!restored){
                    try{await this.account.restoreTool(tool,source,Date.now());restored=true;}
                    catch(refundError){console.error('[Tools] refund retained for next start',refundError);}
                }
                this.host.showToast('道具操作失败，请重试');
            }finally{this.toolUsePending=false;this.host.onToolStockChanged();}
        })();
    }

    private async openDailyLobby():Promise<void>{
        if(this.dailyLobby||this.lobbyLoading||!this.homePause||!this.home||!this.scope.isActive)return;
        if(this.dailyOpening)return;
        if(Math.max(this.completed,this.host.normalLevel()-1)<3){this.host.showToast('成功通关普通模式3关后解锁每日挑战');return;}
        this.dailyOpening=true;
        const closeLoading = this.beginLobbyLoading('正在前往全国挑战');
        try {
            let regionId:string|null;
            try{regionId=(await this.daily.init()).region;}
            catch(error){if(this.scope.isActive)this.host.showToast(error instanceof Error?error.message:'每日云进度读取失败，请重试');return;}
            if(!this.scope.isActive||!this.homePause||this.dailyLobby)return;
            this.host.releaseTableEffects();
            const lobby:DailyChallengeLobby=new DailyChallengeLobby(this.safe,this.scope,{
                regionId,titleLevel:this.daily.state!.titleLevel??1,progress:this.daily.state!,
                toast:message=>this.host.showToast(message),
                onRanking:()=>{void this.openDailyRanking();},
                onBack:()=>{if(this.dailyEntering){lobby.notify('正在核对入场状态，请稍候');return;}if(this.dailyLobby===lobby)this.showHome();},
                onConfirmRegion:async id=>{await this.daily.select(id);lobby.setProgress(this.daily.state!);},
                onChallenge:()=>{void this.enterDaily();},
                onClaimChest:chestIndex=>this.claimDailyChest(lobby,chestIndex),
                fulfilledChests:day=>this.account.dailyChestFulfilledMaskForDay(day),
            });
            this.dailyLobby=lobby;this.home.node.active=this.backdrop.active=false;
            if(!this.dailyBackground){
                const bg=createUiNode(this.layer,'DailyFullScreenBackground',941,1672);bg.setSiblingIndex(this.safe.getSiblingIndex());this.dailyBackground=bg;
            }
            this.dailyBackground.active=true;this.resize();
            try{await lobby.load();if(this.scope.isActive&&this.dailyLobby===lobby){this.clearHomeTitle();this.resize();lobby.setEntryState(3-this.daily.state!.used,this.daily.state!.wins);const recovered=await this.reconcileDailyChests(this.daily.state!,lobby);if(recovered>0&&this.scope.isActive&&this.dailyLobby===lobby)lobby.notify('已自动补发未到账宝箱奖励');}}
            catch(error){if(this.scope.isActive&&this.dailyLobby===lobby){console.error('[DailyLobby] load failed',error);this.showHome();this.host.showToast('地图加载失败，请重试');}}
        } finally {
            this.dailyOpening = false;
            closeLoading();
        }
    }

    private async openDailyRanking():Promise<void>{
        if(!this.dailyLobby||this.dailyRanking||this.dailyRankingOpening||this.dailyEntering||!this.scope.isActive)return;
        this.dailyRankingOpening=true;
        const page=new DailyChallengeRanking(this.safe,this.scope,()=>this.daily.leaderboard(),()=>{page.dispose();if(this.dailyRanking===page)this.dailyRanking=undefined;});this.dailyRanking=page;
        try{await page.load();if(this.dailyRanking===page)this.resize();}catch(error){if(this.scope.isActive&&this.dailyRanking===page){page.dispose();if(this.dailyRanking===page)this.dailyRanking=undefined;this.host.showToast('全国榜加载失败，请重试');}}
        finally{this.dailyRankingOpening=false;}
    }

    private async enterDaily():Promise<void>{
        const lobby=this.dailyLobby;if(this.dailyEntering||!lobby||!this.scope.isActive)return;
        this.dailyEntering=true;let ticket:DailyTicket|undefined;
        lobby.setEntryState(3-(this.daily.state?.used??0),this.daily.state?.wins??0,true);
        try{
            await this.daily.request({action:'daily-load'});
            let completed=false;
            if(this.daily.state!.used>=3&&!this.daily.pendingTicket){
                const ad=await this.showRewardAd('daily-entry');if(!this.scope.isActive)return;
                if(ad.status!=='completed'){lobby.notify(ad.status==='canceled'?'未完整观看视频，未开局、未扣次数':'视频暂不可用，请稍后重试');return;}completed=true;
            }
            ticket=await this.daily.prepare(completed);if(!this.scope.isActive)return;
            await this.host.startDaily(ticket);if(!this.scope.isActive)return;
            try{await this.daily.enter(ticket.id);}catch(error){
                const state=await this.daily.request({action:'daily-load'});
                if(state.active?.id!==ticket.id||state.active.status!=='playing')throw error;
            }
            if(!this.scope.isActive)return;this.activeDaily=ticket;
            this.dailyRanking?.dispose();this.dailyRanking=undefined;
            this.dailyLobby?.dispose();this.dailyLobby=undefined;if(this.dailyBackground)this.dailyBackground.active=false;
            this.closeWardrobe();
            this.closeModal();this.home!.node.active=this.backdrop.active=this.layer.active=false;
            this.clearHomeTitle();
            this.host.setTableVisible(true);GameAudio.Instance.setScene(GameAudioCue.ArenaBgm);
            void this.consumeCosmeticTrialsForRound();
            const release=this.homePause;this.homePause=undefined;release?.();
        }catch(error){
            if(ticket){try{const state=await this.daily.request({action:'daily-load'});if(state.active?.id===ticket.id&&state.active.status==='loading')await this.daily.cancel(ticket.id);}catch{}}
            if(ticket&&this.scope.isActive&&this.dailyLobby===lobby)this.host.leaveDailyRound(ticket.id);
            if(this.scope.isActive&&this.dailyLobby===lobby)lobby.notify(error instanceof Error?error.message:'开局未完成，请重试核对次数');
        }finally{this.dailyEntering=false;if(this.scope.isActive&&this.dailyLobby===lobby)lobby.setEntryState(3-(this.daily.state?.used??0),this.daily.state?.wins??0);}
    }
    private async fulfillDailyChestLocally(state:DailyState,chestIndex:0|1|2,doubled:boolean,lobby?:DailyChallengeLobby,retrying=false):Promise<void>{
        const result=await this.account.applyDailyChestReward(state.day,chestIndex,doubled,Date.now());
        if(chestIndex===0)this.updateWalletDisplay();
        else if(chestIndex===1)this.host.onToolStockChanged();
        if(!this.scope.isActive||(lobby&&this.dailyLobby!==lobby))return;
        lobby?.setProgress(state);
        if(!lobby)return;
        if(result.status==='duplicate'){lobby.notify('今日该宝箱已领取');return;}
        const prefix=retrying?'补发成功：':'领取成功：';
        if(chestIndex===0){
            lobby.notify(result.status==='awarded'?prefix+'体力 +1':`宝箱已领取（当前体力已满 ${ENERGY_POLICY.max}/${ENERGY_POLICY.max}）`);
        }else if(chestIndex===1){
            lobby.notify(prefix+'翻面券×1（次日0点过期）');
        }else{
            lobby.notify(doubled?`${retrying?'补发':'双倍领取'}成功：每日印章 +2（累计 ${result.stamps} 枚）`:`${prefix}每日印章 +1（累计 ${result.stamps} 枚）`);
        }
    }
    private async reconcileDailyChests(state:DailyState,lobby?:DailyChallengeLobby):Promise<number>{
        const claimed=state.claimedChests??0,fulfilled=this.account.dailyChestFulfilledMaskForDay(state.day);
        let count=0;
        for(const idx of [0,1,2] as const){
            const bit=1<<idx;
            if((claimed&bit)===0||(fulfilled&bit)!==0)continue;
            const doubled=idx===2&&state.chestReceipts?.[String(idx)]?.doubled===true;
            try{
                const result=await this.account.applyDailyChestReward(state.day,idx,doubled,Date.now());
                if(result.status!=='duplicate'){
                    count++;
                    if(idx===0)this.updateWalletDisplay();
                    else if(idx===1)this.host.onToolStockChanged();
                }
            }catch(error){console.warn('[DailyChest] pending local fulfillment retained',idx,error);}
        }
        if(lobby&&this.scope.isActive&&this.dailyLobby===lobby)lobby.setProgress(state);
        return count;
    }
    private async claimDailyChest(lobby:DailyChallengeLobby,chestIndex:0|1|2):Promise<void>{
        if(this.dailyChestClaimPending||!this.scope.isActive||this.dailyLobby!==lobby)return;
        const bit=1<<chestIndex;
        const existing=this.daily.state;
        if(existing&&((existing.claimedChests??0)&bit)!==0){
            // 云端已记录领取但本地未落盘：直接按云端凭据幂等补发，不重复调用云端领奖或重看视频。
            this.dailyChestClaimPending=true;
            try{
                const doubled=chestIndex===2&&existing.chestReceipts?.['2']?.doubled===true;
                await this.fulfillDailyChestLocally(existing,chestIndex,doubled,lobby,true);
            }catch(error){
                console.error('[DailyChest] local retry failed',error);
                if(this.scope.isActive&&this.dailyLobby===lobby){lobby.setProgress(existing);lobby.notify('本地保存失败，请再次点击宝箱补发');}
            }finally{this.dailyChestClaimPending=false;}
            return;
        }
        if(chestIndex===2){
            const finish=async(doubled:boolean):Promise<boolean>=>{
                if(this.dailyChestClaimPending||!this.scope.isActive||this.dailyLobby!==lobby)return false;
                this.dailyChestClaimPending=true;
                let claimedState:DailyState|null=null;
                try{
                    if(doubled){
                        const ad=await this.showRewardAd('daily-chest-double');
                        if(!this.scope.isActive||this.dailyLobby!==lobby)return false;
                        if(ad.status!=='completed'){
                            lobby.notify(ad.status==='canceled'?'未完整观看视频，未领取双倍奖励，仍可直接领取':'视频暂不可用，仍可直接领取或稍后重试');
                            return false;
                        }
                    }
                    claimedState=await this.daily.claimChest(2,doubled);
                    if(!this.scope.isActive||this.dailyLobby!==lobby)return true;
                    await this.fulfillDailyChestLocally(claimedState,2,doubled,lobby,false);
                    return true;
                }catch(error){
                    if(this.scope.isActive&&this.dailyLobby===lobby){
                        if(claimedState){lobby.setProgress(claimedState);lobby.notify('本地保存失败，请点击宝箱补发奖励');return true;}
                        lobby.notify(error instanceof Error?error.message:'宝箱领取失败，请重试');
                    }
                    return false;
                }finally{this.dailyChestClaimPending=false;}
            };
            lobby.showChest3Confirm(()=>finish(false),()=>finish(true));
            return;
        }
        this.dailyChestClaimPending=true;
        let claimedState:DailyState|null=null;
        try{
            claimedState=await this.daily.claimChest(chestIndex,false);
            if(!this.scope.isActive||this.dailyLobby!==lobby)return;
            await this.fulfillDailyChestLocally(claimedState,chestIndex,false,lobby,false);
        }catch(error){
            if(this.scope.isActive&&this.dailyLobby===lobby){
                if(claimedState){lobby.setProgress(claimedState);lobby.notify('本地保存失败，请点击宝箱补发奖励');}
                else lobby.notify(error instanceof Error?error.message:'宝箱领取失败，请重试');
            }
        }finally{this.dailyChestClaimPending=false;}
    }
    private async exitDaily(retry=false):Promise<void>{
        const snapshot=this.host.snapshot();
        if(this.activeDaily){await this.daily.settle(this.activeDaily.id,snapshot.phase==='Won'?'won':snapshot.phase==='Lost'?'lost':'quit',snapshot.elapsedSeconds,snapshot.moveCount,snapshot.board.length+snapshot.buffer.length);this.activeDaily=undefined;}
        if(!this.scope.isActive)return;this.host.leaveDailyRound(snapshot.roundId);this.showHome();await this.openDailyLobby();
        if(retry&&this.dailyLobby)await this.enterDaily();
    }
    private async showDailyResult(snapshot:GameSnapshot,outcome:'won'|'lost'):Promise<void>{
        if(this.dailyResult)return;
        const scope=this.scope.child();
        this.homePause??=this.host.pauses.hold('daily-result');
        this.closeModal();
        this.host.setTableVisible(false);
        this.home!.node.active=false;this.backdrop.active=this.layer.active=true;
        const title=outcome==='won'?'每日挑战成功':'每日挑战结束';
        let heading='正在保存结果';
        let details='正在同步挑战记录…';
        let pending=false,saved=false;
        let render=()=>{};
        const save=async():Promise<boolean>=>{
            if(saved)return true;
            if(pending||!scope.isActive)return false;
            pending=true;
            heading='正在保存结果';
            details='正在同步挑战记录…';
            render();
            try{
                await this.daily.settle(snapshot.roundId,outcome,snapshot.elapsedSeconds,snapshot.moveCount,snapshot.board.length+snapshot.buffer.length);
                if(!scope.isActive)return false;
                saved=true;
                heading='结果已保存';
                const gained=outcome==='won'?(this.daily.state!.last?.points??1):0;
                const todayTier=Math.min(3,this.daily.state!.todayWins??0);
                details=`${outcome==='won'?`本局地区进度 +${gained} · `:''}今日阶梯 ${todayTier}/3
累计进度 ${this.daily.state!.wins} · 今日免费剩余 ${3-this.daily.state!.used}/3`;
                return true;
            }catch{
                heading='结果待同步';
                details='可重试保存，不会重复计入';
                return false;
            }finally{
                pending=false;
                if(scope.isActive)render();
            }
        };
        const back=async():Promise<void>=>{
            if(!await save()||pending||!scope.isActive)return;
            pending=true;
            render();
            try{await this.exitDaily();}
            catch{heading='返回大厅失败';details='结果已保存，请重试返回';}
            finally{pending=false;if(scope.isActive)render();}
        };
        const result:NonNullable<FunctionalPages['dailyResult']>={
            scope,
            onAction:action=>{
                if(pending||!scope.isActive)return;
                if(action==='restart')void save();
                else if(action==='resume'||action==='close')void back();
            },
        };
        this.dailyResult=result;
        void save();
        const pageScope=scope.child();
        try{
            const page=await this.mount('pause',pageScope);
            pageScope.assertActive();
            page.pageId='daily-result';
            page.node.name='DailyResult';
            page.setText('Content/Title',title);
            page.setText('Content/Btn_resume/Label','返回挑战大厅');
            page.setText('Content/Btn_restart/Label','重试保存');
            page.node.getChildByPath('Content/Btn_settings')!.active=false;
            page.node.getChildByPath('Content/Btn_home')!.active=false;
            const backButton=page.node.getChildByPath('Content/Btn_resume')!;
            const retryButton=page.node.getChildByPath('Content/Btn_restart')!;
            retryButton.setPosition(144,-215,0);
            const hero=page.node.getChildByPath('Content/PauseEmblem')!.getComponent(Sprite)!;
            hero.spriteFrame=null;
            render=()=>{
                page.setText('Content/Message',heading);
                page.setText('Content/ProgressWarning',details);
                retryButton.active=!saved&&!pending;
                backButton.setPosition(retryButton.active?-144:0,-215,0);
                backButton.getComponent(UITransform)!.setContentSize(retryButton.active?264:330,92);
                page.setButtonEnabled('Content/Btn_resume',!pending);
                page.setButtonEnabled('Content/Btn_close',!pending);
            };
            render();
            page.node.active=true;
            this.resize();
            void bindChallengeMascot(hero,outcome==='won'?'Won':'Lost',pageScope,150).then(mascot=>{
                if(pageScope.isActive)result.mascot=mascot;
            }).catch(error=>{if(pageScope.isActive)console.warn('[DailyResult] illustration unavailable',error);});
        }catch(error){
            if(!scope.isActive)return;
            pageScope.dispose();
            console.error('[DailyResult] panel unavailable',error);
            const root=createUiNode(this.safe,'DailyResultFallback',620,430);
            scope.add(()=>this.destroy(root));
            root.addComponent(BlockInputEvents);
            drawPanel(root.addComponent(Graphics),620,430,'#FFF9F0','#72C5FA',30);
            createLabelNode(root,'Title',title,34,hexColor('#173C6A'),580,64).node.setPosition(0,150,0);
            const status=createLabelNode(root,'Status','',26,hexColor('#214A76'),570,105);
            status.node.setPosition(0,50,0);
            const button=(name:string,text:string,y:number,action:string):Node=>{
                const node=createUiNode(root,name,400,64);
                node.setPosition(0,y,0);
                drawPanel(node.addComponent(Graphics),400,64,'#E9F6FF','#7CBFFF',22);
                createLabelNode(node,'Label',text,26,hexColor('#173C6A'),380,60);
                node.on(Node.EventType.TOUCH_END,()=>result.onAction(action));
                return node;
            };
            const retry=button('RetrySave','重试保存',-63,'restart');
            button('Back','返回挑战大厅',-146,'resume');
            render=()=>{status.string=heading+'\n'+details;retry.active=!saved&&!pending;};
            render();
        }
    }

    private installDailyToolButton(home:FunctionalPage):void{
        const node=home.node.getChildByPath('Content/Btn_skin');
        if(!node)throw Error('Daily tool button missing');
        const icon=node.getChildByName('Icon');if(icon)icon.active=false;
        home.setText('Content/Btn_skin/Label','每日道具');
        const gift=createUiNode(node,'DailyGift',68,58);gift.setPosition(0,21,0);
        const g=gift.addComponent(Graphics);
        g.fillColor=hexColor('#F7D777');g.roundRect(-25,-20,50,38,8);g.fill();
        g.fillColor=hexColor('#65B9EF');g.rect(-5,-20,10,47);g.fill();
        g.fillColor=hexColor('#FFF4D1');g.roundRect(-30,15,60,10,5);g.fill();
        this.dailyToolCount=createLabelNode(node,'DailyGiftCount','3/3',17,hexColor('#174C83'),58,23);
        this.dailyToolCount.node.setPosition(38,52,0);
        this.refreshDailyToolButton();
    }

    private completedLevel(): number {
        return Math.max(this.completed, this.host.normalLevel() - 1);
    }

    /** 返回当前局内生效的装扮配置（供 GameBootstrap 进入牌桌时按需加载远程资源）。 */
    activeGameplayCosmetics(): { readonly tileBack: string; readonly tableBg: string; readonly blessingSkin: EquippedBlessingSkin } {
        const completed = this.completedLevel();
        return {
            tileBack: this.account.effectiveCosmetic('tileBack', completed),
            tableBg: this.account.effectiveCosmetic('tableBg', completed),
            blessingSkin: this.account.equippedBlessingSkin(completed),
        };
    }

    private installWardrobeButton(home: FunctionalPage): void {
        const content = home.node.getChildByName('Content');
        if (!content) return;
        // 正式预制体优先；旧包未带入口时保留原程序化兜底，不重复创建同名按钮。
        let btn = content.getChildByName('Btn_wardrobe');
        if (!btn) {
            btn = createUiNode(content, 'Btn_wardrobe', 132, 56);
            btn.setPosition(-272, 552, 0);
            drawPanel(btn.addComponent(Graphics), 132, 56, '#FFF7DE', '#E1B44D', 26);
            const label = createLabelNode(btn, 'Label', '装扮', 24, hexColor('#7A4D10'), 112, 42);
            label.isBold = true;
            label.cacheMode = Label.CacheMode.NONE;
        }
        btn.on(Node.EventType.TOUCH_END, () => {
            if (!this.scope.isActive || !this.homePause || this.modal || this.cosmeticsModal || this.entering || this.dailyOpening || this.arenaEntering) return;
            GameAudio.Instance.play(GameAudioCue.UiClick, 'ui');
            this.openWardrobe();
        });
    }

    private openWardrobe(): void {
        if (!this.scope.isActive || !this.homePause || this.modal || this.cosmeticsModal) return;
        this.layer.active = true;
        const modal = new CosmeticsModal(this.safe, this.scope, {
            state: () => this.account.cosmetics,
            progress: () => this.account.cosmeticProgress(this.completedLevel()),
            equip: async (slot: CosmeticSlot, itemId: string) => {
                const ok = await this.account.equipCosmetic(slot, itemId, this.completedLevel());
                if (!ok) return false;
                if (slot === 'avatarFrame' || slot === 'rankBanner') this.worldBoardAt = 0;
                const state = this.account.cosmetics;
                void saveCloudCosmetics({ equipped: state.equipped, owned: state.owned }).catch(error => {
                    console.warn('[Cosmetics] cloud save retained locally', error);
                });
                return true;
            },
            trialWithAd: async (slot: CosmeticSlot, itemId: string) => {
                const ad = await this.showRewardAd('cosmetic-trial');
                if (!this.scope.isActive) return false;
                if (ad.status !== 'completed') {
                    this.host.showToast(ad.status === 'canceled' ? '未完整观看视频，未开启试用'
                        : ad.status === 'unsupported' ? '激励视频广告位尚未配置' : '视频暂不可用，请稍后重试');
                    return false;
                }
                return await this.account.grantCosmeticTrial(slot, itemId, COSMETIC_TRIAL_ROUNDS);
            },
            onClose: () => this.closeWardrobe(),
            showToast: message => this.host.showToast(message),
        });
        this.cosmeticsModal = modal;
        this.resize();
    }

    private closeWardrobe(): void {
        const modal = this.cosmeticsModal;
        this.cosmeticsModal = undefined;
        modal?.dispose();
    }

    private async syncCloudCosmetics(): Promise<void> {
        try {
            const remote = await loadCloudCosmetics();
            if (!this.scope.isActive || !remote) return;
            await this.account.mergeCloudCosmetics(remote);
        } catch (error) {
            console.warn('[Cosmetics] cloud sync unavailable, using local cosmetics', error);
        }
    }

    private async consumeCosmeticTrialsForRound(): Promise<void> {
        try {
            const expired = await this.account.consumeCosmeticTrials();
            if (this.scope.isActive && expired.length > 0) {
                const names = expired.map(slot => COSMETIC_SLOT_LABELS[slot]).join('、');
                this.host.showToast(`本局结束后「${names}」试用将到期`);
            }
        } catch (error) {
            console.warn('[Cosmetics] trial consumption save failed', error);
        }
    }
    private refreshDailyToolButton():void{
        const state=this.account.snapshot,home=this.home;
        if(!this.scope.isActive||!state||!home||!isValid(home.node,true)||!this.dailyToolCount)return;
        const day=Math.floor((Date.now()+8*60*60*1000)/(24*60*60*1000));
        const remaining=state.dailyGlobalToolDay!==null&&day<state.dailyGlobalToolDay?0
            :3-(state.dailyGlobalToolDay===day?state.dailyGlobalToolClaims:0);
        const nextText=remaining+'/3';
        if(this.dailyToolCount.string!==nextText)this.dailyToolCount.string=nextText;
        home.setButtonEnabled('Content/Btn_skin',remaining>0&&!this.dailyToolClaimPending);
    }
    private async claimDailyTool():Promise<void>{
        if(this.dailyToolClaimPending||!this.scope.isActive||!this.homePause)return;
        this.dailyToolClaimPending=true;this.refreshDailyToolButton();
        try{
            const tool=arenaRewardTool(Math.floor(Math.random()*0x100000000));
            const claims=await this.account.claimDailyGlobalTool(tool,Date.now());
            if(!this.scope.isActive||!this.homePause)return;
            if(claims===null){this.host.showToast('今日道具已领完，明天再来');return;}
            const names:Record<BoardTool,string>={magnet:'磁铁',remove:'移出',shuffle:'洗牌',flip:'翻面'};
            this.home?.setText('Content/Btn_skin/Label',names[tool]+'＋1');
            this.host.showToast('获得通用道具：'+names[tool]+'×1');
            this.host.onToolStockChanged();
        }catch(error){console.error('[Tools] daily claim failed',error);if(this.scope.isActive)this.host.showToast('领取失败，请重试');}
        finally{this.dailyToolClaimPending=false;this.refreshDailyToolButton();}
    }

    private async runRewarded(placement: string, valid: () => boolean, commit: () => boolean): Promise<void> {
        const result = await this.rewardedActions.attempt(placement, {
            isCurrent: () => this.scope.isActive && !this.homePause && !this.modal && !this.host.snapshot().terminal && valid(),
            commit,
        });
        if (!this.scope.isActive || result === 'applied') return;
        const messages: Record<Exclude<RewardedActionResult, 'applied'>, string> = {
            busy: '正在处理上一次视频奖励', stale: '牌局已变化，本次未执行', rejected: '当前状态无法使用，请重试',
            canceled: '视频未完整观看，未解锁或使用道具', failed: '视频暂不可用，未发放奖励',
            unsupported: this.hasRevivalAd ? '当前环境不支持视频，请在微信真机测试' : '激励视频广告位尚未配置',
        };
        this.host.showToast(messages[result]);
    }

    private configureRevival(page: FunctionalPage, snapshot: GameSnapshot, message?: string,retry=false,entryFromLobby=false): void {
        const balance = this.revival.balance;
        const supported = (retry||snapshot.terminal?.reason === 'full-buffer-stable'||snapshot.mode==='arena'&&snapshot.terminal?.reason==='time-expired') && !!balance;
        page.setButtonEnabled('Content/Btn_revive_video', supported);
        if (snapshot.mode === 'arena' && !retry) {
            page.setText('Content/Btn_revive_video/Label', '▶ 观看视频复活');
            this.updateRevivalCost(page);
            const timing = snapshot.terminal?.reason === 'time-expired' ? ` · 复活补${ARENA_TIMEOUT_REVIVE_SECONDS}秒` : '';
            page.setText('Content/AdHint', message ?? (snapshot.terminal?.reason === 'no-legal-moves'
                ? '本局无法继续，结束后可重新挑战' : '是否使用移出道具进行复活' + timing));
            return;
        }
        page.setText('Content/Btn_revive_video/Label', this.revival.usesResources ? entryFromLobby?'消耗资源开局':retry?'消耗资源再战':'1星星＋1体力复活'
            : this.revivalTest?.startsWith('ad-') ? entryFromLobby?'模拟视频开局':retry?'模拟视频再战':'测试：模拟视频复活' : entryFromLobby?'▶ 观看视频免费开局':retry?'▶ 观看视频免费再战':'▶ 观看视频免费复活');
        if (snapshot.mode === 'normal' && !retry) {
            const prompt = page.node.getChildByPath('Content/RevivalBalance');
            if (prompt) {
                this.updateRevivalCost(page, this.revival.usesResources ? ARENA_RETRY_COST : { stars: 0, energy: 0 });
                page.setText('Content/AdHint', '是否使用移出道具进行复活');
            }
            if (message) this.host.showToast(message);
            return;
        }
        const hint = snapshot.terminal?.reason === 'no-legal-moves' && !retry ? '本局已无可消除的牌，请重新挑战'
            : !balance ? '余额暂不可用，请重试或重新进入'
            : snapshot.terminal?.reason === 'time-expired' &&snapshot.mode!=='arena'? '本次仅开放满槽复活，请重新挑战'
            : `星星 ${balance.stars} · 体力 ${balance.energy}/${ENERGY_POLICY.max}\n${this.revival.usesResources ? '确认后扣除1星星和1体力' : '完整观看视频，不扣星星和体力'}`;
        if(retry){
            this.updateRevivalCost(page);
            page.setText('Content/AdHint', message ?? (!balance ? '余额暂不可用，请稍后重试'
                : this.revival.usesResources ? '扣除以上费用，开始新牌局' : '完整观看视频，免除以上费用开新局'));
        }else page.setText('Content/AdHint', message ?? (this.revivalTest ? '【测试钱包】' + hint : hint));
    }

    private updateRevivalCost(page:FunctionalPage, cost = ARENA_RETRY_COST):void {
        const content=page.node.getChildByName('Content')!;
        let row=content.getChildByName('RevivalBalance');
        if(!row){
            row=createUiNode(content,'RevivalBalance',400,54);row.setPosition(0,42,0);
            const star=this.host.canvas.getComponentsInChildren(Sprite).find(s=>s.node.name==='Star_Icon')?.spriteFrame;
            const heart=this.home?.node.getChildByPath('Content/EnergyIcon')?.getComponent(Sprite)?.spriteFrame;
            for(const [name,x,frame] of [['Stars',-100,star],['Energy',100,heart]] as const){
                const plate=createUiNode(row,name,180,54);plate.setPosition(x,0,0);
                drawPanel(plate.addComponent(Graphics),180,54,'#EDF7FF','#B5D8ED',24);
                const icon=createUiNode(plate,'Icon',36,36);icon.setPosition(-53,0,0);
                const sprite=icon.addComponent(Sprite);sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.spriteFrame=frame??null;
                if(frame){const size=frame.originalSize,scale=Math.min(36/size.width,36/size.height);icon.getComponent(UITransform)!.setContentSize(size.width*scale,size.height*scale);}
                createLabelNode(plate,'Revival'+name+'Value','--',26,hexColor('#214C80'),104,42).node.setPosition(21,0,0);
            }
        }
        page.setText('Content/RevivalBalance/Stars/RevivalStarsValue', String(-cost.stars));
        page.setText('Content/RevivalBalance/Energy/RevivalEnergyValue', String(-cost.energy));
    }

    private async reviveRound(modal: OpenModal): Promise<void> {
        const id = modal.failureSessionId, revision = modal.failureRevision, page = modal.page;
        if (!id || revision === undefined || !page || modal.transitioning) return;
        const isCurrent = (): boolean => {
            const snapshot = this.host.snapshot();
            return this.scope.isActive && modal.scope.isActive && this.modal === modal && snapshot.sessionId === id
                && snapshot.revision === revision && (snapshot.terminal?.reason === 'full-buffer-stable'||snapshot.mode==='arena'&&snapshot.terminal?.reason==='time-expired');
        };
        if (!isCurrent()) return;
        const paidAd = this.host.snapshot().mode === 'arena';
        modal.transitioning = true;
        this.setModalButtons(page, false);
        page.setText('Content/AdHint', !paidAd && this.revival.usesResources ? '正在确认复活…' : '正在加载视频…');
        let result: RevivalResult = 'failed';
        try {
            result = await this.revival.attempt({ isCurrent, commit: () => this.host.revive(id, revision) },
                paidAd ? 'ad-and-resources' : 'standard');
            if (!this.scope.isActive || !modal.scope.isActive || this.modal !== modal) return;
            if (result === 'revived-resources' || result === 'revived-ad' || result === 'revived-paid-ad') {
                this.updateWalletDisplay();
                this.closeModal();
                this.host.showToast(result === 'revived-ad' ? '视频完成，已免费复活' : '已扣除1星星和1体力，继续本局');
                return;
            }
        } catch (error) { console.error('[Revival] revive failed', error); }
        finally {
            if (this.scope.isActive && modal.scope.isActive && this.modal === modal) {
                modal.transitioning = false;
                this.setModalButtons(page, true);
                const messages: Partial<Record<RevivalResult, string>> = {
                    canceled: '视频未完整观看，未复活、未扣费', failed: '视频暂不可用，未复活、未扣费',
                    unsupported: this.hasRevivalAd ? '当前环境不支持视频，请在微信真机测试' : '激励视频广告位尚未配置，未扣费',
                    'save-failed': '余额保存失败，未复活，请重试', 'refund-failed': '余额退款保存失败，请重新进入核对',
                    rejected: '当前牌局无法复活，费用已退回', stale: '牌局状态已变化，未执行复活',
                    unavailable: '余额暂不可用，请重新进入',
                    'insufficient-resources': '复活需要1星星和1体力',
                };
                const message = messages[result] ?? '请稍后重试';
                if (paidAd) this.host.showToast(message);
                this.configureRevival(page, this.host.snapshot(), paidAd ? undefined : message);
            }
        }
    }

    onSelection(): void {
        if (!this.preferences.vibration) return;
        try { this.pulse?.(); } catch { /* Optional platform feedback must never interrupt a selection. */ }
    }

    private async grantNormalStar(reward:Promise<StarRewardResult>,sessionId?:string):Promise<void>{
        try{
            const result=await reward;
            if(!this.scope.isActive||result==='duplicate')return;
            this.updateWalletDisplay();
            const text=result==='awarded'?`获得1星星 · ${this.account.balance?.stars}/${MAX_STARS}`:`星星已满 · ${MAX_STARS}/${MAX_STARS}`;
            if(sessionId)this.host.onNormalStarReward(sessionId,text);
            else this.host.showToast(text);
        }catch(error){console.error('[Stars] reward save failed',error);if(this.scope.isActive)this.host.showToast('星星奖励保存失败，请稍后重试');}
    }

    recordNormalMeld():void{
        if(!this.scope.isActive||this.host.snapshot().mode!=='normal')return;
        void this.grantNormalStar(this.account.grantNormalDailyMeld(Date.now()));
    }

    recordWin(level: number,seconds: number,sessionId:string): void {
        if(!Number.isSafeInteger(level)||level<1||!Number.isFinite(seconds)||seconds<0||seconds>MAX_NORMAL_ROUND_SECONDS)return;
        if (level > this.completed) { this.completed = level; this.save('completed', level); }
        if(this.scope.isActive)void this.grantNormalStar(this.account.grantNormalClear(level),sessionId);
        this.worldBoardAt=0;
        void this.worldScores.record(level,seconds).then(()=>{this.worldBoardAt=0;})
            .catch(error=>console.warn('[WorldLeaderboard] score pending',error));
        const rounded=Math.ceil(seconds);
        if(!this.friendBest||level>this.friendBest.level||level===this.friendBest.level&&rounded<this.friendBest.seconds){
            this.friendBest={level,seconds:rounded};
            this.save('friendBest',this.friendBest);
        }
        FriendLeaderboard.Instance.recordWin(level, seconds);
    }

    /** 使用首页已就绪的本地美术覆盖实际等待，目标页就绪后同帧撤掉并恢复交互。 */
    private beginLobbyLoading(caption: string): () => void {
        const node = createUiNode(this.layer, 'LobbyLoading', 720, 1280);
        node.addComponent(BlockInputEvents);
        const frame = this.backdrop.getComponent(Sprite)!.spriteFrame!;
        const { width, height } = frame.originalSize;
        const background = createUiNode(node, 'Sky', width, height);
        const sky = background.addComponent(Sprite);
        sky.sizeMode = Sprite.SizeMode.CUSTOM;
        sky.spriteFrame = frame;
        const content = createUiNode(node, 'LoadingContent', 720, 1280);
        if (this.lobbyMascot) {
            const size = this.lobbyMascot.originalSize;
            const mascotNode = createUiNode(content, 'CloudMascot', 252, 252 * size.height / size.width);
            mascotNode.setPosition(0, 42, 0);
            const mascot = mascotNode.addComponent(Sprite);
            mascot.sizeMode = Sprite.SizeMode.CUSTOM;
            mascot.trim = false;
            mascot.spriteFrame = this.lobbyMascot;
        }
        const plate = createUiNode(content, 'CaptionPlate', 362, 58);
        plate.setPosition(0, this.lobbyMascot ? -143 : 0, 0);
        drawPanel(plate.addComponent(Graphics), 362, 58, '#F4FBFF', '#9CD7FA', 29);
        const label = createLabelNode(plate, 'Caption', caption, 28, hexColor('#173C6A'), 338, 48);
        label.isBold = true;
        this.lobbyLoading = { node, background, content };
        this.resize();
        return () => {
            if (this.lobbyLoading?.node !== node) return;
            this.lobbyLoading = undefined;
            this.destroy(node);
        };
    }

    private resize(): void {
        const state = this.host.viewport.snapshot;
        const width = state.physicalWidth / view.getScaleX(), height = state.physicalHeight / view.getScaleY();
        this.layer.getComponent(UITransform)!.setContentSize(width, height);
        this.host.viewport.applyContent(this.safe);
        const scale = Math.max(width / 900, height / 1600);
        this.backdrop.setScale(scale, scale, 1);
        if (this.lobbyLoading) {
            const { node, background, content } = this.lobbyLoading;
            node.getComponent(UITransform)!.setContentSize(width, height);
            const size = background.getComponent(UITransform)!;
            const cover = Math.max(width / size.width, height / size.height);
            background.setScale(cover, cover, 1);
            this.host.viewport.applyContent(content);
        }
        if(this.dailyBackground){this.dailyBackground.setScale(1,1,1);this.dailyBackground.getComponent(UITransform)!.setContentSize(width,height);
            this.dailyLobby?.fitBackground(this.dailyBackground,width,height);}
        const safeScale = this.safe.scale.x;
        this.dailyRanking?.fit(width/safeScale,height/safeScale,-this.safe.position.x/safeScale,-this.safe.position.y/safeScale);
        for (const child of this.safe.children) {
            const blocker = child.getChildByName('ModalBlocker');
            if (!blocker) continue;
            blocker.getComponent(UITransform)!.setContentSize(width / safeScale, height / safeScale);
            blocker.setPosition(-this.safe.position.x / safeScale, -this.safe.position.y / safeScale, 0);
        }
        const shade = this.profilePrompt?.getChildByName('Shade')?.getComponent(Graphics);
        if (shade) {
            const shadeWidth = width / safeScale, shadeHeight = height / safeScale;
            shade.node.getComponent(UITransform)!.setContentSize(shadeWidth, shadeHeight);
            shade.node.setPosition(-this.safe.position.x / safeScale, -this.safe.position.y / safeScale, 0);
            shade.clear();
            shade.rect(-shadeWidth / 2, -shadeHeight / 2, shadeWidth, shadeHeight);
            shade.fill();
        }
    }

    private async _onClickGameClub(): Promise<void> {
        const api = typeof wx !== 'undefined' ? wx : (globalThis as { wx?: GameClubApi }).wx;
        const report = (message: string): void => {
            if (!this.scope.isActive || !this.homePause || !this.home?.node.activeInHierarchy
                || this.modal || this.entering) return;
            this.home?.setText('Content/Btn_more/Label', '游戏圈暂不可用');
            try { api?.showModal?.({ title: '游戏圈提示', content: message, showCancel: false }); }
            catch (error) { console.warn('[FunctionalPages] 游戏圈提示显示失败', error); }
        };
        if (!api?.createPageManager) {
            console.warn('[FunctionalPages] 当前环境不支持游戏圈跳转');
            report('当前微信环境不支持游戏圈页面，请使用手机微信最新版本扫码预览或打开体验版测试。');
            return;
        }
        if (this.gameClubPending) return;
        this.gameClubPending = true;
        this.home?.setText('Content/Btn_more/Label', '游戏圈');
        let stage = '加载';
        try {
            let page = this.gameClubPage;
            if (!page) {
                page = this.gameClubPage = api.createPageManager();
                const ownedPage = page;
                this.scope.add(() => {
                    try { ownedPage.destroy(); }
                    catch (error) { console.warn('[FunctionalPages] 游戏圈页面释放失败', error); }
                });
            }
            await page.load({ openlink: GAME_CLUB_OPENLINK });
            // 加载期间离开首页或退出场景后，不能再弹出迟到的页面。
            if (!this.scope.isActive || !this.homePause || !this.home?.node.activeInHierarchy
                || this.modal || this.entering) return;
            stage = '显示';
            await page.show();
            console.log('[FunctionalPages] 游戏圈页面已显示');
        } catch (error) {
            if (!this.scope.isActive) return;
            const detail = error as { errCode?: number; errMsg?: string; message?: string } | null;
            const message = detail?.errMsg ?? detail?.message ?? String(error);
            if (detail?.errCode === -3 && /developer tools|开发者工具/i.test(message)) {
                console.warn('[FunctionalPages] 开发者工具暂不支持游戏圈页面', error);
                report('微信开发者工具暂不支持打开游戏圈。请使用顶部「预览」生成二维码，用手机微信扫码测试，或打开体验版验证。');
            } else {
                console.error('[FunctionalPages] 游戏圈' + stage + '失败', error);
                report('游戏圈' + stage + '失败（' + (detail?.errCode ?? '未知错误') + '）\n' + message);
            }
        } finally {
            this.gameClubPending = false;
        }
    }

    private async mount(id: keyof typeof prefabs, scope: LifecycleScope): Promise<FunctionalPage> {
        const handle = await ResManager.Instance.acquire('Prefabs/Pages/' + prefabs[id], Prefab,
            { bundle, scope, timeoutMs: 15000 });
        scope.assertActive();
        const node = instantiate(handle.value);
        scope.add(() => this.destroy(node));
        const page = node.getComponent(FunctionalPage);
        if (!page || page.pageId !== id) throw new Error('Invalid functional page ' + id);
        node.active = false;
        this.safe.addChild(node);
        node.on('ui-action', this.action, this);
        scope.add(() => { if (isValid(node, true)) node.off('ui-action', this.action, this); });
        return page;
    }

    private async open(id: Modal, failure?: FailurePresentation, arenaInfo?: 'rules' | 'energy', huRules=false): Promise<void> {
        if (!this.scope.isActive) return;
        const previous = this.modal;
        const parent = failure ? undefined : previous;
        if (parent && !(id === 'settings' && parent.id === 'pause' && parent.page && !parent.transitioning)) return;
        const scope = (parent?.scope ?? this.scope).child();
        const modal: OpenModal = { id, scope, parent, failureSessionId: failure?.snapshot.sessionId, failureRevision: failure?.snapshot.revision, arenaInfo,arenaRetry:failure?.retry,arenaEntryFromLobby:failure?.entryFromLobby,arenaEntryTargetId:failure?.targetAttemptId };
        this.modal = modal;
        try {
            // 中文注释：设置嵌套在暂停页，沿用暂停租约；加载、失败回退和关设置都不会推进牌局。
            if (parent?.page) this.setModalButtons(parent.page, false);
            else scope.add(this.host.pauses.hold('functional-' + id));
            scope.assertActive();
            // 中文注释：若暂停或帮助加载时计时刚归零，先持有失败租约，再回收原弹窗。
            if (failure) (previous?.parent ?? previous)?.scope.dispose();
            // Block underlying HUD and touch gestures while an asset is loading.
            this.layer.active = true;
            const page = await this.mount(id, scope);
            scope.assertActive();
            if (failure && this.host.snapshot().sessionId !== failure.snapshot.sessionId) { this.closeModal(); return; }
            if (id === 'settings') {
                page.setToggle('sound', this.preferences.sound);
                page.setToggle('vibration', !!this.pulse && this.preferences.vibration);
                page.setToggle('spirit', false);
                page.setButtonEnabled('Content/Rows/Toggle_spirit', false);
                if (!this.pulse) page.setButtonEnabled('Content/Rows/Toggle_vibration', false);
                page.setText('Content/Hint', this.pulse ? '精灵暂未开放' : '当前设备不支持震动 · 精灵暂未开放');
            } else if (id === 'pause' && this.host.snapshot().mode==='arena') {
                page.setText('Content/Btn_restart/Label','再开一局（确认费用）');
                page.setText('Content/Btn_home/Label','返回擂台首页');
            } else if (id === 'ranking') {
                this.rankingTab='world';
                scope.add(() => FriendLeaderboard.Instance.hide());
                page.node.getChildByPath('Content/RankingScroll')!.active = false;
                page.node.getChildByPath('Content/Header')!.active = true;
                page.node.getChildByPath('Content/OwnAvatar')!.active = false;
                page.setText('Content/OwnTitle', '我的世界排名');
                page.setText('Content/OwnRank', '查询中');
                page.setText('Content/OwnScore', '—');
                const empty = createLabelNode(page.node.getChildByName('Content')!, 'RankingStatus', '正在加载世界榜…', 27, hexColor('#1D416A'), 560, 500);
                empty.node.setPosition(0, 0, 0);
                scope.add(()=>{this.clearWorldRows();this.profilePrompt=undefined;});
            } else if (id === 'rules' && huRules) {
                const content=page.node.getChildByName('Content')!;
                for(const name of ['Chi','Peng','Gang','Kong','Hu','Invalid','NotePlate']){const n=content.getChildByName(name);if(n)n.active=false;}
                page.setText('Content/Title','胡牌与收益');
                const title=content.getChildByName('Title')!.getComponent(Label)!;
                title.font=null;title.useSystemFont=true;title.fontFamily='serif';
                const notes=content.getChildByName('Notes')!,text=notes.getComponent(Label)!;
                notes.setPosition(0,20,0);notes.getComponent(UITransform)!.setContentSize(560,880);
                text.font=null;text.useSystemFont=true;text.fontFamily='serif';text.fontSize=26;text.lineHeight=39;
                text.enableWrapText=true;text.overflow=Label.Overflow.SHRINK;
                text.string=[
                    '【怎样胡牌】',
                    '先凑齐四副，再用一块同牌双块作将。',
                    '两张分开的单牌不能作将，联块不能拆。',
                    '吃：单牌和联牌凑成同花色连续3张，可以隔位。',
                    '碰：相同3张；杠：相同4张。联块不能拆。',
                    '',
                    '【胡牌有什么收益】',
                    '将牌先与同牌伙伴一起按碰或杠收尾。',
                    '平胡只补将；高番另清以下组数：',
                    ...[2,3,5].map(power=>Object.values(FAN_RULES).filter(rule=>rule.power===power).map(rule=>rule.label).join('、')+'：最多'+power+'组'),
                    '每组为吃3张、碰3张或杠4张。',
                    '平胡只补将，高番再清其他完整组合。',
                    '根据余牌动态选择，实际清除组数可能减少。',
                    '',
                    this.host.snapshot().mode==='arena'
                        ? `【擂台积分】吃${ARENA_BASE_POINTS.chi}分、碰${ARENA_BASE_POINTS.peng}分、杠${ARENA_BASE_POINTS.kong}分，连击3/6/10/20档另加1/2/3/5分；胡牌另加分：平胡${ARENA_HU_POINTS.pinghu}，碰碰胡/断幺九${ARENA_HU_POINTS.pengpenghu}，全带幺/一条龙${ARENA_HU_POINTS.quandaiyao}，清一色/清碰/四杠${ARENA_HU_POINTS.qingyise}；挑战他人时需高于擂主分才算反超。`
                        : '【通关】清空桌面和底槽即可通关。胡牌本身不直接增加星星，星星按现有通关奖励发放。',
                ].join('\n');
            } else if (id === 'rules' && (arenaInfo || this.host.snapshot().mode==='arena')) {
                modal.arenaInfo=arenaInfo??'rules';
                this.configureArenaInfo(page,modal.arenaInfo);
            } else if (id === 'rules') {
                page.setText('Content/Chi/Description', '同花色连续三张');
                page.setText('Content/Notes', '◆ 吃可隔位，支持嵌张\n◆ 单块占1格，联块占2格且不能拆\n◆ 凑满四副后听牌，同牌双块作将可胡');
            } else if (failure) {
                const normal = failure.snapshot.mode === 'normal' && !failure.retry;
                const normalPrompt = normal && failure.snapshot.terminal?.reason === 'full-buffer-stable' && !failure.showFinalFailure;
                if (normalPrompt) modal.normalRevivalPrompt = failure;
                if(failure.snapshot.mode==='arena'||failure.retry||normalPrompt){
                    page.setText('Content/Title',normalPrompt?'合成栏满了':failure.entryFromLobby?'开始擂台？':failure.retry?'再战一局？':'继续挑战？');
                    page.setText('Content/Btn_home/Label',failure.retry?'暂不开始':failure.snapshot.terminal?.reason==='no-legal-moves'?'结束本局':'不用了');
                    page.node.getChildByPath('Content/Btn_restart')!.active=false;
                    page.setText('Content/Encouragement',failure.retry?'使用资源或视频，开始新的牌局':failure.snapshot.terminal?.reason==='time-expired'?'时间已到，是否继续本局？':failure.snapshot.terminal?.reason==='no-legal-moves'?'没有可消除的牌，本局结束':'底槽已满，是否继续本局？');
                    const content=page.node.getChildByName('Content')!;
                    // 只先询问继续，不提前展示带失败角色和重开入口的完整结算面板。
                    content.getChildByName('Hero')!.active=false;
                    content.getChildByName('Panel')!.setPosition(0,0,0);
                    content.getChildByName('Panel')!.getComponent(UITransform)!.setContentSize(620,420);
                    content.getChildByName('TitlePlaque')!.setPosition(0,208,0);
                    content.getChildByName('Title')!.setPosition(0,211,0);
                    content.getChildByName('Encouragement')!.setPosition(0,110,0);
                    content.getChildByPath('Decoration/BlossomTop')!.setPosition(-265,200,0);
                    content.getChildByPath('Decoration/CloudBottom')!.setPosition(-250,-184,0);
                    content.getChildByPath('Decoration/BlossomBottom')!.setPosition(264,-194,0);
                    for(const [name,x]of [['Btn_home',-130],['Btn_revive_video',130]] as const){
                        const button=content.getChildByName(name)!;button.setPosition(x,-112,0);button.getComponent(UITransform)!.setContentSize(240,102);
                        const label=button.getChildByName('Label')!;label.getComponent(UITransform)!.setContentSize(226,92);label.getComponent(Label)!.fontSize=28;label.getComponent(Label)!.enableWrapText=false;label.getComponent(Label)!.overflow=Label.Overflow.SHRINK;
                    }
                    content.getChildByName('AdHint')!.setPosition(0,-25,0);
                    if (normalPrompt) this.updateRevivalCost(page);
                }
                if(failure.snapshot.mode!=='arena'&&!failure.retry&&!normalPrompt)page.setText('Content/Encouragement', failure.snapshot.terminal?.reason === 'time-expired'
                    ? '时间到，休息一下再试' : failure.snapshot.terminal?.reason === 'no-legal-moves'
                        ? '没有可消除的牌，再试一次吧' : '底槽已满，休息一下再试');
                page.node.getChildByPath('Content/Btn_close')!.active = false;
                this.configureRevival(page, failure.snapshot,undefined,failure.retry,failure.entryFromLobby);
                const hint = page.node.getChildByPath('Content/AdHint')!;
                if (normal && !normalPrompt) hint.active = false;
                hint.getComponent(UITransform)!.setContentSize(520,58);
                hint.getComponent(Label)!.fontSize = 21;
                hint.getComponent(Label)!.lineHeight = 27;
                for(const name of ['Btn_daily','DailyHint'])page.node.getChildByPath('Content/'+name)!.active=false;
            }
            modal.page = page;
            if(modal.arenaInfo==='energy')this.updateArenaEnergyPage(modal);
            if (parent?.page) parent.page.node.active = false;
            page.node.active = true;
            this.resize();
            if(id==='ranking')void this.refreshWorldBoard(modal);
            if (failure) {
                const hero = page.node.getChildByPath('Content/Hero')?.getComponent(Sprite);
                if (hero?.node.active) {
                    void bindChallengeMascot(hero, 'Lost', scope, 260).then(player => {
                        if (scope.isActive) modal.mascot = player;
                    }).catch(error => {
                        if (scope.isActive) console.warn('[FunctionalPages] failure illustration unavailable', error);
                    });
                }
            }
        } catch (error) {
            if (!scope.isActive) return;
            this.closeModal();
            console.error('[FunctionalPages] unable to open ' + id, error);
            if (failure) failure.showFallback();
            else this.host.showToast('页面加载失败，请重试');
        }
    }

    private async enterRound(): Promise<void> {
        const home = this.home;
        if (!home || this.entering) return;
        this.entering = true;
        home.setButtonEnabled('Content/Btn_start', false);
        home.setText(startLabel, '牌局加载中…');
        try {
            await this.host.start();
            this.updateWalletDisplay();
            if (!this.scope.isActive) return;
            this.closeWardrobe();
            this.clearHomeTitle();
            this.host.setTableVisible(true);
            void this.consumeCosmeticTrialsForRound();
            GameAudio.Instance.setScene(GameAudioCue.GameBgm);
            this.backdrop.active = home.node.active = this.layer.active = false;
            const release = this.homePause;
            this.homePause = undefined;
            release?.();
        } catch (error) {
            if (!this.scope.isActive) return;
            this.host.setTableVisible(false);
            home.setText(startLabel, '加载失败 · 点击重试');
            console.error('[FunctionalPages] unable to start game', error);
        } finally {
            this.entering = false;
            if (this.scope.isActive) home.setButtonEnabled('Content/Btn_start', true);
        }
    }

    private readonly action = (event: FunctionalUIAction): void => {
        const { page, action, value } = event;
        if (!this.scope.isActive) return;
        if (action !== 'sound') GameAudio.Instance.play(GameAudioCue.UiClick, 'ui');
        if(page==='daily-result'){
            this.dailyResult?.onAction(action);
            return;
        }
        if (page === 'home') {
            if (!this.homePause || this.modal || this.entering) return;
            if (action === 'start') {
                void this.enterRound();
            } else if (action === 'settings' || action === 'ranking') {
                void this.open(action);
            } else if (action === 'daily') {
                void this.openDailyLobby();
            } else if (action === 'arena') {
                this.openArena();
            } else if (action === 'more') {
                void this._onClickGameClub();
            } else if (action === 'invite') {
                // Must initiate the WeChat share request in the click handler.
                void ShareManager.Instance.share({ title: '来云端雀一起玩，看看谁能消除更多麻将！' }).then(result => {
                    if (!this.scope.isActive || !this.homePause) return;
                    if (result.status === 'unsupported') this.host.showToast('请在微信小游戏中分享给好友');
                    else if (result.status === 'failed') this.host.showToast('分享暂不可用，请稍后再试');
                    // `requested` only means the share panel was requested, not that a friend received it.
                }).catch(error => {
                    console.warn('[FunctionalPages] invite share unavailable', error);
                    if (this.scope.isActive && this.homePause) this.host.showToast('分享暂不可用，请稍后再试');
                });
            } else if(action==='skin'){
                void this.claimDailyTool();
            }
            return;
        }
        const modal = this.modal;
        if (!modal?.page || modal.id !== page || modal.transitioning) return;
        if(modal.arenaInfo==='energy'&&action==='done'){void this.refillArenaEnergyPage(modal);return;}
        if (page === 'failure') {
            if(modal.arenaRetry){
                if(action==='home'){this.closeModal();return;}
                if(action==='revive_video')void this.retryArenaFromModal(modal);
                return;
            }
            if (action === 'revive_video') { void this.reviveRound(modal); return; }
            if (action === 'home' && modal.normalRevivalPrompt) {
                void this.open('failure', { ...modal.normalRevivalPrompt, showFinalFailure: true });
                return;
            }
            if (action === 'restart' || action === 'home') this.leaveRound(modal, action);
            return;
        }
        if (action === 'close' || action === 'done') { this.closeModal(); return; }
        if (page === 'pause') {
            if (action === 'resume') this.closeModal();
            else if (action === 'settings') void this.open('settings');
            else if (action === 'restart' || action === 'home') this.leaveRound(modal, action);
            return;
        }
        if (page === 'settings' && (action === 'sound' || action === 'vibration') && typeof value === 'boolean') {
            if (action === 'vibration' && !this.pulse) return;
            this.preferences[action as Preference] = value;
            if (action === 'sound') GameAudio.Instance.setEnabled(value);
            this.save(action, value);
        }
        if (page === 'ranking' && (action === 'tab_friends' || action === 'tab_world')) {
            this.rankingTab=action==='tab_friends'?'friends':'world';
            if(this.rankingTab==='friends') {
                this.clearWorldRows();
                const content=modal.page.node.getChildByName('Content')!;
                const status=content.getChildByName('RankingStatus')!.getComponent(Label)!;
                status.string='正在检查好友榜授权…';
                modal.page.setText('Content/OwnTitle','我的好友排名');
                modal.page.setText('Content/OwnRank','查询中');
                modal.page.setText('Content/OwnScore','最高关卡\n同关比用时');
                void (async()=>{
                    if(this.friendPermissionDenied){
                        const allowed=await FriendLeaderboard.Instance.openSettings();
                        if(!allowed){if(this.modal===modal&&this.rankingTab==='friends')status.string='请在微信设置中开启好友关系权限，再点好友榜';return;}
                        this.friendPermissionDenied=false;
                    }
                    const result=await FriendLeaderboard.Instance.show(content);
                    if(this.modal!==modal||this.rankingTab!=='friends')return;
                    // 首次授权前写入微信托管成绩可能失败；进入好友榜后重试本地最佳成绩。
                    if(result==='shown'&&this.friendBest)FriendLeaderboard.Instance.recordWin(this.friendBest.level,this.friendBest.seconds);
                    this.friendPermissionDenied=result==='denied';
                    status.string=result==='shown'?'':result==='denied'?'请点好友榜，在微信设置中开启好友关系权限'
                        :result==='unsupported'?'好友榜仅在微信小游戏中可用'
                        :result==='privacy-required'?'好友榜授权暂不可用，请稍后重试'
                        :result==='failed'?'好友榜暂不可用，请稍后重试':'';
                    modal.page?.setText('Content/OwnRank',result==='shown'?'见榜单':'—');
                })().catch(error=>{console.warn('[FriendLeaderboard] open failed',error);if(this.modal===modal)status.string='好友榜暂不可用，请稍后重试';});
            } else {
                FriendLeaderboard.Instance.hide();
                modal.page.setText('Content/OwnTitle','我的世界排名');
                void this.refreshWorldBoard(modal);
            }
        }
    };

    private openArena(page: 'lobby' | 'victory' = 'lobby'): void {
        if (this.arena || this.lobbyLoading || !this.homePause || !this.home || !this.scope.isActive) return;
        const closeLoading = page === 'lobby' ? this.beginLobbyLoading('正在前往擂台赛') : undefined;
        GameAudio.Instance.setScene(GameAudioCue.HomeBgm);
        this.home.node.active = false;
        this.backdrop.active = false;
        const arena = new ArenaOverlay(this.safe, this.layer, this.host.viewport, () => {
            if (this.arena === arena) { this.disposeArena(); this.showHome(); }
        }, message => this.host.showToast(message), {
            data: () => ({score:this.cloudArena?(this.cloudBoard?.lifetimePoints??null):(this.account.snapshot?.arenaPoints??null),energy:this.account.balance?.energy ?? 0,energyMax:ENERGY_POLICY.max,
                title:arenaTitleStage(this.account.snapshot?.arenaTitle.progress??0),cost:1,starCost:this.account.snapshot?.arenaIntroPlayed?ARENA_RETRY_COST.stars:0,
                recoverySeconds:this.account.secondsToEnergy(this.adStartedAt ?? Date.now())}),
            start: async () => {await this.requestArenaEntry();},challenge:async target=>{await this.requestArenaEntry(target);},retry:async()=>{await this.requestArenaRetry();}, energy: async () => { await this.addArenaEnergy(); },
            help: () => { void this.open('rules',undefined,'rules'); },
            result: () => this.arenaResult,
            weekly:()=>this.cloudBoard,
            refreshWeekly:()=>{void this.refreshArenaCloud(true);},
            publish:()=>this.publishArena(),
            rewardIcon: tool => this.host.canvas.getComponentsInChildren(Sprite).find(sprite=>sprite.node.name==='Icon'&&sprite.node.parent?.name===tool)?.spriteFrame??null,
        });
        this.arena = arena;
        this.arenaCleanup=this.scope.add(() => arena.dispose());
        void arena.show(page).then(()=>{
            if(this.arena===arena&&!this.home?.node.active)this.clearHomeTitle();
        }).finally(closeLoading);
        void this.refreshArenaCloud();
    }
    private warmArenaPages(): void {
        this.releaseArenaPageWarmup();
        const scope = this.scope.child();
        this.arenaPageWarmup = scope;
        // 中文注释：整段擂台流程保留大厅页，并在牌局中准备胜利页，避免结算和返回时重载远程 Bundle。
        for (const page of ['ArenaLobbyPage', 'ArenaVictoryPage']) {
            void ResManager.Instance.acquire('Prefabs/Pages/' + page, Prefab,
                { bundle: 'game-arena', scope, timeoutMs: 45000 }).catch(error => {
                if (scope.isActive) console.warn('[ArenaUI] page prefetch failed: ' + page, error);
            });
        }
    }
    private releaseArenaPageWarmup(): void {
        const scope = this.arenaPageWarmup;
        this.arenaPageWarmup = undefined;
        scope?.dispose();
    }
    private disposeArena(): void {
        const cleanup=this.arenaCleanup;this.arenaCleanup=undefined;this.arena=undefined;cleanup?.();
    }

    private configureArenaInfo(page:FunctionalPage,kind:'rules'|'energy'):void {
        const content=page.node.getChildByName('Content')!;
        for(const name of ['Chi','Peng','Gang','Invalid','NotePlate'])content.getChildByName(name)!.active=false;
        const notes=content.getChildByName('Notes')!;
        notes.setPosition(0,20,0);notes.getComponent(UITransform)!.setContentSize(560,820);
        const label=notes.getComponent(Label)!;label.fontSize=26;label.lineHeight=39;label.enableWrapText=true;
        label.overflow=Label.Overflow.SHRINK;label.verticalAlign=Label.VerticalAlign.TOP;
        if(kind==='rules'){
            page.setText('Content/Title','擂台赛规则');
            page.setText('Content/Notes',[
                '【首摆】无人挑战，结束后结算胜利。',
                '【对局】180张，10分钟；首次开局1体力，',
                '此后每局1星星＋1体力；缺任一项可完整看视频免两项。',
                '开始后退出不退还，主动退出不计分。',
                '【体力】6分钟恢复1点，最多6点；',
                '首页＋完整视频补1点，总量上限6点。',
                '【凑副】单块＋联块组成同花色连续3张，可隔位吃；',
                '碰为单块＋同牌双块，杠为两同牌双块；',
                '四副后配将牌胡，双块不能拆。',
                '【底槽】6格起步，视频逐次扩至8格。',
                '【积分】碰6、吃7、杠7；连击窗口8秒。',
                '3／6／10／20连击，每次额外加1／2／3／5分。',
                '【胡牌加分】平胡10、碰碰胡／断幺九25、',
                '全带幺／一条龙45、清一色／清碰／四杠80。',
                '【复活】满槽和超时先询问复活；',
                '完整看视频后扣1星星和1体力。',
                '不用了则结算；超时复活另补时间。',
                '【道具】移出退回整槽；洗牌保留底槽／凑副；',
                '翻面视频翻正当前可点击的倒扣／侧牌。',
                '【称号】真正清桌或严格突破个人最高分，',
                '获得1次有效进度；同局最多记录1次。',
                '仅开局、主动退出不推进；未清桌且未破纪录不推进。',
                '广告、暂停期间计时停止；挑战他人时需高于擂主分才算反超。',
            ].join('\n'));
        }else{
            label.verticalAlign=Label.VerticalAlign.CENTER;label.horizontalAlign=Label.HorizontalAlign.CENTER;
            const feedback=createLabelNode(content,'ArenaEnergyFeedback','',23,hexColor('#214C80'),560,70);
            feedback.node.setPosition(0,-405,0);feedback.enableWrapText=true;feedback.overflow=Label.Overflow.SHRINK;
        }
    }

    private updateArenaEnergyPage(modal:OpenModal):void {
        const page=modal.page;if(!page)return;
        const energy=this.account.balance?.energy;
        const seconds=this.account.secondsToEnergy(this.adStartedAt??Date.now());
        const signature=JSON.stringify([energy,seconds,!!modal.transitioning]);
        if(modal.energySignature===signature)return;modal.energySignature=signature;
        const time=seconds===null?'已达上限':`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
        page.setText('Content/Title',energy===0?'体力不足':'补充体力');
        page.setText('Content/Notes',`当前体力 ${energy??'--'}/${ENERGY_POLICY.max}\n\n每6分钟自动恢复1点\n恢复倒计时 ${time}\n\n完整观看视频补充1点体力\n总量最多${ENERGY_POLICY.max}点，未完整观看不增加\n\n首次开局消耗1点；此后开局还需1星星\n开始后退出不退还`);
        page.setText('Content/Btn_done/Label',modal.transitioning?'正在观看…':energy===ENERGY_POLICY.max?'体力已满':'▶ 视频补1点');
        page.setButtonEnabled('Content/Btn_done',energy!==undefined&&energy<ENERGY_POLICY.max&&!modal.transitioning);
        page.setButtonEnabled('Content/Btn_close',!modal.transitioning);
    }

    private async refillArenaEnergyPage(modal:OpenModal):Promise<void> {
        if(modal.transitioning||this.account.balance?.energy===ENERGY_POLICY.max)return;
        modal.transitioning=true;this.updateArenaEnergyPage(modal);
        try{
            const message=await this.addArenaEnergy();
            if(this.modal===modal&&modal.scope.isActive)modal.page!.setText('Content/ArenaEnergyFeedback',message);
        }catch(error){
            console.error('[Arena] energy page failed',error);
            if(this.modal===modal&&modal.scope.isActive)modal.page!.setText('Content/ArenaEnergyFeedback','保存或视频加载失败，请重试');
        }finally{
            modal.transitioning=false;
            if(this.modal===modal&&modal.scope.isActive)this.updateArenaEnergyPage(modal);
        }
    }

    private async addArenaEnergy(): Promise<string> {
        const notice=(message:string):string=>{this.arena?.showNotice(message);return message;};
        if (!this.account.balance)return notice('体力数据读取失败，请重新进入');
        if (this.account.balance.energy >= ENERGY_POLICY.max)return notice('体力已满');
        const arena=this.arena;
        const result=await this.rewardedActions.attempt('arena-energy',{
            isCurrent:()=>this.scope.isActive && !!arena && this.arena===arena,
            commit:()=>true,
        });
        if(!this.scope.isActive||this.arena!==arena)return '页面已关闭，未补充体力';
        if(result!=='applied')return notice(result==='canceled'?'视频未完整观看，未补充体力':this.hasRevivalAd?'视频暂不可用':'激励视频广告位尚未配置');
        if(await this.account.addAdEnergy(Date.now())) {this.updateWalletDisplay();return notice('已增加1点体力');}
        return notice('体力已满');
    }

    private async requestArenaRetry():Promise<void> {
        if(!this.scope.isActive||this.modal||!this.arenaResult||!this.homePause)return;
        if(this.arenaResult.challenge?.outcome==='pending'){
            if(this.challengeSettling||!this.activeChallenge)return;
            this.arena?.showNotice('正在重新同步本局成绩…');
            await this.showArenaChallengeResult(this.host.snapshot(),this.activeChallenge);
            return;
        }
        await this.open('failure',{snapshot:this.host.snapshot(),showFallback:()=>{},retry:true,targetAttemptId:this.arenaResult.challenge?.targetAttemptId});
    }

    private async requestArenaEntry(targetAttemptId?:string):Promise<void> {
        if(!this.scope.isActive||this.modal||this.arenaEntering||!this.arena||!this.homePause)return;
        const account=this.account.snapshot;
        if(!account){this.arena.showNotice('体力与星星数据读取失败，请重新进入');return;}
        if(!account.arenaIntroPlayed){await this.enterArena('entry',targetAttemptId);return;}
        await this.open('failure',{snapshot:this.host.snapshot(),showFallback:()=>{},retry:true,entryFromLobby:true,targetAttemptId});
    }

    private async retryArenaFromModal(modal:OpenModal):Promise<void> {
        if(modal.transitioning||!modal.page||!modal.arenaRetry||this.modal!==modal)return;
        modal.transitioning=true;this.setModalButtons(modal.page,false);
        const current=()=>this.scope.isActive&&modal.scope.isActive&&this.modal===modal;
        let message='本次未开始，未扣费';
        try{
            let payment:ArenaEntryPayment='retry-resources';
            if(!this.revival.balance){message='余额暂不可用，请稍后重试';return;}
            if(!this.revival.usesResources){
                modal.page.setText('Content/AdHint','正在加载再战视频…');
                const ad=await this.showRewardAd('arena-retry');
                if(!current())return;
                if(ad.status!=='completed'){message=ad.status==='canceled'?'视频未完整观看，未开新局、未扣费':ad.status==='unsupported'?'广告位尚未配置，未开新局、未扣费':'视频暂不可用，未开新局、未扣费';return;}
                payment='retry-ad';
            }
            if(!current())return;
            if(await this.enterArena(payment,modal.arenaEntryTargetId))return;
            message='本次未能开始，费用未扣除或已退回，请重试';
        }catch(error){console.error('[Arena] retry failed',error);message='再战处理失败，请重试并核对余额';}
        finally{
            if(current()){
                modal.transitioning=false;this.setModalButtons(modal.page!,true);
                this.configureRevival(modal.page!,this.host.snapshot(),message,true,modal.arenaEntryFromLobby);
            }
        }
    }

    private async enterArena(payment:ArenaEntryPayment,targetAttemptId?:string): Promise<boolean> {
        if(this.arenaEntering||!this.scope.isActive)return false;
        if(!this.account.snapshot){this.arena?.showNotice('体力数据读取失败，请重新进入');return false;}
        this.arenaEntering=true;
        this.arenaNavigation++;
        let ticket: ArenaTicket | null = null;
        try {
            const previous=this.host.snapshot();
            if(previous.mode==='arena' && this.account.snapshot?.activeArena?.status==='playing') await this.finishArenaAccount(previous);
            this.activeChallenge=null;
            ticket=await this.account.reserveArena(Math.floor(Math.random()*0x7fffffff),Date.now(),payment);
            if(!ticket){
                if(payment!=='entry'){this.host.showToast('资源或牌局状态已变化，未开新局、未扣费');return false;}
                if(this.arena){await this.arena.show('lobby');this.arena.showNotice('体力不足，请点击＋观看视频补充');}
                await this.open('rules',undefined,'energy');
                this.host.showToast('体力不足，可返回擂台首页补充');return false;
            }
            this.homePause ??= this.host.pauses.hold('arena-loading');
            if(targetAttemptId&&!this.cloudArena)throw Error('云端挑战暂不可用');
            const remote=this.cloudArena?await this.cloudArena.begin(ticket.id,targetAttemptId):null;
            if(targetAttemptId&&remote?.challenge?.targetAttemptId!==targetAttemptId)throw Error('挑战目标无效');
            await this.host.startArena(remote?{...ticket,seed:remote.seed}:ticket, remote?.challenge?.targetScore ?? null);
            if(!this.scope.isActive)return false;
            if(!await this.account.confirmArena(ticket.id))throw Error('开局保存失败，请重试');
            // 避免 3D 牌局期间同时驻留 game-arena 远程大厅/胜利页贴图，降低 iOS 峰值显存；结算时按需加载。
            this.activeChallenge=remote?.challenge??null;
            this.arenaResult=null;
            this.closeWardrobe();
            this.closeModal();this.disposeArena();
            this.home!.node.active=this.backdrop.active=this.layer.active=false;
            this.clearHomeTitle();
            this.host.setTableVisible(true);this.updateWalletDisplay();
            void this.consumeCosmeticTrialsForRound();
            GameAudio.Instance.setScene(GameAudioCue.ArenaBgm);
            const release=this.homePause;this.homePause=undefined;release?.();
            return true;
        } catch(error){
            let message='本次开局未完成，未扣入场体力';
            if(ticket) {
                try { message=await this.account.cancelLoading(ticket.id,Date.now())?'牌局加载失败，本次费用已退回':'牌局状态已更新，请返回擂台首页重试'; }
                catch(failure){message='开局失败，退款保存未完成，请重新进入核对体力';console.error('[Arena] entry refund failed',failure);}
            }
            if(this.scope.isActive){this.arena?.showNotice(message);this.host.showToast(message);}
            console.error('[Arena] start failed',error);
            return false;
        } finally {this.arenaEntering=false;}
    }

    showArenaVictory(snapshot: GameSnapshot): boolean {
        if(snapshot.mode!=='arena'||snapshot.arenaOutcome?.outcome!=='won'||!this.scope.isActive)return false;
        const navigation = this.arenaNavigation;
        this.arenaResult={roundId:snapshot.roundId,elapsedSeconds:snapshot.elapsedSeconds,moveCount:snapshot.moveCount,
            basePoints:snapshot.arenaScore?.basePoints??0,comboPoints:snapshot.arenaScore?.comboPoints??0,totalPoints:snapshot.arenaScore?.totalPoints??0,
            rewardTool:arenaRewardTool(snapshot.generation?.seed??0)};
        this.homePause ??= this.host.pauses.hold('arena-result');
        this.closeModal();
        this.host.setTableVisible(false);this.home!.node.active=false;this.layer.active=true;
        if(this.activeChallenge){void this.showArenaChallengeResult(snapshot,this.activeChallenge);return true;}
        GameAudio.Instance.play(GameAudioCue.ResultWin);
        void this.finishArenaAccount(snapshot).catch(error=>console.error('[Arena] win settlement failed',error)).finally(()=>{
            if(!this.scope.isActive||this.arenaNavigation!==navigation||this.arenaResult?.roundId!==snapshot.roundId)return;
            this.disposeArena();
            this.openArena('victory');
        });
        return true;
    }

    private async showArenaChallengeResult(snapshot:GameSnapshot,target:NonNullable<CloudArenaAttempt['challenge']>):Promise<void>{
        if(this.challengeSettling)return;
        this.challengeSettling=true;
        const navigation = this.arenaNavigation;
        try{
            if(!this.cloudArena)throw Error('云端挑战暂不可用');
            await this.recordArenaTitle(snapshot);
            if(!snapshot.arenaScore)throw Error('擂台积分缺失');
            await this.cloudArena.capture(snapshot.roundId,arenaScorePayload(snapshot.arenaScore.basePoints,snapshot.arenaScore.comboPoints,snapshot.arenaScore.totalPoints,snapshot.moveCount,snapshot.elapsedSeconds));
            await this.cloudArena.flush();
            const receipt=await this.cloudArena.receipt(snapshot.roundId);
            if(!receipt?.challenge||receipt.challenge.targetAttemptId!==target.targetAttemptId||receipt.challenge.targetScore!==target.targetScore
                ||receipt.points!==snapshot.arenaScore?.totalPoints)throw Error('挑战结算回执不一致');
            const outcome=receipt.challenge.outcome;
            this.arenaResult={...this.arenaResult!,challenge:{targetAttemptId:target.targetAttemptId,targetScore:target.targetScore,outcome}};
            await this.applyChallengeReceipt(snapshot.roundId,receipt.points,outcome);
            await this.cloudArena.acknowledgeChallenge(snapshot.roundId);
            await this.refreshArenaCloud(true);
            GameAudio.Instance.play(outcome==='won'?GameAudioCue.ResultWin:GameAudioCue.ResultLose);
            this.activeChallenge=null;
        }catch(error){
            console.error('[Arena] challenge sync pending',error);
            this.arenaResult={...this.arenaResult!,challenge:{targetAttemptId:target.targetAttemptId,targetScore:target.targetScore,outcome:'pending'}};
            this.host.showToast('云端成绩待同步，请联网后返回擂台查看积分');
        }finally{this.challengeSettling=false;}
        if(!this.scope.isActive||this.arenaNavigation!==navigation||this.arenaResult?.roundId!==snapshot.roundId)return;
        this.disposeArena();this.openArena('victory');
    }

    private recordArenaTitle(snapshot:GameSnapshot):Promise<boolean>{
        if(snapshot.mode!=='arena'||snapshot.phase!=='Won'&&snapshot.arenaOutcome?.outcome!=='won')return Promise.resolve(false);
        if(!snapshot.arenaScore)return Promise.reject(Error('Arena title score missing'));
        return this.account.recordArenaTitleResult(snapshot.roundId,snapshot.arenaScore.totalPoints,snapshot.phase==='Won');
    }
    private async finishArenaAccount(snapshot:GameSnapshot):Promise<boolean>{
        await this.recordArenaTitle(snapshot);
        const finished=snapshot.phase==='Won'||snapshot.arenaOutcome?.outcome==='won';
        return this.account.finishArena(snapshot.roundId,!this.activeChallenge&&finished,this.activeChallenge?0:snapshot.arenaScore?.totalPoints??0);
    }

    recordArenaWin(snapshot: GameSnapshot): void {
        if(snapshot.mode!=='arena'||snapshot.phase!=='Won'&&snapshot.arenaOutcome?.outcome!=='won')return;
        if(this.activeChallenge){void this.recordArenaTitle(snapshot).catch(error=>console.error('[Arena] title save failed',error));return;}
        this.recordCloudArena(snapshot);
        void this.finishArenaAccount(snapshot).catch(error=>console.error('[Arena] win save failed',error));
    }

    private recordCloudArena(snapshot:GameSnapshot):void {
        if(!this.cloudArena||this.capturedCloudRounds.has(snapshot.roundId))return;
        this.capturedCloudRounds.add(snapshot.roundId);
        // 本局积分先落盘，再由队列提交；响应丢失仍可按同一局号重试。
        void Promise.resolve().then(async()=>{
            if(!snapshot.arenaScore)throw Error('擂台积分缺失');
            await this.cloudArena!.capture(snapshot.roundId,arenaScorePayload(snapshot.arenaScore.basePoints,snapshot.arenaScore.comboPoints,snapshot.arenaScore.totalPoints,snapshot.moveCount,snapshot.elapsedSeconds));
            await this.cloudArena!.flush();await this.refreshArenaCloud(true);
        }).catch(error=>{this.capturedCloudRounds.delete(snapshot.roundId);console.warn('[ArenaCloud] score pending',error);if(this.scope.isActive)this.host.showToast('积分保存或同步失败，请保持页面稍后重试');});
    }
    private async syncChallengeReceipts():Promise<void>{
        if(!this.cloudArena)return;
        for(const {roundId,receipt} of await this.cloudArena.challengeReceipts()){
            if(!receipt.challenge)continue;
            await this.applyChallengeReceipt(roundId,receipt.points,receipt.challenge.outcome);
            await this.cloudArena.acknowledgeChallenge(roundId);
        }
    }
    private async applyChallengeReceipt(roundId:string,points:number,outcome:'won'|'lost'):Promise<void>{
        const applied=await this.account.applyVerifiedChallenge(roundId,points,outcome);
        const saved=this.account.snapshot?.arenaChallengeSettlements[roundId];
        if(!applied&&(saved?.points!==points||saved.outcome!==outcome))throw Error('挑战成绩未能保存');
    }
    private refreshArenaCloud(force=false):Promise<void>{
        if(!this.cloudArena||!force&&this.cloudBoard&&Date.now()-this.cloudBoardAt<60000)return Promise.resolve();
        if(this.cloudBoardRequest)return this.cloudBoardRequest;
        const request=this.cloudArena.board().then(board=>{if(this.scope.isActive){this.cloudBoard=board;this.cloudBoardAt=Date.now();}})
            .catch(error=>{console.warn('[ArenaCloud] leaderboard unavailable',error);if(this.scope.isActive){
                if(Date.now()-this.cloudBoardAt>=60000)this.cloudBoard=null;
                if(this.arena&&!this.cloudBoard)this.arena.showNotice('周榜暂未加载，请稍后重试');
            }})
            .finally(()=>{this.cloudBoardRequest=undefined;});
        this.cloudBoardRequest=request;return request;
    }

    private async publishArena():Promise<'published'|'unavailable'>{
        const match=this.arenaResult,cloud=this.cloudArena;
        if(!match||!cloud)return 'unavailable';
        // 同一局的保存可能仍在后台执行；队列串行等待后再发布，服务端只认可已结算凭据。
        await cloud.capture(match.roundId,arenaScorePayload(match.basePoints,match.comboPoints,match.totalPoints,match.moveCount,match.elapsedSeconds));
        await cloud.flush();
        const result=await cloud.publish(match.roundId);
        if(result.status==='published')await this.refreshArenaCloud(true);
        return result.status;
    }

    /** 守擂结果适配入口；当前首摆结算与发起页点击均不调用它。 */
    async recordArenaDefenseReward(settlement:ArenaRewardSettlement):Promise<boolean> {
        const reward=await this.account.grantArenaDefenseReward(settlement);
        if(!reward)return false;
        if(this.scope.isActive)this.arena?.showNotice('守擂成功，获得'+{magnet:'磁铁',remove:'移出',shuffle:'洗牌',flip:'翻面'}[reward.tool]+'×1');
        return true;
    }

    private async returnArenaLobby(): Promise<void> {
        this.arenaNavigation++;
        const snapshot=this.host.snapshot();
        if(snapshot.mode==='arena')await this.finishArenaAccount(snapshot);
        this.activeChallenge=null;
        this.homePause ??= this.host.pauses.hold('arena-lobby');
        this.host.leaveFailedRound();this.closeModal();
        this.disposeArena();this.openArena();
    }

    private async refreshWorldBoard(modal:OpenModal):Promise<void>{
        const page=modal.page,status=page?.node.getChildByPath('Content/RankingStatus')?.getComponent(Label);
        if(!page||!status)return;
        status.string=this.worldBoard?'':'正在加载世界榜…';
        try{
            if(!this.worldBoard||Date.now()-this.worldBoardAt>=60000){
                this.worldBoardRequest??=loadWorldBoard().then(board=>{this.worldBoard=board;this.worldBoardAt=Date.now();return board;}).finally(()=>{this.worldBoardRequest=undefined;});
            }
            const board=this.worldBoardRequest?await this.worldBoardRequest:this.worldBoard!;
            if(!modal.scope.isActive||this.modal!==modal||this.rankingTab!=='world')return;
            this.clearWorldRows();
            status.string=board.entries.length?'':'暂无玩家成绩';
            if(board.entries.length)this.renderWorldRows(page.node.getChildByName('Content')!,board.entries,modal.scope);
            page.setText('Content/OwnRank',board.self?`第${board.self.rank}名`:'未上榜');
            page.setText('Content/OwnScore',board.self?`${board.self.level}关 · ${board.self.seconds}秒`:'完成关卡后上榜');
            const needsProfile=sys.platform===sys.Platform.WECHAT_GAME&&!this.worldProfileAutoSaved&&!board.self?.avatarUrl;
            if(needsProfile&&!this.worldProfileConsentDismissed&&!this.worldProfileAutoChecked){
                this.worldProfileAutoPending??=syncAuthorizedWorldProfile().finally(()=>{
                    this.worldProfileAutoChecked=true;
                    this.worldProfileAutoPending=undefined;
                });
                const synced=await this.worldProfileAutoPending;
                if(!modal.scope.isActive||this.modal!==modal||this.rankingTab!=='world')return;
                if(synced){
                    this.worldProfileAutoSaved=true;
                    this.worldBoardAt=0;
                    void this.refreshWorldBoard(modal);
                    return;
                }
            }
            if(needsProfile&&!this.worldProfileConsentDismissed){
                this.showProfileConsent(modal);
            }
        }catch(error){
            if(!modal.scope.isActive||this.modal!==modal||this.rankingTab!=='world')return;
            if(this.worldBoard){
                const board=this.worldBoard;this.clearWorldRows();
                if(board.entries.length)this.renderWorldRows(page.node.getChildByName('Content')!,board.entries,modal.scope);
                page.setText('Content/OwnRank',board.self?`第${board.self.rank}名`:'未上榜');
                page.setText('Content/OwnScore',board.self?`${board.self.level}关 · ${board.self.seconds}秒`:'完成关卡后上榜');
                status.string='显示上次榜单，连接恢复后可刷新';
            }else{status.string=error instanceof Error?error.message:'榜单暂不可用';page.setText('Content/OwnRank','未连接');}
        }
    }

    private renderWorldRows(content:Node,entries:readonly WorldEntry[],scope:LifecycleScope):void {
        const rowsScope=this.worldRowsScope=scope.child();
        const rows=this.worldRows=createUiNode(content,'WorldRankingRows',600,560);
        const cosmeticBindings: { sprite: Sprite; frameName: string }[] = [];
        entries.slice(0,8).forEach((entry,index)=>{
            const y=222-index*64;
            if(entry.rankBanner && entry.rankBanner !== 'default'){
                const bannerNode=createUiNode(rows,'RankBanner'+index,592,56);
                bannerNode.setPosition(0,y,0);
                const bannerSprite=bannerNode.addComponent(Sprite);
                bannerSprite.sizeMode=Sprite.SizeMode.CUSTOM;
                bannerSprite.trim=false;
                cosmeticBindings.push({ sprite: bannerSprite, frameName: entry.rankBanner });
            }
            createLabelNode(rows,'Rank'+index,String(entry.rank),23,hexColor('#285B94'),50,48).node.setPosition(-264,y,0);
            const avatar=createUiNode(rows,'Avatar'+index,42,42);
            avatar.setPosition(-218,y,0);
            drawPanel(avatar.addComponent(Graphics),42,42,'#B7DFFF','#72A9DC',21);
            createLabelNode(rows,'Name'+index,entry.name,22,hexColor('#244C78'),200,48).node.setPosition(-80,y,0);
            createLabelNode(rows,'Score'+index,`${entry.level}关 · ${entry.seconds}秒`,21,hexColor('#2E659B'),176,48).node.setPosition(185,y,0);
            if(entry.avatarUrl){
                // Cocos 节点只允许一个 UI 渲染组件；蓝色圆形 Graphics 留在父节点，头像放到子节点。
                const image=createUiNode(avatar,'AvatarImage',42,42);
                const sprite=image.addComponent(Sprite);
                sprite.sizeMode=Sprite.SizeMode.CUSTOM;
                bindWorldAvatar(sprite,entry.avatarUrl,rowsScope);
            }
            if(entry.avatarFrame){
                // 128×128 头像框中心圆孔为 84px（比例 84/128 = 0.656），64×64 外框正好套住 42×42 头像。
                const frameNode=createUiNode(avatar,'AvatarFrame',64,64);
                const frameSprite=frameNode.addComponent(Sprite);
                frameSprite.sizeMode=Sprite.SizeMode.CUSTOM;
                frameSprite.trim=false;
                cosmeticBindings.push({ sprite: frameSprite, frameName: entry.avatarFrame });
            }
        });
        if(cosmeticBindings.length){
            rowsScope.add(CosmeticsLoader.Instance.onBeforeReleaseUi(()=>{
                for(const binding of cosmeticBindings){
                    if(isValid(binding.sprite,true))binding.sprite.spriteFrame=null;
                }
            }));
            rowsScope.add(()=>CosmeticsLoader.Instance.releaseUiCosmetics());
            void CosmeticsLoader.Instance.loadAvatarFramesAtlas().then(atlas=>{
                if(!rowsScope.isActive||!atlas)return;
                for(const binding of cosmeticBindings){
                    if(!isValid(binding.sprite,true))continue;
                    const frame=atlas.getSpriteFrame(binding.frameName);
                    if(frame)binding.sprite.spriteFrame=frame;
                }
            });
        }
    }

    private clearWorldRows():void {
        this.worldRowsScope?.dispose();
        this.worldRowsScope=undefined;
        if(this.worldRows)this.destroy(this.worldRows);
        this.worldRows=undefined;
    }

    private showProfileConsent(modal:OpenModal):void {
        if(this.profilePrompt||this.modal!==modal||!modal.scope.isActive||this.rankingTab!=='world')return;
        const overlay=this.profilePrompt=createUiNode(this.safe,'ProfileConsent',720,1280);
        overlay.addComponent(BlockInputEvents);
        const shade=createGraphicsNode(overlay,'Shade',720,1280);
        shade.fillColor=new Color(14,35,65,170);
        shade.rect(-360,-640,720,1280);shade.fill();
        shade.node.addComponent(BlockInputEvents);
        this.resize();
        const card=createGraphicsNode(overlay,'Card',580,330);
        drawPanel(card,580,330,'#F7FBFF','#76B2EA',32);
        createLabelNode(overlay,'Title','展示头像与昵称',32,hexColor('#1B467A'),520,52).node.setPosition(0,100,0);
        const description=createLabelNode(overlay,'Description','仅用于世界排行榜展示；拒绝后仍可匿名上榜和正常游戏。',23,hexColor('#365C83'),530,95);
        description.enableWrapText=true;
        description.node.setPosition(0,20,0);
        let destroyNative:(()=>void)|null=null;
        const close=():void=>{destroyNative?.();destroyNative=null;if(this.profilePrompt===overlay)this.profilePrompt=undefined;this.destroy(overlay);};
        const finish=(result:Awaited<ReturnType<typeof requestWorldProfile>>):void=>{
            close();
            if(!modal.scope.isActive||this.modal!==modal)return;
            if(result.status==='accepted'){
                this.worldProfileAutoSaved=true;
                this.worldBoardAt=0;
                this.host.showToast('头像昵称已更新');
                void this.refreshWorldBoard(modal);
            }else if(result.status==='denied'){
                this.worldProfileConsentDismissed=true;
                this.save('worldProfileConsentDismissed',true);
                this.host.showToast('已保持匿名，游戏照常进行');
            }
            else{
                this.worldProfileConsentDismissed=true;
                this.save('worldProfileConsentDismissed',true);
                console.warn('[WorldProfile] profile unavailable',result.error);
                this.host.showToast('资料暂不可用，仍可匿名上榜');
            }
        };
        const button=(name:string,label:string,x:number,onTap:()=>void):void=>{
            const node=createUiNode(overlay,name,220,64);node.setPosition(x,-95,0);
            drawPanel(node.addComponent(Graphics),220,64,name==='Allow'?'#74B9F5':'#DBE9F7','#5B9CDD',23);
            createLabelNode(node,'Label',label,25,hexColor('#194579'),210,55);
            node.on(Node.EventType.TOUCH_END,onTap);
        };
        button('Decline','暂不展示',-125,()=>{
            this.worldProfileConsentDismissed=true;
            this.save('worldProfileConsentDismissed',true);
            close();this.host.showToast('已保持匿名，游戏照常进行');
        });
        button('Allow','同意展示',125,()=>{
            // 中文注释：微信授权 API 在玩家触摸回调内同步发起；弹窗关闭不撤销正在进行的平台请求。
            const request=requestWorldProfile();
            close();
            void request.then(finish);
        });
        // 小游戏优先使用原生用户信息按钮，位置覆盖上方的“同意展示”视觉按钮。
        const viewport=this.host.viewport.snapshot;
        const pixels=viewport.pixels.toViewport({x:375,y:703});
        const dpr=viewport.devicePixelRatio,scale=viewport.pixels.scale;
        destroyNative=createWorldProfileButton({left:pixels.x/dpr,top:(viewport.physicalHeight-pixels.y)/dpr,
            width:220*scale/dpr,height:64*scale/dpr},finish);
        modal.scope.add(close);
    }

    private setModalButtons(page: FunctionalPage, enabled: boolean): void {
        const actions = page.pageId === 'failure' ? ['restart', 'home', 'revive_video'] : ['close', 'resume', 'restart', 'settings', 'home'];
        for (const action of actions) {
            page.setButtonEnabled('Content/Btn_' + action, enabled);
        }
    }

    private leaveRound(modal: OpenModal, action: 'restart' | 'home'): void {
        if(this.host.snapshot().mode==='daily'){
            if(modal.transitioning)return;modal.transitioning=true;this.setModalButtons(modal.page!,false);
            void this.exitDaily(action==='restart').catch(()=>{if(this.scope.isActive)this.host.showToast('结果尚未同步，请联网重试');})
                .finally(()=>{if(this.modal===modal&&modal.scope.isActive){modal.transitioning=false;this.setModalButtons(modal.page!,true);}});return;
        }
        if(this.host.snapshot().mode==='arena') {
            if(modal.id==='failure'){
                modal.transitioning=true;this.setModalButtons(modal.page!,false);
                const reason=this.host.snapshot().terminal?.reason==='time-expired'?'time-expired':'declined-revive';
                if(!this.host.finishArena(reason)){modal.transitioning=false;this.setModalButtons(modal.page!,true);this.host.showToast('结算失败，请重试');}
                return;
            }
            modal.transitioning=true;this.setModalButtons(modal.page!,false);
            void this.returnArenaLobby().then(()=>action==='restart'?this.requestArenaEntry():undefined).catch(error=>console.error('[Arena] navigation failed',error))
                .finally(()=>{if(this.modal===modal&&modal.scope.isActive){modal.transitioning=false;this.setModalButtons(modal.page!,true);}});
            return;
        }
        const page = modal.page!;
        modal.transitioning = true;
        try {
            this.setModalButtons(page, false);
            if (action === 'home') {
                if (modal.id === 'failure') this.host.leaveFailedRound();
                this.showHome();
            }
            else if (this.host.restart()) this.closeModal();
        } catch (error) {
            console.error('[FunctionalPages] round action failed: ' + action, error);
            this.host.showToast('操作失败，请重试');
        } finally {
            if (this.modal === modal) {
                this.setModalButtons(page, true);
                modal.transitioning = false;
            }
        }
    }

    private save(key: string, value: number | boolean | {level:number;seconds:number}): void {
        if (!this.storageReady) return;
        this.store.set(key, value);
        void this.store.flush().catch(error => {
            if (!this.scope.isActive) return;
            console.warn('[FunctionalPages] local save failed', error);
            this.host.showToast('本地保存失败');
        });
    }

    private closeModal(): void {
        const current = this.modal;
        this.modal = current?.parent;
        this.layer.active = !!(this.homePause || this.modal);
        current?.scope.dispose();
        const parent = this.modal?.page;
        if (parent) {
            this.setModalButtons(parent, true);
            parent.node.active = true;
            this.resize();
        }
    }

    private destroy(node: Node): void {
        if (!isValid(node, true)) return;
        node.active = false;
        node.removeFromParent();
        node.destroy();
    }

    dispose(): void {
        if (!this.scope.isActive) return;
        // Keep the modal marked open until its pause release, so a resume callback cannot reopen it.
        this.closeWardrobe();
        const release = this.homePause;
        this.homePause = undefined;
        try { this.scope.dispose(); }
        catch (error) {
            // 编辑器会把嵌套 causes 折叠成 [Array]；展开为字符串以定位真正失败的清理项。
            const report = (cause: unknown, depth: number): void => {
                console.error('[GAME-UI-01] FunctionalPages cleanup level ' + depth,
                    cause instanceof Error ? cause.stack ?? cause.message : String(cause));
                const children = (cause as { causes?: unknown[] } | null)?.causes;
                if (Array.isArray(children)) for (const child of children) report(child, depth + 1);
            };
            report(error, 0);
            throw error;
        } finally { GameAudio.Instance.reset(); release?.(); }
    }
}

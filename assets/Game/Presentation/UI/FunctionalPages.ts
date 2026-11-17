import { BlockInputEvents, Label, Layers, Node, Prefab, Sprite, SpriteFrame, UITransform, instantiate, isValid, sys, view } from 'cc';
import { FunctionalPage } from '../../../FunctionalUI/FunctionalPage';
import type { FunctionalUIAction } from '../../../FunctionalUI/FunctionalPage';
import { bindChallengeMascot } from '../../../ChallengeMascotMotion/ChallengeMascotMotion';
import type { ChallengeMascotPlayback } from '../../../ChallengeMascotMotion/ChallengeMascotMotion';
import { AudioSystem } from '../../../Framework/Core/AudioSystem';
import { ResManager } from '../../../Framework/Core/ResManager';
import type { ViewportService } from '../../../Framework/Core/ViewportService';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import type { PauseController } from '../../../Framework/Kernel/PauseController';
import { StorageStore } from '../../../Framework/Kernel/StorageStore';
import type { StorageAdapter } from '../../../Framework/Kernel/StorageStore';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import { createLabelNode, createUiNode, hexColor } from './HudView';

const bundle = 'game-home';
const startLabel = 'Content/Btn_start/Label';
const prefabs = { home: 'HomePage', pause: 'PausePage', settings: 'SettingsPage', ranking: 'RankingPage', rules: 'RulesPage', failure: 'FailurePage' } as const;
type Modal = Exclude<keyof typeof prefabs, 'home'>;
type Preference = 'sound' | 'vibration';

interface OpenModal {
    id: Modal;
    scope: LifecycleScope;
    page?: FunctionalPage;
    parent?: OpenModal;
    transitioning?: boolean;
    failureSessionId?: string;
    mascot?: ChallengeMascotPlayback;
}

interface FailurePresentation {
    snapshot: GameSnapshot;
    showFallback: () => void;
}

interface PageHost {
    canvas: Node;
    viewport: ViewportService;
    pauses: PauseController;
    storage: StorageAdapter;
    snapshot: () => GameSnapshot;
    start: () => Promise<void>;
    restart: () => boolean;
    leaveFailedRound: () => void;
    setTableVisible: (visible: boolean) => void;
    showToast: (message: string) => void;
}

function haptic(): (() => void) | undefined {
    if (sys.platform === sys.Platform.WECHAT_GAME) {
        const api = (globalThis as { wx?: { vibrateShort?: (options: { type: 'light'; fail: () => void }) => void } }).wx;
        if (api?.vibrateShort) return () => api.vibrateShort!({ type: 'light', fail: () => {} });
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
    private readonly preferences = { sound: true, vibration: true };
    private readonly layer: Node;
    private readonly safe: Node;
    private readonly backdrop: Node;
    private home?: FunctionalPage;
    private entering = false;
    private homePause?: () => void;
    private modal?: OpenModal;
    private storageReady = false;
    private completed = 0;

    constructor(private readonly host: PageHost) {
        this.store = new StorageStore(host.storage, 'majing.functional.v1');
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
        };
        const [home, backdrop] = await Promise.all([
            this.mount('home', this.scope),
            ResManager.Instance.acquire('Textures/sky_home/spriteFrame', SpriteFrame, { bundle, scope: this.scope, timeoutMs: 15000 }),
            load(),
        ]);
        this.scope.assertActive();
        this.home = home;
        const sprite = this.backdrop.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = backdrop.value;
        this.scope.add(() => { if (isValid(sprite, true)) sprite.spriteFrame = null; });
        for (const name of ['EnergyPlate', 'EnergyIcon', 'EnergyCount', 'Btn_energy_add']) {
            home.node.getChildByPath('Content/' + name)!.active = false;
        }
        for (const action of ['daily', 'arena', 'skin', 'invite', 'more']) {
            home.setButtonEnabled('Content/Btn_' + action, false);
        }
        home.setText('Content/Btn_daily/Subtitle', '暂未开放');
        home.setText('Content/Btn_arena/Subtitle', '暂未开放');
        AudioSystem.Instance.setSound(this.preferences.sound);
        this.showHome();
    }

    private showHome(): void {
        if (!this.home || !this.scope.isActive) return;
        this.homePause ??= this.host.pauses.hold('home');
        this.closeModal();
        this.host.setTableVisible(false);
        const snapshot = this.host.snapshot();
        this.home.setText('Content/Level', '第' + (snapshot.levelNumber ?? snapshot.levelId) + '关');
        this.home.setText(startLabel, '开始游戏');
        this.backdrop.active = this.home.node.active = this.layer.active = true;
    }

    openPause(): void {
        if (!this.scope.isActive || this.homePause || this.host.snapshot().terminal) return;
        void this.open('pause');
    }

    openRules(): void { void this.open('rules'); }

    showFailure(snapshot: GameSnapshot, showFallback: () => void): boolean {
        if (!this.scope.isActive || this.homePause || snapshot.terminal?.outcome !== 'Lost') return false;
        void this.open('failure', { snapshot, showFallback });
        return true;
    }

    update(dt: number): void {
        const modal = this.modal;
        if (modal?.failureSessionId && this.host.snapshot().sessionId !== modal.failureSessionId) {
            this.closeModal();
            return;
        }
        // The failure modal's own pause freezes the table. Only backgrounding freezes its illustration.
        if (modal?.mascot && !this.host.pauses.snapshot.reasons.includes('background')) modal.mascot.tick(dt);
    }

    onSelection(): void {
        if (!this.preferences.vibration) return;
        try { this.pulse?.(); } catch { /* Optional platform feedback must never interrupt a selection. */ }
    }

    recordWin(level: number): void {
        if (level <= this.completed) return;
        this.completed = level;
        this.save('completed', level);
    }

    private resize(): void {
        const state = this.host.viewport.snapshot;
        const width = state.physicalWidth / view.getScaleX(), height = state.physicalHeight / view.getScaleY();
        this.layer.getComponent(UITransform)!.setContentSize(width, height);
        this.host.viewport.applyContent(this.safe);
        const scale = Math.max(width / 900, height / 1600);
        this.backdrop.setScale(scale, scale, 1);
        const children = this.safe.children;
        const blocker = children[children.length - 1]?.getChildByName('ModalBlocker');
        if (blocker) {
            const safeScale = this.safe.scale.x;
            blocker.getComponent(UITransform)!.setContentSize(width / safeScale, height / safeScale);
            blocker.setPosition(-this.safe.position.x / safeScale, -this.safe.position.y / safeScale, 0);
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

    private async open(id: Modal, failure?: FailurePresentation): Promise<void> {
        if (!this.scope.isActive) return;
        const previous = this.modal;
        const parent = failure ? undefined : previous;
        if (parent && !(id === 'settings' && parent.id === 'pause' && parent.page && !parent.transitioning)) return;
        const scope = (parent?.scope ?? this.scope).child();
        const modal: OpenModal = { id, scope, parent, failureSessionId: failure?.snapshot.sessionId };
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
            } else if (id === 'ranking') {
                page.node.getChildByPath('Content/RankingScroll')!.active = false;
                page.node.getChildByPath('Content/Header')!.active = false;
                page.node.getChildByPath('Content/OwnAvatar')!.active = false;
                page.setText('Content/OwnTitle', '本机进度');
                page.setText('Content/OwnRank', '已通关');
                page.setText('Content/OwnScore', Math.max(this.completed, (this.host.snapshot().levelNumber ?? 1) - 1) + '关');
                const empty = createLabelNode(page.node.getChildByName('Content')!, 'RankingStatus', '世界榜暂未开放', 31, hexColor('#1D416A'), 560, 72);
                empty.node.setPosition(0, 0, 0);
            } else if (id === 'rules') {
                page.setText('Content/Chi/Description', '同花色连续三张');
                page.setText('Content/Notes', '◆ 只有吃要求底槽相邻，支持嵌张\n◆ 单块占1格，联块占2格且不能拆\n◆ 凑满四副后听牌，同牌一对可胡');
            } else if (failure) {
                page.setText('Content/Encouragement', failure.snapshot.terminal?.reason === 'time-expired'
                    ? '时间到，休息一下再试' : '底槽已满，休息一下再试');
                page.node.getChildByPath('Content/Btn_close')!.active = false;
                page.setButtonEnabled('Content/Btn_revive_video', false);
                page.setText('Content/AdHint', '视频复活暂未开放');
                page.setButtonEnabled('Content/Btn_daily', false);
                page.setText('Content/DailyHint', '每日挑战暂未开放');
            }
            modal.page = page;
            if (parent?.page) parent.page.node.active = false;
            page.node.active = true;
            this.resize();
            if (failure) {
                const hero = page.node.getChildByPath('Content/Hero')?.getComponent(Sprite);
                if (hero) {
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
            if (!this.scope.isActive) return;
            this.host.setTableVisible(true);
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
        if (page === 'home') {
            if (!this.homePause || this.modal || this.entering) return;
            if (action === 'start') {
                void this.enterRound();
            } else if (action === 'settings' || action === 'ranking') {
                void this.open(action);
            }
            return;
        }
        const modal = this.modal;
        if (!modal?.page || modal.id !== page || modal.transitioning) return;
        if (page === 'failure') {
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
            if (action === 'sound') AudioSystem.Instance.setSound(value);
            this.save(action, value);
        }
        if (page === 'ranking' && (action === 'tab_friends' || action === 'tab_world')) {
            this.safe.getChildByPath('RankingPage/Content/RankingStatus')!.getComponent(Label)!.string =
                action === 'tab_friends' ? '好友榜暂未开放' : '世界榜暂未开放';
        }
    };

    private setModalButtons(page: FunctionalPage, enabled: boolean): void {
        const actions = page.pageId === 'failure' ? ['restart', 'home'] : ['close', 'resume', 'restart', 'settings', 'home'];
        for (const action of actions) {
            page.setButtonEnabled('Content/Btn_' + action, enabled);
        }
    }

    private leaveRound(modal: OpenModal, action: 'restart' | 'home'): void {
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

    private save(key: string, value: number | boolean): void {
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
        const release = this.homePause;
        this.homePause = undefined;
        try { this.scope.dispose(); } finally { release?.(); }
    }
}

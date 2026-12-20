import { BlockInputEvents, Button, Color, Label, Layers, Node, Prefab, Sprite, SpriteFrame, UITransform, instantiate, isValid, view } from 'cc';
import { ResManager } from '../Framework/Core/ResManager';
import type { ViewportService } from '../Framework/Core/ViewportService';
import { LifecycleScope } from '../Framework/Kernel/LifecycleScope';
import { loadTitleArtwork } from '../Game/Presentation/UI/TitleArtwork';
import { ArenaPage } from './ArenaPage';
import type { ArenaAction, ArenaLobbyData, ArenaMatchResult } from './ArenaPage';
import type {BoardTool} from '../Game/Domain/BoardTools';
import type {CloudArenaBoard} from '../Framework/Core/ArenaCloudQueue';

type Page = 'lobby' | 'ranking' | 'victory' | 'create';
const names: Record<Page,string> = {
    lobby:'ArenaLobbyPage',ranking:'ArenaRankingPage',victory:'ArenaVictoryPage',create:'ArenaCreatePage',
};
export interface ArenaOverlayHost {
    data(): ArenaLobbyData & { recoverySeconds: number | null };
    start(): Promise<void>;
    challenge?(targetAttemptId:string):Promise<void>;
    retry?():Promise<void>;
    energy(): Promise<void>;
    help?():void;
    result?():ArenaMatchResult|null;
    rewardIcon?(tool:BoardTool):SpriteFrame|null;
    weekly?():CloudArenaBoard|null;
    refreshWeekly?():void;
    publish?():Promise<'published'|'unavailable'>;
}

/** 页面消费业务数据和发出意图；费用、广告和会话仍由游戏组合层处理。 */
export class ArenaOverlay {
    private readonly scope = new LifecycleScope();
    private readonly root = new Node('ArenaOverlay');
    private readonly background: Node;
    private readonly backgroundSprite: Sprite;
    private pageScope?: LifecycleScope;
    private page: Page = 'lobby';
    private generation = 0;
    private closed = false;
    private busy = false;
    private view?: ArenaPage;
    private readonly message: Label;
    private toastAge = 0;
    private syncAge = 0;
    private lastAnimationsPaused: boolean | null = null;
    private lastData = '';
    private lastMatch?: ArenaMatchResult | null;
    private lastWeekly?: CloudArenaBoard | null;
    private rankingPage=0;

    constructor(parent: Node, fullScreen: Node, private readonly viewport: ViewportService,
        private readonly exit: () => void, private readonly notice: (message: string) => void,
        private readonly host?: ArenaOverlayHost) {
        this.root.layer = Layers.Enum.UI_2D;
        this.root.addComponent(UITransform).setContentSize(720,1280);
        this.root.addComponent(BlockInputEvents);
        parent.addChild(this.root);
        this.scope.add(() => { if (isValid(this.root, true)) { this.root.active=false;this.root.removeFromParent();this.root.destroy(); } });
        // 背景独立于安全内容区，始终铺满相机视口；按钮仍随安全区等比缩放。
        this.background = new Node('ArenaFullScreenBackground');
        this.background.layer = Layers.Enum.UI_2D;
        this.background.addComponent(UITransform).setContentSize(941, 1672);
        this.backgroundSprite = this.background.addComponent(Sprite);
        this.backgroundSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.background.addComponent(BlockInputEvents);
        fullScreen.addChild(this.background);
        this.background.setSiblingIndex(parent.getSiblingIndex());
        this.background.active = false;
        this.scope.add(() => {
            if (isValid(this.background, true)) {
                this.backgroundSprite.spriteFrame = null;
                this.background.removeFromParent();
                this.background.destroy();
            }
        });
        this.scope.add(this.viewport.subscribe(() => this.resize()));
        this.resize();
        const status = new Node('ArenaNotice'); status.layer = this.root.layer; this.root.addChild(status);
        status.addComponent(UITransform).setContentSize(660, 96); status.setPosition(0, -530, 0);
        this.message = status.addComponent(Label); this.message.fontSize=25;this.message.color=new Color(18,48,98);
        this.message.horizontalAlign=Label.HorizontalAlign.CENTER;this.message.enableWrapText=true;this.message.lineHeight=30;
        this.message.overflow=Label.Overflow.SHRINK;status.active=false;
    }

    async show(page: Page = 'lobby'): Promise<void> {
        if (this.closed) return;
        const token = ++this.generation;
        const next = this.scope.child();
        try {
            const [handle,titleArtwork]=await Promise.all([ResManager.Instance.acquire('Prefabs/Pages/'+names[page], Prefab,
                { bundle:'game-arena', scope:next, timeoutMs:30000 }),page==='lobby'?loadTitleArtwork(next):Promise.resolve(null)]);
            if (this.closed || token !== this.generation || !next.isActive) { next.dispose(); return; }
            const node = instantiate(handle.value);
            node.active = false;
            next.add(() => {
                if (isValid(node, true)) node.off('arena-action',this.action,this);
                if (isValid(node,true)) { node.active=false;node.removeFromParent();node.destroy(); }
            });
            node.setScale(720/941,720/941,1);
            const sky = node.getChildByPath('Content/SkyBackground');
            const frame = sky?.getComponent(Sprite)?.spriteFrame;
            if (!sky || !frame) throw new Error('Arena page background missing: ' + names[page]);
            sky.active = false;
            this.backgroundSprite.spriteFrame = frame;
            this.background.active = true;
            this.root.addChild(node);
            node.active = true;
            node.on('arena-action',this.action,this);
            const previous = this.pageScope;
            this.pageScope = next;
            this.page = page;
            this.view = node.getComponent(ArenaPage) ?? undefined;
            if(titleArtwork)this.view?.bindTitleArtwork(titleArtwork);
            this.resize();
            if(page==='ranking'){this.rankingPage=0;this.addRankingPager(node,next);}
            this.lastData = ''; this.lastMatch = undefined; this.lastWeekly = undefined; this.lastAnimationsPaused = null;
            this.update();
            if(page==='victory')this.view?.playResultEntrance();
            if(page==='victory'&&this.host&&!this.host.result?.()?.challenge)this.showNotice('本局已结算；无人挑战，首摆胜利');
            previous?.dispose();
        } catch (error) {
            next.dispose();
            if (!this.closed && token === this.generation) {
                console.error('[ArenaUI] page load failed', error);
                this.notice('擂台页面加载失败');
                this.close();
                this.exit();
            }
        }
    }

    private resize(): void {
        const state = this.viewport.snapshot;
        const width = state.physicalWidth / view.getScaleX();
        const height = state.physicalHeight / view.getScaleY();
        const cover = Math.max(width / 941, height / 1672);
        this.background.setScale(cover, cover, 1);
        // 发起页暗层保留在原层级以遮住标题和按钮，同时向安全区外延展。
        const dim = this.view?.node.getChildByPath('Content/dim');
        if (!dim) return;
        const safe = this.root.parent;
        if (!safe) return;
        const contentScale = safe.scale.x * 720 / 941;
        const dimScale = Math.max(width / (941 * contentScale), height / (1672 * contentScale));
        dim.setScale(dimScale, dimScale, 1);
        dim.setPosition(-safe.position.x / contentScale, -safe.position.y / contentScale, 0);
    }

    private addRankingPager(node:Node,scope:LifecycleScope):void {
        const content=node.getChildByName('Content');if(!content)return;
        for(let slot=1;slot<=7;slot++){
            const row=content.getChildByName('row_'+slot);if(!row)continue;
            const touch=new Node('ChallengeRow_'+slot);touch.layer=node.layer;content.addChild(touch);touch.setPosition(row.position);
            const size=row.getComponent(UITransform)?.contentSize;touch.addComponent(UITransform).setContentSize(size?.width??795,size?.height??105);
            touch.addComponent(Button);
            const select=():void=>{
                if(this.busy||this.page!=='ranking')return;
                const target=this.host?.weekly?.()?.entries[this.rankingPage*7+slot-1];
                if(!target?.target){this.showNotice('这位玩家尚未发布擂台');return;}
                if(target.self){this.showNotice('不能挑战自己的擂台');return;}
                if(!this.host?.challenge){this.showNotice('挑战暂不可用');return;}
                this.busy=true;this.showNotice(`正在挑战 ${target.name} · 目标 ${target.target.score}分`);
                void this.host.challenge(target.target.attemptId).catch(error=>{console.warn('[ArenaUI] challenge failed',error);if(!this.closed)this.showNotice('挑战开局失败，请重试');})
                    .finally(()=>{if(!this.closed){this.busy=false;this.update();}});
            };
            touch.on(Button.EventType.CLICK,select);scope.add(()=>{if(isValid(touch,true))touch.off(Button.EventType.CLICK,select);});
        }
        for(const name of ['pagination','pagination_thumb']){const art=content.getChildByName(name);if(art)art.active=false;}
        for(const [name,x,text] of [['RankPrevious',-140,'‹'],['RankNext',140,'›']] as const){
            const button=new Node(name);button.layer=node.layer;content.addChild(button);button.setPosition(x,-517);
            button.addComponent(UITransform).setContentSize(100,64);button.addComponent(Button);
            const label=button.addComponent(Label);label.string=text;label.fontSize=48;label.color=new Color(19,47,98);label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;
            const click=():void=>{const pages=Math.max(1,Math.ceil((this.host?.weekly?.()?.entries.length??0)/7));this.rankingPage=Math.max(0,Math.min(pages-1,this.rankingPage+(name==='RankNext'?1:-1)));this.lastData='';this.update();};
            button.on(Button.EventType.CLICK,click);scope.add(()=>{if(isValid(button,true))button.off(Button.EventType.CLICK,click);});
        }
        const counter=new Node('RankPageNumber');counter.layer=node.layer;content.addChild(counter);counter.setPosition(0,-517);counter.addComponent(UITransform).setContentSize(160,50);
        const label=counter.addComponent(Label);label.fontSize=26;label.color=new Color(19,47,98);label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;
    }

    private readonly action = (event: ArenaAction): void => {
        if (this.closed || this.busy || event.page !== this.page) return;
        if((event.action==='help'||event.action==='rules')&&this.host?.help){this.host.help();return;}
        if (this.host && ['start','retry','energy'].includes(event.action)) {
            this.busy=true;this.update();
            if(event.action!=='retry')this.showNotice(event.action==='energy'?'正在准备体力视频…':'正在准备180张擂台牌局…');
            void (event.action==='energy'?this.host.energy():event.action==='retry'&&this.host.retry?this.host.retry():this.host.start()).catch(error=>{
                console.warn('[ArenaUI] operation failed',error);
                if(!this.closed)this.showNotice('保存或加载失败，请重试');
            }).finally(()=>{if(!this.closed){this.busy=false;this.update();}});
            return;
        }
        if (event.action === 'ranking' && this.page === 'lobby') { this.host?.refreshWeekly?.();void this.show('ranking'); return; }
        if (event.action === 'create' && this.page === 'victory'&&!this.host?.result?.()?.challenge) { void this.show('create'); return; }
        if (event.action === 'create-confirm' && this.page === 'create') {
            if(!this.host?.publish){this.showNotice('请在微信小游戏中联网发布擂台');return;}
            this.busy=true;
            this.view?.setButtonState('create-confirm','loading');
            this.showNotice('正在验证本局积分并发布擂台…');
            void this.host.publish().then(result=>{
                if(this.closed||this.page!=='create')return;
                if(result==='published'){void this.show('lobby').then(()=>this.showNotice('擂台已发布，等待玩家挑战'));}
                else this.showNotice('擂台暂未发布，请联网后重试');
            }).catch(error=>{console.warn('[ArenaUI] publish failed',error);if(!this.closed)this.showNotice(error instanceof Error?error.message:'擂台发布失败，请重试');})
              .finally(()=>{if(!this.closed){this.busy=false;this.view?.setButtonState('create-confirm','normal');}});
            return;
        }
        if (event.action === 'close' || event.action === 'cancel') {
            if (this.page === 'ranking') void this.show('lobby');
            else if (this.page === 'create') void this.show('victory');
            return;
        }
        if (event.action === 'home') {
            if(this.page==='victory'){void this.show('lobby');return;}
            this.close(); this.exit(); return;
        }
        const messages: Record<string,string> = {
            start:'擂台对局后续接入',retry:'擂台对局后续接入',
            help:'帮助说明后续接入',
            rules:'擂台规则后续接入',energy:'体力功能后续接入',
        };
        this.showNotice(event.action==='help'?'180张麻将，限时10分钟。每局消耗1体力，退出不返还；初始6格，可看视频扩至8格。积分规则继续讨论。':messages[event.action] ?? '该功能后续接入');
    };
    showNotice(text: string): void {
        if(this.closed)return;
        this.message.string=text;this.message.node.active=true;this.message.node.setSiblingIndex(this.root.children.length-1);this.toastAge=4;
    }
    update(dt=0,animationsPaused=false): void {
        if(this.closed)return;
        if(animationsPaused!==this.lastAnimationsPaused){
            this.lastAnimationsPaused=animationsPaused;
            this.view?.setAnimationPaused(animationsPaused);
        }
        if(this.toastAge>0&&!this.busy){this.toastAge-=dt;if(this.toastAge<=0)this.message.node.active=false;}
        if(!this.host||!this.view)return;
        // 被动帧更新按 4Hz 节流，避免每帧构造对象拼字符串；显式调用 update()（dt===0）或切页时仍同步即时刷新。
        if(dt>0&&this.lastData!==''){
            this.syncAge+=dt;
            if(this.syncAge<0.25)return;
            this.syncAge=0;
        }else{
            this.syncAge=0;
        }
        const data=this.host.data(),match=this.host.result?.()??null,weekly=this.host.weekly?.()??null;
        const scalar=`${this.page}|${this.busy?1:0}|${this.rankingPage}|${data.score}|${data.energy}/${data.energyMax}|${data.cost}|${data.starCost}|${data.recoverySeconds}|${data.title.level}:${data.title.progress}`;
        if(scalar===this.lastData&&match===this.lastMatch&&weekly===this.lastWeekly)return;
        this.lastData=scalar;this.lastMatch=match;this.lastWeekly=weekly;
        if(this.page==='lobby'){
            this.view.setLobby(data);this.view.setPodium(weekly?.entries.slice(0,3)??[]);
            this.view.setButtonState('start',this.busy?'loading':'normal');
            this.view.setButtonState('energy',this.busy?'loading':'normal');
        }else if(this.page==='ranking'){
            const entries=weekly?.entries??[],pages=Math.max(1,Math.ceil(entries.length/7));this.rankingPage=Math.min(this.rankingPage,pages-1);
            this.view.setLeaderboard(Array.from(entries.slice(this.rankingPage*7,this.rankingPage*7+7)),weekly?.self??null);
            const content=this.view.node.getChildByName('Content');
            if(content)for(let slot=1;slot<=7;slot++)content.getChildByName('ChallengeRow_'+slot)?.setSiblingIndex(content.children.length-1);
            const counter=content?.getChildByName('RankPageNumber')?.getComponent(Label);if(counter)counter.string=`${this.rankingPage+1} / ${pages}`;
            const prev=content?.getChildByName('RankPrevious')?.getComponent(Button),next=content?.getChildByName('RankNext')?.getComponent(Button);if(prev)prev.interactable=this.rankingPage>0;if(next)next.interactable=this.rankingPage<pages-1;
            this.showNotice(weekly?'本周积分 · '+weekly.period.id+'起（北京时间）':'周榜仅显示云端已验证积分，请联网加载');
        }
        else if(this.page==='victory'){this.view.setResult(match?.totalPoints??0,match?.basePoints??0,match?.comboPoints??0,1,match);this.view.setButtonState('retry',this.busy?'loading':'normal');}
        else if(this.page==='create')this.view.setCreate(match?.totalPoints??0,1,this.host.rewardIcon?{
            magnet:this.host.rewardIcon('magnet'),remove:this.host.rewardIcon('remove'),shuffle:this.host.rewardIcon('shuffle'),flip:this.host.rewardIcon('flip'),
        }:undefined,match?.rewardTool??'magnet');
    }

    close(): void {
        if (this.closed) return;
        this.closed = true;
        this.generation++;
        try { this.scope.dispose(); }
        finally {
            this.pageScope = undefined;
            this.view = undefined;
            ResManager.Instance.releaseBundle('game-arena');
        }
    }
    dispose(): void { this.close(); }
}

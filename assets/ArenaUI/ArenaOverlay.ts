import { BlockInputEvents, Button, Color, Label, Layers, Node, Prefab, SpriteFrame, UITransform, instantiate, isValid } from 'cc';
import { ResManager } from '../Framework/Core/ResManager';
import { LifecycleScope } from '../Framework/Kernel/LifecycleScope';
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
    retry?():Promise<void>;
    energy(): Promise<void>;
    help?():void;
    result?():ArenaMatchResult|null;
    rewardIcon?(tool:BoardTool):SpriteFrame|null;
    weekly?():CloudArenaBoard|null;
    refreshWeekly?():void;
}

/** 页面消费业务数据和发出意图；费用、广告和会话仍由游戏组合层处理。 */
export class ArenaOverlay {
    private readonly scope = new LifecycleScope();
    private readonly root = new Node('ArenaOverlay');
    private pageScope?: LifecycleScope;
    private page: Page = 'lobby';
    private generation = 0;
    private closed = false;
    private busy = false;
    private view?: ArenaPage;
    private readonly message: Label;
    private toastAge = 0;
    private lastData = '';
    private rankingPage=0;

    constructor(parent: Node, private readonly exit: () => void, private readonly notice: (message: string) => void,
        private readonly host?: ArenaOverlayHost) {
        this.root.layer = Layers.Enum.UI_2D;
        this.root.addComponent(UITransform).setContentSize(720,1280);
        this.root.addComponent(BlockInputEvents);
        parent.addChild(this.root);
        this.scope.add(() => { if (isValid(this.root, true)) { this.root.active=false;this.root.removeFromParent();this.root.destroy(); } });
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
            const handle = await ResManager.Instance.acquire('Prefabs/Pages/'+names[page], Prefab,
                { bundle:'game-arena', scope:next, timeoutMs:15000 });
            if (this.closed || token !== this.generation || !next.isActive) { next.dispose(); return; }
            const node = instantiate(handle.value);
            node.setScale(720/941,720/941,1);
            this.root.addChild(node);
            node.on('arena-action',this.action,this);
            next.add(() => {
                node.off('arena-action',this.action,this);
                if (isValid(node,true)) { node.active=false;node.removeFromParent();node.destroy(); }
            });
            const previous = this.pageScope;
            this.pageScope = next;
            this.page = page;
            this.view = node.getComponent(ArenaPage) ?? undefined;
            if(page==='ranking'){this.rankingPage=0;this.addRankingPager(node,next);}
            this.lastData = '';
            this.update();
            if(page==='victory')this.view?.playResultEntrance();
            if(page==='victory'&&this.host)this.showNotice('本局已结算；无人挑战，首摆胜利');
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

    private addRankingPager(node:Node,scope:LifecycleScope):void {
        const content=node.getChildByName('Content');if(!content)return;
        for(const name of ['pagination','pagination_thumb']){const art=content.getChildByName(name);if(art)art.active=false;}
        for(const [name,x,text] of [['RankPrevious',-140,'‹'],['RankNext',140,'›']] as const){
            const button=new Node(name);button.layer=node.layer;content.addChild(button);button.setPosition(x,-517);
            button.addComponent(UITransform).setContentSize(100,64);button.addComponent(Button);
            const label=button.addComponent(Label);label.string=text;label.fontSize=48;label.color=new Color(19,47,98);label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;
            const click=():void=>{const pages=Math.max(1,Math.ceil((this.host?.weekly?.()?.entries.length??0)/7));this.rankingPage=Math.max(0,Math.min(pages-1,this.rankingPage+(name==='RankNext'?1:-1)));this.lastData='';this.update();};
            button.on(Button.EventType.CLICK,click);scope.add(()=>button.off(Button.EventType.CLICK,click));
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
        if (event.action === 'create' && this.page === 'victory') { void this.show('create'); return; }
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
            'create-confirm':'发起页已准备；联网分享与奖励待接入，尚未发布擂台',help:'帮助说明后续接入',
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
        this.view?.setAnimationPaused(animationsPaused);
        if(this.toastAge>0&&!this.busy){this.toastAge-=dt;if(this.toastAge<=0)this.message.node.active=false;}
        if(!this.host||!this.view)return;
        const data=this.host.data(),match=this.host.result?.(),weekly=this.host.weekly?.(),signature=JSON.stringify({data,match,weekly,page:this.page,busy:this.busy});
        if(signature===this.lastData)return;this.lastData=signature;
        if(this.page==='lobby'){
            this.view.setLobby(data);this.view.setPodium(weekly?.entries.slice(0,3)??[]);
            this.view.setButtonState('start',this.busy?'loading':'normal');
            this.view.setButtonState('energy',this.busy?'loading':'normal');
        }else if(this.page==='ranking'){
            const entries=weekly?.entries??[],pages=Math.max(1,Math.ceil(entries.length/7));this.rankingPage=Math.min(this.rankingPage,pages-1);
            this.view.setLeaderboard(Array.from(entries.slice(this.rankingPage*7,this.rankingPage*7+7)),weekly?.self??null);
            const content=this.view.node.getChildByName('Content');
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
        this.scope.dispose();
        this.pageScope = undefined;
        this.view = undefined;
        ResManager.Instance.releaseBundle('game-arena');
    }
    dispose(): void { this.close(); }
}

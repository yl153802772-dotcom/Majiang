/** 全国挑战榜复用擂台美术底板；仅绘制服务器返回的地区周榜，不借用擂台积分。 */
import {BlockInputEvents,Color,EventTouch,Graphics,instantiate,isValid,Label,Mask,Node,Prefab,Sprite,SpriteFrame,UITransform} from 'cc';
import {LifecycleScope} from '../../../Framework/Kernel/LifecycleScope';
import {ResManager} from '../../../Framework/Core/ResManager';
import {bindWorldAvatar} from '../../../Framework/Core/Platform/WorldLeaderboard';
import {ArenaPage} from '../../../ArenaUI/ArenaPage';
import type {DailyBoard,DailyRegionScore} from '../DailyChallengeService';
import {createLabelNode,createUiNode,drawPanel,hexColor} from './HudView';
const ink=()=>hexColor('#173767');
export class DailyChallengeRanking {
    readonly scope:LifecycleScope;readonly node:Node;
    private content?:Node;private rows?:Node;private rowScope?:LifecycleScope;private detail?:Node;
    private backgrounds:SpriteFrame[]=[];private medals:SpriteFrame[]=[];private fallback?:SpriteFrame;
    private background?:Node;private backgroundFrame?:SpriteFrame;private reloadAt=0;
    private page=0;private board?:DailyBoard;private receivedAt=0;private busy=false;
    private status?:Label;private countdown?:Label;private lastCountdownText='';private pager?:Label;private summary?:Label;private contribution?:Label;
    constructor(parent:Node,owner:LifecycleScope,private readonly loadBoard:()=>Promise<DailyBoard>,private readonly onClose:()=>void){
        this.scope=owner.child();this.node=createUiNode(parent,'DailyChallengeRanking',720,1280);
        const block=createUiNode(this.node,'ModalBlocker',1600,2800);block.addComponent(BlockInputEvents);
        this.scope.add(()=>this.clearView());
    }
    private text(parent:Node,name:string,value:string,x:number,y:number,w:number,h:number,size:number):Label{
        const l=createLabelNode(parent,name,value,size,ink(),w,h);l.fontFamily='serif';l.node.setPosition(x,y,0);return l;
    }
    private sprite(parent:Node,name:string,frame:SpriteFrame,x:number,y:number,w:number,h:number):Node{
        const n=createUiNode(parent,name,w,h);n.setPosition(x,y,0);const s=n.addComponent(Sprite);s.spriteFrame=frame;s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;return n;
    }
    private tap(parent:Node,name:string,x:number,y:number,w:number,h:number,action:()=>void):Node{
        const n=createUiNode(parent,name,w,h);n.setPosition(x,y,0);n.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;if(this.scope.isActive)action();});return n;
    }
    async load():Promise<void>{
        const h=await ResManager.Instance.acquire('Prefabs/Pages/ArenaRankingPage',Prefab,{bundle:'game-arena',scope:this.scope,timeoutMs:30000});this.scope.assertActive();
        // 晚注册：先解绑渲染节点，再释放Prefab及其依赖，防止关闭/翻页出现失效纹理。
        this.scope.add(()=>this.clearView());
        const page=instantiate(h.value);page.active=false;const arena=page.getComponent(ArenaPage);if(arena)arena.enabled=false;
        page.setScale(720/941,720/941,1);this.node.addChild(page);const content=this.content=page.getChildByName('Content')!;
        for(let i=1;i<=7;i++){const f=content.getChildByName('row_'+i)!.getComponent(Sprite)!.spriteFrame!;if(i<=4)this.backgrounds.push(f);if(i<=3)this.medals.push(content.getChildByName('medal_'+i)!.getComponent(Sprite)!.spriteFrame!);}
        this.fallback=content.getChildByPath('self_avatar/AvatarImage')?.getComponent(Sprite)?.spriteFrame??undefined;
        // 只保留云朵人物、标题底板、榜单底板和本人蓝色底板；旧样例行/字/点击器全部隐藏。
        for(const child of content.children){const name=child.name;if(/^(row_|name_|points_|avatar_|avatar_frame_|medal_|rank_|header_|self_|pagination|Hit_|title$)/.test(name))child.active=false;}
        // 保留实际资源名对应的蓝色本人行与云饰，不依赖样例玩家文本。
        for(const name of['self_row','self_rank_plate','header_plate']){const n=content.getChildByName(name);if(n)n.active=name!=='self_rank_plate';}

        const sky=content.getChildByName('SkyBackground')!;this.backgroundFrame=sky.getComponent(Sprite)!.spriteFrame!;sky.active=false;
        this.background=this.sprite(this.node,'FullRankingBackground',this.backgroundFrame,0,0,720,1280);this.background.setSiblingIndex(0);this.fit(720,1800,0,0);
        this.text(content,'DailyBoardTitle','全国挑战榜',2.5,516,490,82,66).isBold=true;
        const clockPill=createUiNode(content,'CountdownPill',670,42);clockPill.setPosition(-45,410,0);drawPanel(clockPill.addComponent(Graphics),670,42,'#FAF5EC','#E5D8BC',18);
        this.countdown=this.text(content,'WeekCountdown','正在读取本周榜单…',-45,410,670,45,27);
        this.text(content,'RefreshCaption','刷新',350,410,105,48,26);this.tap(content,'RefreshWeekly',350,410,120,70,()=>void this.refresh());
        for(const [name,title,x,w]of[['RankHeader','排名',-330,100],['RegionHeader','地区',-211,145],['LeaderHeader','贡献榜首',60,305],['PointsHeader','本周积分',310,160]] as const)this.text(content,name,title,x,351,w,45,32).isBold=true;
        this.rows=createUiNode(content,'DailyRegionRows',800,795);this.status=this.text(content,'DailyRankingStatus','正在加载…',0,-70,690,150,34);
        this.pager=this.text(content,'PageCount','1 / 1',0,-508,180,55,29);
        this.text(content,'PrevGlyph','‹',-140,-508,70,55,49);this.text(content,'NextGlyph','›',140,-508,70,55,49);
        this.tap(content,'PrevPage',-140,-508,120,85,()=>this.changePage(-1));this.tap(content,'NextPage',140,-508,120,85,()=>this.changePage(1));
        this.tap(content,'CloseRanking',356.5,495.5,120,120,()=>this.onClose());
        const self=content.getChildByName('self_row')??content.getChildByName('self_background');if(self)self.active=true;
        this.summary=this.text(content,'MyRegionSummary','我的地区 · 尚未选区',0,-583,755,47,35);
        this.contribution=this.text(content,'MyContribution','我的本周贡献 0',0,-637,760,40,29);
        this.text(content,'WeeklyRule','通关贡献1分 · 每周一00:00更新（北京时间）',0,-686,820,30,21);
        const retry=this.tap(content,'RetryBoard',0,-165,270,65,()=>void this.refresh());drawPanel(retry.addComponent(Graphics),270,65,'#EAF6FF','#88C6EF',22);this.text(retry,'RetryCaption','刷新榜单',0,0,240,55,28);
        page.active=true;
        const timer=setInterval(()=>this.tick(),1000);this.scope.add(()=>clearInterval(timer));
        await this.refresh();
    }
    async refresh():Promise<void>{
        if(this.busy||!this.scope.isActive)return;this.busy=true;this.reloadAt=Date.now()+30000;
        if(this.status){this.status.node.active=!this.board;this.status.string='正在读取全国挑战榜…';}
        try{const board=await this.loadBoard();if(!this.scope.isActive)return;this.board=board;this.receivedAt=Date.now();this.render();}
        catch(error){if(!this.scope.isActive)return;if(this.status){this.status.node.active=!this.board;this.status.string='榜单暂时无法读取\n请点击刷新重试';this.content!.getChildByName('RetryBoard')!.active=!this.board;}if(this.countdown)this.countdown.string='每周一00:00更新 · 北京时间';}
        finally{this.busy=false;}
    }
    private changePage(delta:number):void{if(!this.board)return;const next=Math.max(0,Math.min(Math.ceil(this.board.entries.length/5)-1,this.page+delta));if(next!==this.page){this.page=next;this.render();}}
    private render():void{
        if(!this.board||!this.rows||!this.content)return;this.rowScope?.dispose();this.rowScope=this.scope.child();const owner=this.rowScope;
        const root=createUiNode(this.rows,'PageRows',800,800);owner.add(()=>{if(isValid(root,true)){root.removeFromParent();root.destroy();}});
        this.status!.node.active=false;this.content.getChildByName('RetryBoard')!.active=false;
        for(const [i,item]of this.board.entries.slice(this.page*5,this.page*5+5).entries()){
            const row=this.sprite(root,'Region_'+item.region,this.backgrounds[item.rank!==null&&item.rank<=3?item.rank-1:3],0,244-i*160,796,142);
            if(item.rank!==null&&item.rank<=3)this.sprite(row,'RankMedal',this.medals[item.rank-1],-330,0,100,103);
            else this.text(row,'Rank',item.rank===null?'—':String(item.rank),-330,0,95,65,37);
            this.text(row,'RegionName',item.name,-211,12,155,65,39);
            if(this.board.mine?.region===item.region)this.text(row,'MyRegionTag','我的地区',-211,-34,150,32,21);
            const top=item.leader;const name=top?.name??'虚位以待',short=Array.from(name).length>8?Array.from(name).slice(0,8).join('')+'…':name;
            this.text(row,'LeaderName',short,77,18,242,50,29);
            this.text(row,'LeaderContribution',top?`${top.tied?'并列最高 · ':''}${top.points}分`:'等你来贡献',77,-29,242,38,23);
            if(top)this.avatar(row,top.avatarUrl,owner);
            this.text(row,'RegionPoints',String(item.points),310,0,155,75,43);
            this.tap(row,'RegionDetails',0,0,796,142,()=>this.openDetails(item));
        }
        const mine=this.board.mine;this.summary!.string=mine?`我的地区 · ${mine.name}   ${mine.rank===null?'暂未上榜':'第'+mine.rank+'名'}`:'我的地区 · 尚未选区';
        this.contribution!.string=mine?`地区本周 ${mine.points}分     我的贡献 ${mine.contribution}分`:'选择地区后，通关即可贡献积分';
        this.pager!.string=`${this.page+1} / ${Math.max(1,Math.ceil(this.board.entries.length/5))}`;this.tick();
    }
    private avatar(row:Node,url:string,owner:LifecycleScope):void{
        const outline=createUiNode(row,'LeaderAvatarBorder',72,72);outline.setPosition(-92,0,0);const g=outline.addComponent(Graphics);g.fillColor=hexColor('#FFF6D8');g.circle(0,0,36);g.fill();
        const mask=createUiNode(outline,'AvatarMask',64,64);mask.addComponent(Mask).type=Mask.Type.GRAPHICS_ELLIPSE;
        const n=createUiNode(mask,'AvatarImage',64,64),sprite=n.addComponent(Sprite);sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.spriteFrame=this.fallback??null;if(url)bindWorldAvatar(sprite,url,owner);
    }
    private openDetails(item:DailyRegionScore):void{
        this.closeDetails();const root=createUiNode(this.node,'RegionLeaderDetails',720,1280);root.addComponent(BlockInputEvents);this.detail=root;
        const shade=root.addComponent(Graphics);shade.fillColor=new Color(10,28,57,130);shade.rect(-800,-1400,1600,2800);shade.fill();
        const panel=createUiNode(root,'DetailsPanel',625,480);drawPanel(panel.addComponent(Graphics),625,480,'#FFF9EF','#DABF80',36);
        this.text(panel,'Region',item.name+' · 本周贡献',0,165,565,65,38);this.text(panel,'Total',String(item.points)+'分',0,91,560,70,49);
        const leader=item.leader;this.text(panel,'Leader',leader?`${leader.tied?'并列':''}贡献榜首：${leader.name}`:'贡献榜首：虚位以待',0,10,560,65,28);
        this.text(panel,'Score',leader?'个人贡献 '+leader.points+'分':'成功通关，为地区贡献第一分',0,-52,560,48,26);
        const close=this.tap(panel,'CloseDetails',0,-155,300,70,()=>this.closeDetails());drawPanel(close.addComponent(Graphics),300,70,'#E9F6FF','#7EBDF0',25);this.text(close,'Caption','返回榜单',0,0,270,65,29);
    }
    private closeDetails():void{if(this.detail){this.detail.removeFromParent();this.detail.destroy();this.detail=undefined;}}
    private tick():void{
        if(!this.board||!this.scope.isActive)return;const seconds=Math.max(0,Math.ceil((this.board.weekEnd-this.board.serverNow-(Date.now()-this.receivedAt))/1000));
        const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60);
        const nextText=seconds>0?`本周结束还剩 ${days}天${hours}小时${minutes}分`:'新一周已开始，正在更新…';
        if(nextText!==this.lastCountdownText){this.lastCountdownText=nextText;this.countdown!.string=nextText;}
        if(seconds===0&&!this.busy&&Date.now()>=this.reloadAt)void this.refresh();
    }
    fit(width:number,height:number,x:number,y:number):void{
        if(!this.background||!this.backgroundFrame)return;const size=this.backgroundFrame.originalSize,scale=Math.max(width/size.width,height/size.height);
        this.background.getComponent(UITransform)!.setContentSize(size.width*scale,size.height*scale);this.background.setPosition(x,y,0);
        const block=this.node.getChildByName('ModalBlocker')!;block.getComponent(UITransform)!.setContentSize(width,height);block.setPosition(x,y,0);
    }
    private clearView():void{
        this.rowScope?.dispose();if(!isValid(this.node,true))return;
        for(const sprite of this.node.getComponentsInChildren(Sprite))if(isValid(sprite,true))sprite.spriteFrame=null;
        this.node.removeFromParent();this.node.destroy();
    }
    dispose():void{this.scope.dispose();}
}

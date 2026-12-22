/** 每日挑战大厅：按美术V2原画布分层，不计算积分、扣次或开局。 */
import { BlockInputEvents, BufferAsset, Color, EffectAsset, EventTouch, Graphics, isValid, JsonAsset, Mask, Material, Node, Rect, Size, Sprite, SpriteAtlas, SpriteFrame, UITransform, Vec3, Vec4 } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { ResManager } from '../../../Framework/Core/ResManager';
import { BundleManager } from '../../../Framework/Core/BundleManager';
import { ChinaMapView, mapTouchWorldPoint } from './ChinaMapView';
import type { MapData, RegionData } from './ChinaMapView';
import { createTitleArtwork, loadTitleArtwork } from './TitleArtwork';
import type { TitleArtworkAssets } from './TitleArtwork';
import { createLabelNode, createUiNode, drawPanel, hexColor } from './HudView';
import { DAILY_POLICY, DAILY_TIERS, dailyTierForWins } from '../../Config/DailyConfig';
import type { DailyState } from '../DailyChallengeService';

type Region = RegionData & { labelAnchor:number[];calloutScreen:number[]|null };
const VARIABLE_REPAIR_RECT = [487, 1200, 312, 165];
const CHEST_REWARD_LABELS = ['体力 +1', '翻面券 ×1', '日历印章'] as const;
export interface DailyLobbyOptions {
    readonly regionId:string|null;
    readonly titleLevel?:number;
    readonly progress?:DailyState;
    readonly onConfirmRegion:(id:string)=>Promise<void>;
    readonly onBack:()=>void;
    readonly onRanking?:()=>void;
    readonly onChallenge:(id:string)=>void;
    readonly onClaimChest?:(chestIndex:0|1|2)=>Promise<void>;
    readonly fulfilledChests?:(day:number)=>number;
    readonly toast:(message:string)=>void;
}
export const DAILY_REGION_RULES = [
    '每日挑战按三阶梯递增：第1阶热身72张（4分钟，进度+1）、第2阶进阶132张（7分钟，进度+1）、第3阶决胜190张（10分钟，进度+2），当日打满三阶共+4。',
    '每通关一阶可领取对应当日宝箱：1阶领体力+1（上限6），2阶领次日0点过期翻面券×1，3阶领每日日历印章（支持看视频双倍领取）。',
    '选定地区后，在该地区累计推进进度满23即可换区；跨天保留进度，失败和退出不推进。',
    '周榜按通关阶梯贡献1或2分，同局只计一次；地区同分并列，每周一北京时间00:00开启新周，个人进度和称号保留。',
    '每日有3次免费挑战机会，用完后可观看视频进入；成功入局即计次，主动退出不退，加载失败不扣。',
    '每日称号按各地区累计进度升级；换区保留等级、已获地区称号和通关地区。',
];
export class DailyChallengeLobby {
    readonly scope:LifecycleScope;
    readonly node:Node;
    private design:Node;
    private mapNode?:Node;
    private map?:ChinaMapView;
    private regions:Region[]=[];
    private frames=new Map<string,SpriteFrame>();
    private selected='chongqing';
    private locked:string|null;
    private progress?:DailyState;
    private progressText?:ReturnType<typeof createLabelNode>;
    private progressStats?:ReturnType<typeof createLabelNode>;
    private progressHint?:ReturnType<typeof createLabelNode>;
    private tierTitle?:ReturnType<typeof createLabelNode>;
    private tierSub?:ReturnType<typeof createLabelNode>;
    private chestCards:Array<{bg:Graphics;title:ReturnType<typeof createLabelNode>;status:ReturnType<typeof createLabelNode>}>=[];
    private entryBusy=false;
    private get canChangeRegion():boolean{return !!this.locked&&(this.progress?.regionProgress?.[this.locked]?.wins??0)>=DAILY_POLICY.regionTarget;}
    setProgress(state:DailyState):void{this.progress=state;this.locked=state.region;this.drawProgress();}
    private drawProgress():void{
        if(!this.progressText){
            const panel=createUiNode(this.design,'DailyRegionProgressPanel',840,100);panel.setPosition(0,-780,0);
            drawPanel(panel.addComponent(Graphics),840,100,'#F4FBFF','#9CD7FA',22);
            this.progressText=createLabelNode(panel,'DailyRegionProgress','',25,hexColor('#173C6A'),800,34);this.progressText.node.setPosition(0,23,0);
            this.progressStats=createLabelNode(panel,'LifetimeProgress','',20,hexColor('#37618B'),800,28);this.progressStats.node.setPosition(0,-9,0);
            this.progressHint=createLabelNode(panel,'ChangeRegionHint','',18,hexColor('#527B9D'),800,25);this.progressHint.node.setPosition(0,-35,0);
        }
        if(!this.tierTitle){
            const tierPanel=createUiNode(this.design,'DailyTierProgressPanel',860,78);tierPanel.setPosition(0,-322,0);
            drawPanel(tierPanel.addComponent(Graphics),860,78,'#F4FBFF','#9CD7FA',20);
            this.tierTitle=createLabelNode(tierPanel,'DailyTierTitle','',22,hexColor('#173C6A'),210,30);this.tierTitle.node.setPosition(-315,15,0);this.tierTitle.isBold=true;
            this.tierSub=createLabelNode(tierPanel,'DailyTierSub','',18,hexColor('#3B6691'),210,26);this.tierSub.node.setPosition(-315,-14,0);
            this.chestCards=[];
            for(let i=0;i<3;i++){
                const idx=i as 0|1|2;
                const card=createUiNode(tierPanel,'DailyChest_'+i,196,58);
                card.setPosition(-96+i*208,0,0);
                const bg=card.addComponent(Graphics);
                const title=createLabelNode(card,'ChestTitle','',19,hexColor('#173C6A'),184,26);title.node.setPosition(0,12,0);title.isBold=true;
                const status=createLabelNode(card,'ChestStatus','',17,hexColor('#527B9D'),184,22);status.node.setPosition(0,-13,0);
                card.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;this.onTapChest(idx);});
                this.chestCards.push({bg,title,status});
            }
        }
        const state=this.progress,wins=state?.region?state.regionProgress?.[state.region]?.wins??0:0;
        const count=state?.completedRegions?.length??0;
        const todayWins=state?.todayWins??0,claimedMask=state?.claimedChests??0;
        const fulfilledMask=state&&this.options.fulfilledChests?this.options.fulfilledChests(state.day):claimedMask;
        const nextTier=dailyTierForWins(todayWins);
        this.tierTitle!.string=`今日阶梯 ${Math.min(todayWins,3)}/3`;
        this.tierSub!.string=todayWins>=3?'已达3阶 · 可继续挑战':`下局：${nextTier.label} ${nextTier.tiles}张`;
        for(let i=0;i<3;i++){
            const tier=DAILY_TIERS[i],card=this.chestCards[i];
            const unlocked=todayWins>=i+1,cloudClaimed=(claimedMask&(1<<i))!==0,localDone=(fulfilledMask&(1<<i))!==0;
            const done=cloudClaimed&&localDone,pendingRetry=cloudClaimed&&!localDone;
            const fill=done?'#E2F8EC':(unlocked||pendingRetry)?'#FFF2C6':'#E8F1F8';
            const stroke=done?'#6AC795':(unlocked||pendingRetry)?'#E5AE3C':'#B8CFE3';
            drawPanel(card.bg,196,58,fill,stroke,14);
            card.title.string=`${tier.tiles}张 · ${CHEST_REWARD_LABELS[i]}`;
            card.status.string=done?'已领取':pendingRetry?'点击补发':unlocked?'点击领取':'未解锁';
            card.status.color=hexColor(done?'#1F7A4D':(unlocked||pendingRetry)?'#B86B00':'#5F7E9A');
        }
        this.progressText.string=state?.region?`本地区累计进度  ${Math.min(wins,23)} / 23`:'请选择一个地区开始挑战';
        this.progressStats!.string=`累计进度 ${state?.wins??0}    ·    已通关 ${count} 个地区`;
        this.progressHint!.string=this.canChangeRegion?'本地区已通关，可点选其他地区':'跨天累计，推进进度满23后可换区';
        this.progressHint!.node.active=!this.entryBusy;
    }
    private onTapChest(chestIndex:0|1|2):void{
        if(this.dialog||this.entryBusy)return;
        const state=this.progress,todayWins=state?.todayWins??0,claimedMask=state?.claimedChests??0;
        const fulfilledMask=state&&this.options.fulfilledChests?this.options.fulfilledChests(state.day):claimedMask;
        const bit=1<<chestIndex,cloudClaimed=(claimedMask&bit)!==0,localDone=(fulfilledMask&bit)!==0;
        if(cloudClaimed&&localDone){this.showNotice('今日该宝箱已领取');return;}
        if(!cloudClaimed&&todayWins<chestIndex+1){this.showNotice(`通关今日第${chestIndex+1}阶（${DAILY_TIERS[chestIndex].tiles}张）后可领取`);return;}
        void this.options.onClaimChest?.(chestIndex);
    }
    private zoom=1;
    private pan={x:0,y:0};
    private decorations?:Node;
    private variables?:Node;
    private titleArt?:TitleArtworkAssets;
    private dialog?:Node;
    private pending=false;
    private initializing=true;
    private feather?:EffectAsset;
    private materials=new Map<string,Material>();
    private input?:Node;
    private notice?:Node;
    private noticeTimer?:ReturnType<typeof setTimeout>;
    private fullBackground?:Sprite;
    private entryStatus?:ReturnType<typeof createLabelNode>;
    setEntryState(_remaining:number,_wins:number,busy=false):void{
        this.entryBusy=busy;if(this.progressHint)this.progressHint.node.active=!busy;
        if(!this.entryStatus){this.entryStatus=createLabelNode(this.design,'DailyEntryStatus','',18,hexColor('#173C6A'),800,25);this.entryStatus.node.setPosition(0,-815,0);}
        this.entryStatus.string='正在准备挑战，请稍候…';this.entryStatus.node.active=busy;
    }
    notify(message:string):void{this.showNotice(message);}
    constructor(parent:Node,owner:LifecycleScope,private readonly options:DailyLobbyOptions){
        this.scope=owner.child();this.locked=options.regionId;this.progress=options.progress;
        this.node=createUiNode(parent,'DailyChallengeLobby',720,1280);
        const blocker=createUiNode(this.node,'ModalBlocker',1500,2600);blocker.addComponent(BlockInputEvents);
        this.design=createUiNode(this.node,'ChinaChallengePage',941,1672);this.design.setScale(720/941,720/941,1);
        this.scope.add(()=>{if(this.noticeTimer)clearTimeout(this.noticeTimer);if(isValid(this.node,true)){this.node.removeFromParent();this.node.destroy();}this.frames.clear();});
    }
    async load():Promise<void>{
        const loading=createLabelNode(this.design,'Loading','正在展开全国挑战地图…',32,hexColor('#173C6A'),850,180);
        // 大图只随地图页驻留。小图继续走空闲缓存，返回地图时可以复用。
        const largeImages=['challenge_sky_v2','page_base_locked','map_material','ui_protected_overlay','ui_variable_erase'];
        const paths=[...largeImages,'ui/inset_frame','ui/inset_geography','ui/selected_pin','ui/callout_blank','ui/callout_chongqing',...['beijing','tianjin','shanghai','hongkong','macau'].map(id=>'ui/callout_'+id)];
        // 整包下载与解压独立计时，避免本地牌面资源在队列中提前超时。
        const [,titleArt]=await Promise.all([
            BundleManager.waitForBundle('game-daily',{scope:this.scope,timeoutMs:60000}),
            loadTitleArtwork(this.scope),
        ]);
        this.scope.assertActive();
        const [json,hit,atlas,feather]=await Promise.all([
            ResManager.Instance.acquire('regions',JsonAsset,{bundle:'game-daily',scope:this.scope,timeoutMs:30000}),
            ResManager.Instance.acquire('region_ids',BufferAsset,{bundle:'game-daily',scope:this.scope,timeoutMs:30000}),
            ResManager.Instance.acquire('china_regions',SpriteAtlas,{bundle:'game-daily',scope:this.scope,timeoutMs:30000,evictWhenUnused:true}),
            ResManager.Instance.acquire('daily_feather',EffectAsset,{bundle:'game-daily',scope:this.scope,timeoutMs:30000}),
        ]);
        this.scope.assertActive();
        this.feather=feather.value;this.titleArt=titleArt;
        const data=json.value.json as MapData;this.regions=data.regions as Region[];
        if(data.reference.width!==1940||data.reference.height!==1452||this.regions.length!==34||new Set(this.regions.map(r=>r.id)).size!==34)throw Error('Invalid Daily Map V2 manifest');
        if(this.locked&&!this.regions.some(r=>r.id===this.locked))throw Error('Unknown saved daily region');
        const requests=paths.concat(this.regions.map(r=>'labels/'+r.id));
        let next=0;
        const worker=async ():Promise<void>=>{
            while(next<requests.length){
                this.scope.assertActive();
                const path=requests[next++];
                const result=await ResManager.Instance.acquire(path+'/spriteFrame',SpriteFrame,{
                    bundle:'game-daily',scope:this.scope,timeoutMs:30000,evictWhenUnused:largeImages.includes(path),
                });
                this.scope.assertActive();result.value.packable=false;this.frames.set(path,result.value);
            }
        };
        await Promise.all(Array.from({length:4},worker));
        this.scope.assertActive();
        const pill=this.frames.get('ui/callout_chongqing')!,crop=new SpriteFrame();
        crop.reset({texture:pill.texture,rect:new Rect(pill.rect.x,pill.rect.y,116,50),originalSize:new Size(116,50)});
        crop.packable=false;this.frames.set('ui/callout_chongqing_top',crop);
        this.scope.add(()=>{if(isValid(crop,true))crop.destroy();});
        // 晚注册：关闭时先清除渲染引用，再释放scope持有的共享纹理。
        this.scope.add(()=>{if(isValid(this.node,true)){for(const sprite of this.node.getComponentsInChildren(Sprite)){sprite.customMaterial=null;sprite.spriteFrame=null;}for(const mat of Array.from(this.materials.values()))mat.destroy();this.materials.clear();this.node.removeFromParent();this.node.destroy();}});
        loading.node.destroy();
        this.picture(this.design,'PageBackdrop','page_base_locked',[0,0,941,1672]);
        const viewport=this.rect(this.design,'MapViewport',[0,250,941,805]);viewport.addComponent(Mask).type=Mask.Type.GRAPHICS_RECT;
        const content=createUiNode(viewport,'MapContent',1940,1452);content.setPosition(49.6,17.72,0);content.setScale(.53,.53,1);this.mapNode=content;
        this.map=content.addComponent(ChinaMapView);this.map.initialize(data,new Uint8Array(hit.value.buffer()),atlas.value,this.frames.get('map_material')!);
        this.map.selectionAllowed=id=>{if(this.locked&&id!==this.locked&&!this.canChangeRegion){this.showNotice('当前地区成功通关23次后才能换区');return false;}return !this.pending;};
        content.on('region-selected',(event:{regionId:string})=>{this.selected=event.regionId;this.drawSelection();if((!this.locked||this.selected!==this.locked)&&!this.initializing)this.confirmRegion();});
        this.decorations=createUiNode(content,'ProvinceNameSprites',1940,1452);
        this.picture(this.design,'InsetFrame','ui/inset_frame',[806,886,121,164]);
        const inset=this.frames.get('ui/inset_geography')!;this.picture(this.design,'InsetGeography','ui/inset_geography',[822,897,inset.originalSize.width,inset.originalSize.height]);
        this.picture(this.design,'ProtectedUI','ui_protected_overlay',[0,0,941,1672]);
        this.variables=createUiNode(this.design,'RegionVariables',941,1672);
        const rankPill=this.rect(this.design,'NationalRankingCaption',[270,198,400,42]);
        drawPanel(rankPill.addComponent(Graphics),400,42,'#FFFDF5','#D9BB7A',18);
        const rankText=createLabelNode(rankPill,'Caption','全国挑战榜',31,hexColor('#173C6A'),370,40);rankText.fontFamily='serif';rankText.isBold=true;
        this.hotspot('NationalRankingButton',[232,182,480,72],()=>this.options.onRanking?.());
        // 在固定视口收触摸，越过绘图子节点；坐标始终反变换到缩放/拖动后的源图。
        const input=this.rect(this.design,'MapInput',[0,250,941,805]);this.input=input;
        let start={x:0,y:0},last={x:0,y:0},dragged=false;
        input.on(Node.EventType.TOUCH_START,(e:EventTouch)=>{const p=e.getUILocation(),world=mapTouchWorldPoint(input,e);start={x:p.x,y:p.y};last={x:world.x,y:world.y};dragged=false;});
        input.on(Node.EventType.TOUCH_MOVE,(e:EventTouch)=>{
            const p=e.getUILocation(),world=mapTouchWorldPoint(input,e);if(Math.hypot(p.x-start.x,p.y-start.y)>14)dragged=true;
            if(dragged&&this.zoom>1){const ui=this.design.getComponent(UITransform)!,a=ui.convertToNodeSpaceAR(new Vec3(last.x,last.y,0)),b=ui.convertToNodeSpaceAR(world);
                this.pan.x+=b.x-a.x;this.pan.y+=b.y-a.y;this.transformMap();}
            last={x:world.x,y:world.y};e.propagationStopped=true;
        });
        input.on(Node.EventType.TOUCH_CANCEL,()=>{dragged=true;});
        input.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;if(dragged||this.dialog)return;
            const p=mapTouchWorldPoint(input,e),local=this.mapNode!.getComponent(UITransform)!.convertToNodeSpaceAR(p);
            const callout=this.regions.find(r=>r.calloutScreen&&['beijing','tianjin','shanghai','hongkong','macau'].includes(r.id)&&(()=>{
                const f=this.frames.get('ui/callout_'+r.id)!,x=(r.calloutScreen![0]-6)/.53-970,y=726-(r.calloutScreen![1]-250)/.53;
                return local.x>=x&&local.x<=x+f.originalSize.width/.53&&local.y<=y&&local.y>=y-f.originalSize.height/.53;})());
            if(callout)this.map!.selectRegion(callout.id);else this.map!.pickPointer(p);
        });
        this.hotspot('BackButton',[33,66,90,90],()=>this.options.onBack());
        this.hotspot('HelpButton',[827,69,87,88],()=>this.showRules());
        this.hotspot('ZoomIn',[853,491,76,78],()=>{this.zoom=Math.min(3,this.zoom+.25);this.transformMap();});
        this.hotspot('ZoomOut',[853,565,76,78],()=>{this.zoom=Math.max(1,this.zoom-.25);if(this.zoom===1)this.pan={x:0,y:0};this.transformMap();});
        this.hotspot('RegionList',[325,1056,293,59],()=>this.showRegions());
        this.hotspot('ChallengeButton',[289,1405,495,154],()=>{if(this.locked&&this.selected===this.locked)this.options.onChallenge(this.locked);else this.confirmRegion();});
        this.selected=this.locked??'chongqing';
        // 初始化仅展示默认预览，不能把默认重庆当作已经确认的地区。
        const map=this.map;const allow=map.selectionAllowed;map.selectionAllowed=null;
        map.selectRegion(this.selected);map.selectionAllowed=allow;this.initializing=false;this.drawProgress();
    }
    private soften(sprite:Sprite,key:string):void{
        if(!this.feather||!sprite.spriteFrame)return;
        const frame=sprite.spriteFrame,mode=key==='page_base_locked'?0:key==='ui_protected_overlay'?1:key==='ui_variable_erase'?2:3;
        const id=mode+':'+frame.texture.width+':'+frame.texture.height;
        let material=this.materials.get(id);
        if(!material){material=new Material();material.initialize({effectAsset:this.feather,defines:{USE_TEXTURE:true}});
            material.setProperty('featherParams',new Vec4(frame.texture.width,frame.texture.height,mode,1.5));
            if(key==='ui_variable_erase')material.setProperty('featherOrigin',new Vec4(VARIABLE_REPAIR_RECT[0],VARIABLE_REPAIR_RECT[1],0,0));
            this.materials.set(id,material);}
        sprite.customMaterial=material;
    }
    fitBackground(node:Node,width:number,height:number):void{
        const frame=this.frames.get('challenge_sky_v2');if(!frame)return;
        const sprite=node.getComponent(Sprite)??node.addComponent(Sprite);
        if(this.fullBackground!==sprite){
            this.fullBackground=sprite;sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.trim=false;sprite.customMaterial=null;sprite.spriteFrame=frame;
            this.scope.add(()=>{if(isValid(sprite,true)){sprite.customMaterial=null;sprite.spriteFrame=null;}this.fullBackground=undefined;});
        }
        // 新AI天空只做等比cover裁切，不进行单轴拉伸或边缘像素延伸。
        const scale=Math.max(width/frame.originalSize.width,height/frame.originalSize.height);
        node.getComponent(UITransform)!.setContentSize(frame.originalSize.width*scale,frame.originalSize.height*scale);
    }
    private showNotice(message:string):void{
        this.options.toast(message);
        if(this.notice){this.notice.removeFromParent();this.notice.destroy();}
        const n=createUiNode(this.design,'DailyNotice',800,88);n.setPosition(0,-180,0);
        drawPanel(n.addComponent(Graphics),800,88,'#F6FBFF','#71BDF4',22);createLabelNode(n,'Text',message,27,hexColor('#173C6A'),760,78);this.notice=n;
        if(this.noticeTimer)clearTimeout(this.noticeTimer);
        this.noticeTimer=setTimeout(()=>{if(isValid(n,true)){n.removeFromParent();n.destroy();}if(this.notice===n)this.notice=undefined;this.noticeTimer=undefined;},2500);
    }
    private rect(parent:Node,name:string,r:number[]):Node{const [x,y,w,h]=r,n=createUiNode(parent,name,w,h);n.setPosition(x+w/2-941/2,1672/2-y-h/2,0);return n;}
    private picture(parent:Node,name:string,key:string,r:number[]):Node{
        const node=this.rect(parent,name,r),s=node.addComponent(Sprite);s.type=Sprite.Type.SIMPLE;s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;s.color=Color.WHITE;s.spriteFrame=this.frames.get(key)!;
        if(key==='page_base_locked'||key==='ui_protected_overlay'||key==='ui_variable_erase'||key.startsWith('labels/'))this.soften(s,key);return node;
    }
    private hotspot(name:string,rect:number[],action:()=>void,parent=this.design):Node{
        const node=this.rect(parent,name,rect);node.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;if(this.scope.isActive)action();});return node;
    }
    private clear(node:Node):void{for(const child of node.children.slice()){child.removeFromParent();child.destroy();}}
    private transformMap():void{
        const scale=.53*this.zoom,halfW=1940*scale/2,halfH=1452*scale/2;
        this.pan.x=Math.max(941/2-49.6-halfW,Math.min(-941/2-49.6+halfW,this.pan.x));
        this.pan.y=halfH<805/2?0:Math.max(805/2-17.72-halfH,Math.min(-805/2-17.72+halfH,this.pan.y));
        if(this.zoom===1)this.pan={x:0,y:0};
        this.mapNode?.setScale(scale,scale,1);this.mapNode?.setPosition(49.6+this.pan.x,17.72+this.pan.y,0);
    }
    private drawSelection():void{
        if(!this.decorations||!this.variables)return;
        this.clear(this.decorations);this.clear(this.variables);
        const group=this.decorations,active=this.regions.find(r=>r.id===this.selected)!;
        const place=(name:string,key:string,x:number,y:number,w:number,h:number):Node=>{
            const n=createUiNode(group,name,w/.53,h/.53),s=n.addComponent(Sprite);s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;s.spriteFrame=this.frames.get(key)!;if(key.startsWith('labels/'))this.soften(s,key);n.setPosition(x-970,726-y,0);return n;
        };
        const callouts=['beijing','tianjin','shanghai','hongkong','macau'];
        for(const r of this.regions){
            if(callouts.includes(r.id)||r.id===this.selected)continue;
            const f=this.frames.get('labels/'+r.id)!,max=Math.min(86,Math.max(34,r.rect![2]*.53*.58)),fit=Math.min(1,max/f.originalSize.width);
            place('Name_'+r.id,'labels/'+r.id,r.labelAnchor[0],r.labelAnchor[1],f.originalSize.width*fit,f.originalSize.height*fit);
        }
        for(const r of this.regions.filter(r=>callouts.includes(r.id))){
            const f=this.frames.get('ui/callout_'+r.id)!,[x,y]=r.calloutScreen!;
            this.line(group,r.anchor[0]-970,726-r.anchor[1],(x+35-6)/.53-970,726-(y+15-250)/.53);
            const node=place('Callout_'+r.id,'ui/callout_'+r.id,(x+f.originalSize.width/2-6)/.53,(y+f.originalSize.height/2-250)/.53,f.originalSize.width,f.originalSize.height);
            node.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;this.map?.selectRegion(r.id);});
        }
        const pillX=this.selected==='chongqing'?385:Math.max(10,Math.min(790,6+active.anchor[0]*.53-55));
        const pillY=this.selected==='chongqing'?680:Math.max(260,Math.min(970,250+active.anchor[1]*.53-130));
        if(this.selected==='chongqing'){
            // 原稿callout为116×67；完整保留原图，不用普通字体重排。
            place('SelectedCallout','ui/callout_chongqing_top',(pillX+58-6)/.53,(pillY+25-250)/.53,116,50);
            this.line(group,(pillX+105-6)/.53-970,726-(pillY+25-250)/.53,active.anchor[0]-970,726-active.anchor[1]+38/.53);
        }else{
            place('SelectedCallout','ui/callout_blank',(pillX+58-6)/.53,(pillY+33.5-250)/.53,116,67);
            const f=this.frames.get('labels/'+this.selected)!,fit=Math.min(92/f.originalSize.width,35/f.originalSize.height);
            place('SelectedName','labels/'+this.selected,(pillX+58-6)/.53,(pillY+24-250)/.53,f.originalSize.width*fit,f.originalSize.height*fit);
        }
        place('SelectedPin','ui/selected_pin',active.anchor[0],active.anchor[1]-29.5/.53,40,59);
        if(this.selected!=='chongqing'){
            this.picture(this.variables,'VariableRepair','ui_variable_erase',VARIABLE_REPAIR_RECT);
            const f=this.frames.get('labels/'+this.selected)!;
            for(const [i,r] of [[645,1207,155,44]].entries()){
                const [x,y,w,h]=r,fit=Math.min((w-6)/f.originalSize.width,(h-5)/f.originalSize.height);
                this.picture(this.variables,'RegionName'+i,'labels/'+this.selected,[x+(w-f.originalSize.width*fit)/2,y+(h-f.originalSize.height*fit)/2,f.originalSize.width*fit,f.originalSize.height*fit]);
            }
        }
        // 覆盖原稿中的固定示例字，地区和等级均由同一份正式称号图集组合；不拉伸画布。
        if(this.titleArt){
            const erase=this.rect(this.variables,'BakedTitleTextCover',[480,1288,418,72]),g=erase.addComponent(Graphics);
            g.fillColor=hexColor('#FFF9F0');g.roundRect(-209,-36,418,72,8);g.fill();
            const host=this.rect(this.variables,'DailyCurrentTitle',[348,1266,557,112]);
            const title=createTitleArtwork(host,this.titleArt,{kind:'daily',regionId:this.selected,titleLevel:this.progress?.titleLevel??this.options.titleLevel??1});
            title.setScale(557/660,557/660,1);
        }
    }
    private line(parent:Node,x:number,y:number,tx:number,ty:number):void{
        const n=createUiNode(parent,'CalloutLeader'),g=n.addComponent(Graphics);g.strokeColor=hexColor('#FFFDF5');g.lineWidth=4/.53;g.moveTo(x,y);g.lineTo(tx,ty);g.stroke();g.strokeColor=hexColor('#5B7891');g.lineWidth=1/.53;g.stroke();
    }
    private modal(title:string):Node{
        this.closeDialog();const root=createUiNode(this.design,'DailyModal',941,1672);root.addComponent(BlockInputEvents);this.dialog=root;
        const shade=root.addComponent(Graphics);shade.fillColor=new Color(12,34,66,175);shade.rect(-471,-836,942,1672);shade.fill();
        const panel=createUiNode(root,'Panel',820,1340);drawPanel(panel.addComponent(Graphics),820,1340,'#FFF9F0','#72C5FA',32);
        const label=createLabelNode(panel,'Title',title,40,hexColor('#173C6A'),760,85);label.node.setPosition(0,590,0);return panel;
    }
    private button(parent:Node,title:string,x:number,y:number,action:()=>void):Node{
        const node=createUiNode(parent,'Button_'+title,330,82);node.setPosition(x,y,0);drawPanel(node.addComponent(Graphics),330,82,'#E9F6FF','#7CBFFF',24);
        createLabelNode(node,'Text',title,29,hexColor('#173C6A'),310,70);node.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;action();});return node;
    }
    showChest3Confirm(onDirect:()=>Promise<boolean>,onDouble:()=>Promise<boolean>):void{
        const panel=this.modal('今日 3 阶宝箱');
        const desc=createLabelNode(panel,'Chest3Desc','恭喜通关今日全部三阶挑战！\n\n可直接领取 1 枚每日日历印章，\n或完整观看视频双倍领取 2 枚印章。\n（未完整观看不会锁定按钮，可继续选择直接领取）',30,hexColor('#214A76'),710,480);
        desc.enableWrapText=true;desc.lineHeight=46;desc.node.setPosition(0,60,0);
        let busy=false;
        const run=(task:()=>Promise<boolean>)=>{if(busy||!this.scope.isActive)return;busy=true;void task().then(ok=>{if(ok&&this.scope.isActive)this.closeDialog();}).finally(()=>{busy=false;});};
        this.button(panel,'直接领取',-185,-560,()=>run(onDirect));
        this.button(panel,'▶ 视频双倍',185,-560,()=>run(onDouble));
    }
    showRules():void{
        const panel=this.modal('每日挑战 · 规则与阶梯');this.ruleText(panel);
        this.button(panel,'我知道了',0,-560,()=>this.closeDialog());
    }
    private ruleText(panel:Node):void{
        const text=createLabelNode(panel,'Rules',DAILY_REGION_RULES.map((s,i)=>(i+1)+'. '+s).join('\n\n'),28,hexColor('#214A76'),710,970);
        text.enableWrapText=true;text.lineHeight=39;text.horizontalAlign=0;text.node.setPosition(0,20,0);
    }
    private confirmRegion():void{
        if(this.pending||this.locked&&(this.selected===this.locked||!this.canChangeRegion))return;
        const id=this.selected,name=this.regions.find(r=>r.id===id)!.name,panel=this.modal('确定选择'+name+'？');this.ruleText(panel);
        this.button(panel,'再看看',-185,-560,()=>{if(!this.pending)this.closeDialog();});
        const confirm=this.button(panel,'确认选择',185,-560,()=>{
            if(this.pending)return;this.pending=true;confirm.active=false;
            void this.options.onConfirmRegion(id).then(()=>{if(!this.scope.isActive)return;this.locked=id;this.closeDialog();this.drawSelection();this.drawProgress();this.options.toast('已选择'+name+'，已获称号和通关地区已保留');})
                .catch(()=>{if(this.scope.isActive){confirm.active=true;this.options.toast('选区保存失败，请重试');}}).finally(()=>{this.pending=false;});
        });
    }
    showRegions():void{
        const panel=this.modal('地区列表');
        for(const [i,r]of this.regions.entries()){
            const node=createUiNode(panel,'Region_'+r.id,350,60);node.setPosition(i%2?185:-185,490-Math.floor(i/2)*62,0);
            drawPanel(node.addComponent(Graphics),350,58,r.id===this.selected?'#C7EAFF':'#F6FAFF','#A3CCEE',12);
            const f=this.frames.get('labels/'+r.id)!,fit=Math.min(130/f.originalSize.width,43/f.originalSize.height),art=createUiNode(node,'RegionArt',f.originalSize.width*fit,f.originalSize.height*fit),sprite=art.addComponent(Sprite);sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.trim=false;sprite.spriteFrame=f;this.soften(sprite,'labels/'+r.id);
            node.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;this.closeDialog();this.map?.selectRegion(r.id);});
        }
        this.button(panel,'关闭',0,-600,()=>this.closeDialog());
    }
    private closeDialog():void{if(this.dialog){this.dialog.removeFromParent();this.dialog.destroy();this.dialog=undefined;}}
    dispose():void{this.scope.dispose();}
}

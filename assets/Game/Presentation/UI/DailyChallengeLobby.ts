/** 每日挑战大厅：按美术V2原画布分层，不计算积分、扣次或开局。 */
import { BlockInputEvents, BufferAsset, Color, EffectAsset, EventTouch, Graphics, isValid, JsonAsset, Label, Mask, Material, Node, Rect, Size, Sprite, SpriteAtlas, SpriteFrame, UITransform, Vec3, Vec4 } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { ResManager } from '../../../Framework/Core/ResManager';
import { BundleManager } from '../../../Framework/Core/BundleManager';
import { ChinaMapView, mapTouchWorldPoint } from './ChinaMapView';
import type { MapData, RegionData } from './ChinaMapView';
import { createLabelNode as baseLabel, createUiNode, drawPanel, hexColor } from './HudView';
import { DAILY_POLICY, DAILY_TIERS, dailyTierForWins } from '../../Config/DailyConfig';
import type { DailyState } from '../DailyChallengeService';

type Region = RegionData & { labelAnchor:number[];calloutScreen:number[]|null };
const CHEST_REWARD_LABELS = ['体力+1', '翻面券×1', '日历印章×1'] as const;
// 正式 titles_ui.json 中的显示文案；门槛只读取 DAILY_POLICY，不在表现层另立升级规则。
const DAILY_TITLE_NAMES = ['踏云新秀', '逐云能手', '破关巧手', '云阶达人', '凌云高手',
    '云海名家', '御云大师', '天阙名宿', '云巅宗师', '九霄传奇'] as const;
function createLabelNode(...args: Parameters<typeof baseLabel>): Label {
    const label = baseLabel(...args); label.cacheMode = Label.CacheMode.NONE; return label;
}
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
    private chestCards:Array<{bg:Sprite;threshold:Label;title:Label;status:Label;check:Sprite}>=[];
    private uiAtlas?:SpriteAtlas;
    private uiLayer?:Node;
    private artLayer?:Node;
    private labelsLayer?:Node;
    private regionLabel?:Label;
    private titleLabel?:Label;
    private titleBadge?:Label;
    private levelStart?:Label;
    private levelEnd?:Label;
    private levelProgress?:Label;
    private levelFill?:Sprite;
    private levelCursor?:Sprite;
    private entryBusy=false;
    private get canChangeRegion():boolean{return !!this.locked&&(this.progress?.regionProgress?.[this.locked]?.wins??0)>=DAILY_POLICY.regionTarget;}
    setProgress(state:DailyState):void{this.progress=state;this.locked=state.region;this.drawProgress();}
    private drawProgress():void{
        if(!this.uiLayer||!this.progressText||!this.tierTitle||!this.tierSub)return;
        const state=this.progress,wins=state?.region?state.regionProgress?.[state.region]?.wins??0:0;
        const todayWins=state?.todayWins??0,claimedMask=state?.claimedChests??0;
        const fulfilledMask=state&&this.options.fulfilledChests?this.options.fulfilledChests(state.day):claimedMask;
        const nextTier=dailyTierForWins(todayWins);
        this.tierTitle.string=`今日阶梯 ${Math.min(todayWins,3)}/3`;
        this.tierSub.string=(claimedMask&fulfilledMask&7)===7?'已领取 · 可继续挑战'
            :todayWins>=3?'已达3阶 · 记得领奖':`下局：${nextTier.label} ${nextTier.tiles}张`;
        for(let i=0;i<3;i++){
            const tier=DAILY_TIERS[i],card=this.chestCards[i];
            const unlocked=todayWins>=i+1,cloudClaimed=(claimedMask&(1<<i))!==0,localDone=(fulfilledMask&(1<<i))!==0;
            const done=cloudClaimed&&localDone,pendingRetry=cloudClaimed&&!localDone;
            card.bg.spriteFrame=this.frame('daily_tier_card_'+(done?'claimed':unlocked||pendingRetry?'ready':'normal'));
            card.threshold.string=`${tier.tiles}张`;
            card.title.string=CHEST_REWARD_LABELS[i];
            card.status.string=done?'已领取':pendingRetry?'点击补发':unlocked?'点击领取':'未解锁';
            card.status.color=hexColor(done?'#1F7A4D':(unlocked||pendingRetry)?'#B86B00':'#5F7E9A');
            card.status.node.active=!done;card.check.node.active=done;
        }
        this.progressText.string=state?.region?`◆ 本地区进度 ${Math.min(wins,DAILY_POLICY.regionTarget)}/${DAILY_POLICY.regionTarget} · 跨天累计 ◆`:'点击地图或地区列表，选择挑战地区';
        this.progressText.node.active=!this.entryBusy;
        const raw=state?.titleLevel??this.options.titleLevel??1;
        const level=Number.isInteger(raw)?Math.max(1,Math.min(DAILY_TITLE_NAMES.length,raw)):1;
        const total=state?.wins??0,maximum=level===DAILY_TITLE_NAMES.length;
        const current=DAILY_POLICY.titleThresholds[level-1],next=maximum?current:DAILY_POLICY.titleThresholds[level];
        const target=maximum?1:next-current,numerator=maximum?1:Math.max(0,Math.min(target,total-current));
        const fraction=maximum?1:numerator/target;
        const region=this.regions.find(r=>r.id===this.selected)?.name??'待选地区';
        this.regionLabel!.string=`已选择：${region}`;
        this.titleLabel!.string=`${region} · ${DAILY_TITLE_NAMES[level-1]}`;
        this.titleBadge!.string=`Lv.${level}`;this.levelStart!.string=`Lv.${level}`;
        this.levelEnd!.string=maximum?'已满级':`Lv.${level+1}\n${DAILY_TITLE_NAMES[level]}`;
        this.levelProgress!.string=maximum?'等级进度 · 已满级':`等级进度 ${numerator}/${target}`;
        this.progressStats!.string=maximum?`累计进度${total} · 已达最高称号`:`累计进度${total}，晋升还需${Math.max(0,next-total)}点`;
        this.levelFill!.fillRange=fraction;
        this.levelCursor!.node.setPosition(307+292*fraction-360,640-1059,0);
    }
    private frame(name:string):SpriteFrame{
        const frame=this.uiAtlas?.getSpriteFrame(name)??this.uiAtlas?.getSpriteFrame(name+'.png');
        if(!frame)throw Error('Missing daily UI frame: '+name);
        frame.packable=false;return frame;
    }
    private uiRect(parent:Node,name:string,r:number[]):Node{
        const[x,y,w,h]=r,n=createUiNode(parent,name,w,h);n.setPosition(x+w/2-360,640-y-h/2,0);return n;
    }
    private uiSprite(name:string,key:string,r:number[],sliced=false):Sprite{
        const n=this.uiRect(this.artLayer!,name,r),s=n.addComponent(Sprite);
        s.type=sliced?Sprite.Type.SLICED:Sprite.Type.SIMPLE;s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;s.spriteFrame=this.frame(key);return s;
    }
    private uiLabel(name:string,text:string,r:number[],size:number,color='#173C6A'):Label{
        const[x,y,w,h]=r,label=createLabelNode(this.labelsLayer!,name,text,size,hexColor(color),w,h);
        label.node.setPosition(x+w/2-360,640-y-h/2,0);label.isBold=true;label.fontFamily='serif';return label;
    }
    private uiHotspot(name:string,r:number[],action:()=>void):Node{
        const n=this.uiRect(this.labelsLayer!,name,r);n.addComponent(BlockInputEvents);
        n.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;if(this.scope.isActive&&!this.dialog&&!this.entryBusy)action();});return n;
    }
    private buildUi():void{
        this.uiLayer=createUiNode(this.node,'DailyUiV2',720,1280);
        this.artLayer=createUiNode(this.uiLayer,'Art',720,1280);
        this.labelsLayer=createUiNode(this.uiLayer,'LabelsAndInput',720,1280);
        this.uiSprite('HeaderPlaque','daily_title_plaque',[150,46,420,92]);
        this.uiSprite('BackBackground','daily_btn_back',[25,50,69,69]);
        this.uiSprite('HelpBackground','daily_btn_help',[633,52,67,67]);
        this.uiSprite('RegionListBackground','daily_btn_region_list',[198,147,326,42],true);
        this.uiSprite('RegionListIcon','daily_icon_list',[276,155,28,28]);
        this.uiSprite('RegionListText','daily_text_region_list',[312,151,144,34]);
        this.uiSprite('RankingBadge','daily_badge_ranking',[40,704,88,88]);
        this.uiSprite('ZoomInBackground','daily_btn_zoom_in',[653,376,58,60]);
        this.uiSprite('ZoomOutBackground','daily_btn_zoom_out',[653,432,58,60]);
        this.uiSprite('TierPanel','daily_tier_bar_bg',[18,804,684,86],true);
        this.uiSprite('ActionPanel','daily_action_panel_bg',[0,896,720,374],true);
        // 底栏淡蓝竖分隔线与进度两侧装饰细线，对齐视觉稿层次
        const decor=createUiNode(this.artLayer,'ActionDecorLines',720,1280).addComponent(Graphics);
        decor.strokeColor=new Color(120,168,216,135);decor.lineWidth=1.5;
        decor.moveTo(212-360,640-922);decor.lineTo(212-360,640-1038);
        decor.moveTo(266-360,640-1029);decor.lineTo(352-360,640-1029);
        decor.moveTo(548-360,640-1029);decor.lineTo(636-360,640-1029);
        decor.moveTo(278-360,640-1092);decor.lineTo(334-360,640-1092);
        decor.moveTo(598-360,640-1092);decor.lineTo(654-360,640-1092);
        decor.moveTo(228-360,640-1234);decor.lineTo(298-360,640-1234);
        decor.moveTo(626-360,640-1234);decor.lineTo(696-360,640-1234);
        decor.stroke();
        this.uiSprite('Landmark','daily_landmark',[22,914,200,120]);
        this.uiSprite('RegionTag','daily_region_tag_bg',[38,1016,166,34],true);
        this.uiSprite('CurrentTitlePlaque','daily_current_title',[222,925,474,84],true);
        this.uiSprite('TitleLandmark','daily_landmark',[236,944,98,52]);
        this.uiSprite('TitleBadge','daily_level_cloud_pill',[226,923,56,35]);
        this.uiSprite('LevelStartPill','daily_level_cloud_pill',[227,1039,74,45]);
        this.uiSprite('LevelEndPill','daily_level_cloud_pill',[610,1034,84,52]);
        this.uiSprite('LevelTrack','daily_progress_track',[307,1050,292,22],true);
        this.levelFill=this.uiSprite('LevelFill','daily_progress_fill',[309,1052,288,18]);
        this.levelFill.type=Sprite.Type.FILLED;this.levelFill.fillType=Sprite.FillType.HORIZONTAL;
        this.levelFill.fillStart=0;this.levelFill.fillRange=0;
        this.levelCursor=this.uiSprite('LevelCursor','daily_progress_cursor',[0,0,32,26]);
        this.uiSprite('StartBackground','daily_btn_start',[234,1110,420,100],true);
        this.uiSprite('StartTextArt','daily_text_start',[324,1128,240,60]);
        this.uiSprite('StartGem','daily_start_gem',[423,1178,42,36]);
        this.uiSprite('Mascot','daily_mascot',[0,1044,208,220]);
        this.uiHotspot('BackButton',[25,50,69,69],()=>this.options.onBack());
        this.uiHotspot('HelpButton',[633,52,67,67],()=>this.showRules());
        this.uiHotspot('RegionList',[198,147,326,44],()=>this.showRegions());
        this.uiHotspot('NationalRankingButton',[40,704,88,88],()=>this.options.onRanking?.());
        this.uiHotspot('ZoomIn',[653,376,58,60],()=>{this.zoom=Math.min(3,this.zoom+.25);this.transformMap();});
        this.uiHotspot('ZoomOut',[653,432,58,60],()=>{this.zoom=Math.max(1,this.zoom-.25);if(this.zoom===1)this.pan={x:0,y:0};this.transformMap();});
        this.tierTitle=this.uiLabel('DailyTierTitle','',[38,808,240,26],23);
        this.tierTitle.horizontalAlign=Label.HorizontalAlign.LEFT;
        this.tierSub=this.uiLabel('DailyTierSub','',[368,809,312,24],18,'#3B6691');
        this.tierSub.horizontalAlign=Label.HorizontalAlign.RIGHT;
        for(let i=0;i<3;i++){
            const x=28+i*222,idx=i as 0|1|2;
            const bg=this.uiSprite('DailyChestBackground_'+i,'daily_tier_card_normal',[x,837,212,46],true);
            const threshold=this.uiLabel('ChestThreshold_'+i,'',[x+48,840,86,18],17);threshold.horizontalAlign=Label.HorizontalAlign.LEFT;
            const title=this.uiLabel('ChestTitle_'+i,'',[x+48,858,136,22],20);title.horizontalAlign=Label.HorizontalAlign.LEFT;
            this.uiSprite('ChestIcon_'+i,['daily_icon_energy','daily_icon_flip_ticket','daily_icon_stamp'][i],[x+8,843,34,34]);
            const status=this.uiLabel('ChestStatus_'+i,'',[x+144,841,62,16],12);
            const check=this.uiSprite('ChestCheck_'+i,'daily_icon_check',[x+184,843,16,16]);
            this.chestCards.push({bg,threshold,title,status,check});
            this.uiHotspot('DailyChest_'+i,[x,836,212,48],()=>this.onTapChest(idx));
        }
        this.regionLabel=this.uiLabel('SelectedRegion','',[45,1018,152,30],20);
        this.titleLabel=this.uiLabel('DailyCurrentTitle','',[334,936,316,58],32);
        this.titleBadge=this.uiLabel('DailyTitleLevel','',[229,924,50,26],17);
        this.levelStart=this.uiLabel('LevelStart','',[230,1044,68,34],23);
        this.levelEnd=this.uiLabel('LevelEnd','',[613,1037,78,46],16);this.levelEnd.enableWrapText=true;
        this.levelProgress=this.uiLabel('LevelProgress','',[302,1014,308,30],23);
        this.progressStats=this.uiLabel('LifetimeProgress','',[276,1078,384,28],18);
        this.uiHotspot('ChallengeButton',[234,1110,420,104],()=>{if(this.pending)return;if(this.locked&&this.selected===this.locked)this.options.onChallenge(this.locked);else this.confirmRegion();});
        this.progressText=this.uiLabel('DailyRegionProgress','',[252,1219,438,29],18);
        this.progressHint=this.progressText;
        this.setEntryState(0,0,this.entryBusy);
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
        if(!this.labelsLayer)return;
        if(!this.entryStatus)this.entryStatus=this.uiLabel('DailyEntryStatus','',[252,1219,438,29],18);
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
        const largeImages=['challenge_sky_v2','map_material'];
        const paths=[...largeImages,'ui/inset_frame','ui/inset_geography','ui/selected_pin','ui/callout_blank','ui/callout_chongqing',...['beijing','tianjin','shanghai','hongkong','macau'].map(id=>'ui/callout_'+id)];
        // 整包下载与解压独立计时，避免本地牌面资源在队列中提前超时。
        await BundleManager.waitForBundle('game-daily',{scope:this.scope,timeoutMs:60000});
        this.scope.assertActive();
        const [json,hit,atlas,feather,uiAtlas]=await Promise.all([
            ResManager.Instance.acquire('regions',JsonAsset,{bundle:'game-daily',scope:this.scope,timeoutMs:30000}),
            ResManager.Instance.acquire('region_ids',BufferAsset,{bundle:'game-daily',scope:this.scope,timeoutMs:30000}),
            ResManager.Instance.acquire('china_regions',SpriteAtlas,{bundle:'game-daily',scope:this.scope,timeoutMs:30000,evictWhenUnused:true}),
            ResManager.Instance.acquire('daily_feather',EffectAsset,{bundle:'game-daily',scope:this.scope,timeoutMs:30000}),
            ResManager.Instance.acquire('ui/daily_ui_v2_atlas',SpriteAtlas,{bundle:'game-daily',scope:this.scope,timeoutMs:30000,evictWhenUnused:true}),
        ]);
        this.scope.assertActive();
        this.feather=feather.value;this.uiAtlas=uiAtlas.value;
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
        this.picture(this.design,'PageBackdrop','challenge_sky_v2',[0,0,941,1672]);
        const viewport=this.rect(this.design,'MapViewport',[0,250,941,805]);viewport.addComponent(Mask).type=Mask.Type.GRAPHICS_RECT;
        const content=createUiNode(viewport,'MapContent',1940,1452);content.setPosition(49.6,17.72,0);content.setScale(.53,.53,1);this.mapNode=content;
        this.map=content.addComponent(ChinaMapView);this.map.initialize(data,new Uint8Array(hit.value.buffer()),atlas.value,this.frames.get('map_material')!);
        this.map.selectionAllowed=id=>{if(this.locked&&id!==this.locked&&!this.canChangeRegion){this.showNotice('当前地区成功通关23次后才能换区');return false;}return !this.pending;};
        content.on('region-selected',(event:{regionId:string})=>{this.selected=event.regionId;this.drawSelection();if((!this.locked||this.selected!==this.locked)&&!this.initializing)this.confirmRegion();});
        this.decorations=createUiNode(content,'ProvinceNameSprites',1940,1452);
        this.picture(this.design,'InsetFrame','ui/inset_frame',[806,886,121,164]);
        const inset=this.frames.get('ui/inset_geography')!;this.picture(this.design,'InsetGeography','ui/inset_geography',[822,897,inset.originalSize.width,inset.originalSize.height]);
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
        // 新UI在地图输入层之后创建，排行榜/缩放按钮不会被 MapInput 吞掉。
        this.buildUi();
        this.selected=this.locked??'chongqing';
        // 初始化仅展示默认预览，不能把默认重庆当作已经确认的地区。
        const map=this.map;const allow=map.selectionAllowed;map.selectionAllowed=null;
        map.selectRegion(this.selected);map.selectionAllowed=allow;this.initializing=false;this.drawProgress();
    }
    private soften(sprite:Sprite,key:string):void{
        if(!this.feather||!sprite.spriteFrame)return;
        const frame=sprite.spriteFrame,mode=3;
        const id=mode+':'+frame.texture.width+':'+frame.texture.height;
        let material=this.materials.get(id);
        if(!material){material=new Material();material.initialize({effectAsset:this.feather,defines:{USE_TEXTURE:true}});
            material.setProperty('featherParams',new Vec4(frame.texture.width,frame.texture.height,mode,1.5));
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
        if(key.startsWith('labels/'))this.soften(s,key);return node;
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
        if(!this.decorations)return;
        this.clear(this.decorations);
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
        this.drawProgress();
    }
    private line(parent:Node,x:number,y:number,tx:number,ty:number):void{
        const n=createUiNode(parent,'CalloutLeader'),g=n.addComponent(Graphics);g.strokeColor=hexColor('#FFFDF5');g.lineWidth=4/.53;g.moveTo(x,y);g.lineTo(tx,ty);g.stroke();g.strokeColor=hexColor('#5B7891');g.lineWidth=1/.53;g.stroke();
    }
    private modal(title:string,height=1340):Node{
        this.closeDialog();const root=createUiNode(this.node,'DailyModal',941,1672);root.setScale(720/941,720/941,1);root.addComponent(BlockInputEvents);this.dialog=root;
        const shade=root.addComponent(Graphics);shade.fillColor=new Color(12,34,66,175);shade.rect(-471,-836,942,1672);shade.fill();
        const panel=createUiNode(root,'Panel',820,height),bg=panel.addComponent(Sprite);bg.type=Sprite.Type.SLICED;bg.sizeMode=Sprite.SizeMode.CUSTOM;bg.trim=false;bg.spriteFrame=this.frame('daily_action_panel_bg');
        const label=createLabelNode(panel,'Title',title,40,hexColor('#173C6A'),760,85);label.node.setPosition(0,height/2-80,0);return panel;
    }
    private button(parent:Node,title:string,x:number,y:number,action:()=>void):Node{
        const node=createUiNode(parent,'Button_'+title,330,82);node.setPosition(x,y,0);const sprite=node.addComponent(Sprite);sprite.type=Sprite.Type.SLICED;sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.trim=false;sprite.spriteFrame=this.frame(title.includes('视频')?'daily_btn_start':'daily_btn_region_list');
        createLabelNode(node,'Text',title,29,hexColor(title.includes('视频')?'#FFFFFF':'#173C6A'),310,70);node.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{e.propagationStopped=true;action();});return node;
    }
    showChest3Confirm(onDirect:()=>Promise<boolean>,onDouble:()=>Promise<boolean>):void{
        const panel=this.modal('今日 3 阶宝箱',860);
        const desc=createLabelNode(panel,'Chest3Desc','恭喜通关今日全部三阶挑战！\n\n可直接领取 1 枚每日日历印章，\n或完整观看视频双倍领取 2 枚印章。\n（未完整观看不会锁定按钮，可继续选择直接领取）',30,hexColor('#214A76'),710,480);
        desc.enableWrapText=true;desc.lineHeight=46;desc.node.setPosition(0,60,0);
        let busy=false;
        const run=(task:()=>Promise<boolean>)=>{if(busy||!this.scope.isActive)return;busy=true;void task().then(ok=>{if(ok&&this.scope.isActive)this.closeDialog();}).finally(()=>{busy=false;});};
        this.button(panel,'直接领取',-185,-330,()=>run(onDirect));
        this.button(panel,'▶ 视频双倍',185,-330,()=>run(onDouble));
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

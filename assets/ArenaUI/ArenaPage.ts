import { _decorator, Button, Color, Component, Label, Mask, Node, Sprite, SpriteFrame, UITransform, instantiate, isValid, Vec3, Tween } from 'cc';
import { ResManager } from '../Framework/Core/ResManager';
import { ArenaButton, ArenaButtonState } from './ArenaButton';
import { bindChallengeMascot, ChallengeMascotPlayback } from '../ChallengeMascotMotion/ChallengeMascotMotion';
import { LifecycleScope } from '../Framework/Kernel/LifecycleScope';
import { bindWorldAvatar } from '../Framework/Core/Platform/WorldLeaderboard';
import { TitleArtworkView } from '../Game/Presentation/UI/TitleArtwork';
import type { TitleArtworkAssets } from '../Game/Presentation/UI/TitleArtwork';
import type {ArenaTitleStage} from '../Game/Domain/ArenaTitleProgress';
import type {BoardTool} from '../Game/Domain/BoardTools';
const { ccclass, property } = _decorator;
export interface ArenaAction { page: string; action: string; }
export interface ArenaRankEntry { rank: number; name: string; score: number | null; avatar?: SpriteFrame; avatarUrl?: string; target?:{readonly attemptId:string;readonly score:number;readonly publishedAt:number}|null; }
export interface ArenaLobbyData { score: number | null; energy: number; energyMax: number; title: ArenaTitleStage; cost: number | null; starCost: number; }
export interface ArenaMatchResult { readonly roundId:string; readonly elapsedSeconds:number; readonly moveCount:number;readonly basePoints:number;readonly comboPoints:number;readonly totalPoints:number;readonly rewardTool:BoardTool;readonly challenge?:{readonly targetAttemptId:string;readonly targetScore:number;readonly outcome:'won'|'lost'|'pending'}; }

@ccclass('ArenaPage')
export class ArenaPage extends Component {
    @property pageId = 'lobby';
    private titleArtwork?:TitleArtworkView;
    private titleArtworkHost?:Node;
    private listeners: Array<() => void> = [];
    private readonly fonts = new Map<Label, Label['font']>();
    private readonly textBoxes=new Map<Label,{position:Vec3;width:number;height:number;fontSize:number}>();
    private readonly defaultAvatars=new Map<number,SpriteFrame>();
    private readonly avatarSlots=new Map<string,{url:string;scope:LifecycleScope;fallback:SpriteFrame|null}>();
    private readonly rankRowFrames=new Map<number,SpriteFrame>();
    private motionScope: LifecycleScope | null = null;
    private motion: ChallengeMascotPlayback | null = null;
    private readonly goldScopes=new Map<string,LifecycleScope>();
    private readonly goldTexts=new Map<string,string>();
    private animationPaused=false;
    private entrance: { node:Node;position:Vec3;scale:Vec3;age:number } | null=null;
    protected onEnable(): void {
        if(this.pageId==='lobby'){
            // 原表格是示例字形包围框；动态数字改以底板/心形的视觉中心为基准。
            for(const [text,plate] of [['total_points','score_value_plate'],['energy_value','energy_plate'],['energy_heart_value','energy_heart'],['cost_value','cost_heart']] as const){
                const node=this.node.getChildByPath('Content/'+text)!,label=node.getComponent(Label)!;
                if(!this.textBoxes.has(label))node.setPosition(this.node.getChildByPath('Content/'+plate)!.position);
            }
            for(const name of ['energy_value','energy_heart_value','total_points','name_1','name_2','name_3','points_1','points_2','points_3','stage_current','stage_next','unlock_target','progress_text','cost_value']){
                const label=this.node.getChildByPath('Content/'+name)!.getComponent(Label)!;
                this.setText('Content/'+name,label.string);
            }
        }
        // 运行初始为0，胜场数据到达后才设置实际比例，避免闪现美术样例3/10。
        const progress = this.node.getChildByPath('Content/progress_fill')?.getComponent(Sprite);
        if (progress) {
            progress.type = Sprite.Type.FILLED;
            progress.fillType = Sprite.FillType.HORIZONTAL;
            progress.fillStart = 0;
            progress.fillRange = 0;
        }
        for (const control of this.node.getComponentsInChildren(ArenaButton)) {
            const controlNode = control.node;
            const handler = (): void => {
                if (isValid(controlNode, true) && controlNode.getComponent(Button)?.interactable && isValid(this.node, true)) {
                    this.node.emit('arena-action', { page: this.pageId, action: control.action } as ArenaAction);
                }
            };
            controlNode.on(Button.EventType.CLICK, handler);
            this.listeners.push(() => { if (isValid(controlNode, true)) controlNode.off(Button.EventType.CLICK, handler); });
        }
    }
    protected update(dt: number): void {
        if(this.animationPaused)return;
        this.motion?.tick(dt);
        const entry=this.entrance;if(!entry||!Number.isFinite(dt)||dt<=0)return;
        entry.age=Math.min(.45,entry.age+Math.min(dt,.1));const t=entry.age/.45;
        const ease=1-Math.pow(1-t,3),scale=.96+.04*ease;
        entry.node.setScale(entry.scale.x*scale,entry.scale.y*scale,entry.scale.z);
        entry.node.setPosition(entry.position.x,entry.position.y+12*(1-ease),entry.position.z);
        if(t===1)this.stopEntrance();
    }
    public setAnimationPaused(paused:boolean):void {this.animationPaused=paused;}
    public playResultEntrance():void {
        this.stopEntrance();const hero=this.node.getChildByPath('Content/mascot');
        if(hero)this.entrance={node:hero,position:hero.position.clone(),scale:hero.scale.clone(),age:0};
    }
    private stopEntrance():void {
        const entry=this.entrance;this.entrance=null;
        if(entry&&isValid(entry.node,true)){entry.node.setPosition(entry.position);entry.node.setScale(entry.scale);}
    }
    public bindTitleArtwork(assets:TitleArtworkAssets):void {
        this.titleArtwork?.dispose();
        if(this.titleArtworkHost&&isValid(this.titleArtworkHost,true)){this.titleArtworkHost.removeFromParent();this.titleArtworkHost.destroy();}
        const crest=this.node.getChildByPath('Content/crest');if(!crest)throw Error('Arena title crest missing');
        const host=new Node('ArenaTitleArtwork');host.layer=crest.layer;crest.addChild(host);
        host.addComponent(UITransform).setContentSize(320,280);
        // 原圆环保留；完整新徽章覆盖烘焙的四条牌及麦穗，积分底板仍位于它的前方。
        host.setPosition(35,89.5,0);this.titleArtworkHost=host;this.titleArtwork=new TitleArtworkView(host,assets);
    }
    protected onDisable(): void {
        this.titleArtwork?.dispose();this.titleArtwork=undefined;
        if(this.titleArtworkHost&&isValid(this.titleArtworkHost,true)){this.titleArtworkHost.removeFromParent();this.titleArtworkHost.destroy();}this.titleArtworkHost=undefined;
        for(const slot of this.avatarSlots.values())slot.scope.dispose();this.avatarSlots.clear();
        for(const scope of this.goldScopes.values())scope.dispose();this.goldScopes.clear();this.goldTexts.clear();
        this.stopEntrance();
        this.motionScope?.dispose();
        this.motionScope = null;
        this.motion = null;
        for (const dispose of this.listeners.splice(0)) dispose();
        const hero = this.node && isValid(this.node, true) ? this.node.getChildByPath('Content/mascot') : null;
        if (hero) Tween.stopAllByTarget(hero);
    }
    public setText(path: string, value: string): void {
        const label = this.node.getChildByPath(path)?.getComponent(Label);
        if (!label) throw new Error(`Missing arena Label ${path}`);
        if (!this.fonts.has(label)) this.fonts.set(label, label.font);
        const font = this.fonts.get(label) ?? null;
        const definitions = (font as unknown as { fntConfig?: { fontDefDictionary?: Record<number, unknown> } } | null)?.fntConfig?.fontDefDictionary;
        const missing = definitions && Array.from(value).some(char => char !== '\n' && !definitions[char.charCodeAt(0)]);
        label.font = missing ? null : font;
        if (missing) label.fontFamily = 'serif';
        label.string = value;
        if(this.pageId==='lobby')this.centerLobbyText(label);
    }
    /** Cocos位图字体以字号居中，不等于实际字形居中；按授权字库的字形边界补偿基线。 */
    private centerLobbyText(label:Label):void {
        const transform=label.node.getComponent(UITransform)!;
        if(!this.textBoxes.has(label))this.textBoxes.set(label,{position:label.node.position.clone(),width:transform.width,height:transform.height,fontSize:label.fontSize});
        const box=this.textBoxes.get(label)!;
        label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;
        label.enableWrapText=false;label.overflow=Label.Overflow.NONE;label.fontSize=box.fontSize;label.lineHeight=box.fontSize;
        const config=(label.font as unknown as {fntConfig?:{fontSize:number;commonHeight:number;fontDefDictionary:Record<number,{rect:{width:number;height:number};xOffset:number;yOffset:number;xAdvance:number}>}}|null)?.fntConfig;
        if(!config||!label.string){
            transform.setContentSize(box.width,Math.max(box.height,box.fontSize*1.5));label.node.setPosition(box.position);return;
        }
        let cursor=0,left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
        for(const char of Array.from(label.string)){
            const glyph=config.fontDefDictionary[char.codePointAt(0)!];if(!glyph)return;
            left=Math.min(left,cursor+glyph.xOffset);right=Math.max(right,cursor+glyph.xOffset+glyph.rect.width);
            top=Math.min(top,glyph.yOffset);bottom=Math.max(bottom,glyph.yOffset+glyph.rect.height);cursor+=glyph.xAdvance;
        }
        const scale=Math.min(box.fontSize/config.fontSize,box.width/Math.max(1,right-left),box.height/Math.max(1,bottom-top));
        label.fontSize=config.fontSize*scale;label.lineHeight=label.fontSize;
        transform.setContentSize(box.width,Math.max(box.height,config.commonHeight*scale+4));
        label.node.setPosition(box.position.x-left*scale/2,box.position.y+scale*((top+bottom)/2-config.fontSize/2),box.position.z);
    }
    public setButtonState(action: string, state: ArenaButtonState): void {
        const control = this.node.getComponentsInChildren(ArenaButton).find(button => button.action === action);
        if (!control) throw new Error(`Missing arena action ${action}`);
        control.setState(state);
    }
    public setLobby(data: ArenaLobbyData & { recoverySeconds?: number | null }): void {
        this.setText('Content/total_points', data.score === null ? '--' : String(data.score));
        const seconds = data.recoverySeconds;
        const energy = seconds == null ? `${data.energy}/${data.energyMax}`
            : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
        this.setText('Content/energy_value', energy);
        this.setText('Content/energy_heart_value', String(data.energy));
        this.titleArtwork?.show({kind:'arena',titleLevel:data.title.level},360);
        const {progress,target,maximum}=data.title;
        this.setText('Content/progress_text', maximum?'已满级':`${progress}/${target}`);
        const fill = this.node.getChildByPath('Content/progress_fill')?.getComponent(Sprite);
        if (fill) fill.fillRange = maximum?1:progress/target;
        const repeated=data.starCost>0&&data.cost!==null;
        // 星星费用有独立说明；按钮右上角的心形始终显示本次体力消耗。
        this.setText('Content/cost_value',data.cost===null?'':`-${data.cost}`);
        const cost=this.node.getChildByPath('Content/cost_heart');if(cost)cost.active=data.cost!==null;
        const content=this.node.getChildByName('Content')!;
        let hint=content.getChildByName('EntryCostHint');
        if(repeated&&!hint){
            hint=new Node('EntryCostHint');hint.layer=content.layer;content.addChild(hint);
            hint.setPosition(-61.5,-550,0);hint.addComponent(UITransform).setContentSize(390,40);
            const label=hint.addComponent(Label);label.fontSize=25;label.lineHeight=30;
            label.color=new Color(29,65,106,255);label.horizontalAlign=Label.HorizontalAlign.CENTER;
            label.verticalAlign=Label.VerticalAlign.CENTER;label.overflow=Label.Overflow.SHRINK;
        }
        if(hint){hint.active=repeated;if(repeated)hint.getComponent(Label)!.string=`本局消耗 ${data.starCost}星星＋${data.cost}体力`;}
        this.setText('Content/stage_current', data.title.currentTitle);
        this.setText('Content/stage_next', data.title.nextTitle);
        this.setText('Content/unlock_target', maximum?'已达最高称号':`再进步${data.title.remaining}次晋升`);
    }
    public setPodium(entries: ArenaRankEntry[]): void {
        for (const rank of [1, 2, 3]) {
            const data = entries[rank-1];
            this.setText(`Content/name_${rank}`, data?.name ?? '虚位以待');
            this.setText(`Content/points_${rank}`, data && data.score !== null ? `${data.score}分` : '--');
            const avatar = this.node.getChildByPath(`Content/avatar_${rank}/AvatarImage`)?.getComponent(Sprite);
            if (avatar) {
                if(!this.defaultAvatars.has(rank)&&avatar.spriteFrame)this.defaultAvatars.set(rank,avatar.spriteFrame);
                this.bindAvatar(`avatar_${rank}`,avatar,data?.avatarUrl,data?.avatar??this.defaultAvatars.get(rank)??null);
                avatar.node.active=!!avatar.spriteFrame;
            }
        }
    }
    private bindAvatar(key:string,sprite:Sprite,url='',fallback=sprite.spriteFrame):void {
        const previous=this.avatarSlots.get(key);
        // 三幅美术的透明洞与金属内沿并不重合：覆盖烘焙内衬，分别对齐真正的内框。
        if(this.pageId==='lobby'&&/^avatar_[123]$/.test(key)){
            const mask=sprite.node.parent!,transform=mask.getComponent(UITransform)!;
            const rank=Number(key.slice(-1)),frame=this.node.getChildByPath('Content/rank_'+rank)!;
            const frameSize=frame.getComponent(UITransform)!,frameSprite=frame.getComponent(Sprite)!;
            // 标定值以相框原图像素为基准；二、三名的透明洞分别偏左9px、偏右5.5px。
            const fits=[{w:208,h:186,cx:151,cy:143.5,rawW:303,rawH:464},
                {w:200,h:176,cx:136,cy:97,rawW:263,rawH:382},
                {w:198,h:178,cx:130,cy:95.5,rawW:261,rawH:369}] as const;
            const fit=fits[rank-1],sx=frameSize.width/fit.rawW,sy=frameSize.height/fit.rawH;
            const width=fit.w*sx,height=fit.h*sy;
            mask.setPosition(frame.position.x+(fit.cx-fit.rawW/2)*sx,frame.position.y+(fit.rawH/2-fit.cy)*sy,0);
            transform.setContentSize(width,height);
            const source=!url?(previous?.fallback??fallback)?.originalSize:undefined;
            const sourceWidth=source?.width||1,sourceHeight=source?.height||1;
            const scale=Math.max(width/sourceWidth,height/sourceHeight);
            sprite.sizeMode=Sprite.SizeMode.CUSTOM;
            sprite.node.getComponent(UITransform)!.setContentSize(sourceWidth*scale,sourceHeight*scale);
            sprite.node.setPosition(0,0,0);
            const current=mask.getSiblingIndex(),rim=frame.getSiblingIndex(),target=current<rim?rim:rim+1;
            if(current!==target)mask.setSiblingIndex(target);
            // 照片覆盖内衬；下半部重新绘制原框，保留花饰与名字牌对头像的自然遮挡。
            let foreground=mask.getChildByName('AvatarFrameForeground');
            if(!foreground){
                foreground=new Node('AvatarFrameForeground');foreground.layer=mask.layer;mask.addChild(foreground);
                foreground.addComponent(UITransform);foreground.addComponent(Mask).type=Mask.Type.GRAPHICS_RECT;
                const art=new Node('FrameArtwork');art.layer=mask.layer;foreground.addChild(art);
                art.addComponent(UITransform);art.addComponent(Sprite).sizeMode=Sprite.SizeMode.CUSTOM;
            }
            foreground.getComponent(UITransform)!.setContentSize(frameSize.width,frameSize.height*.6);
            foreground.setPosition(frame.position.x-mask.position.x,frame.position.y-mask.position.y-frameSize.height*.2,0);
            const artwork=foreground.getChildByName('FrameArtwork')!;
            artwork.getComponent(Sprite)!.spriteFrame=frameSprite.spriteFrame;
            artwork.getComponent(UITransform)!.setContentSize(frameSize.width,frameSize.height);
            artwork.setPosition(0,frameSize.height*.2,0);
        }
        if(previous?.url===url)return;
        const original=previous?.fallback??fallback;
        previous?.scope.dispose();sprite.spriteFrame=original;
        const scope=new LifecycleScope();this.avatarSlots.set(key,{url,scope,fallback:original});
        if(url)bindWorldAvatar(sprite,url,scope);
    }
    public setLeaderboard(entries: ArenaRankEntry[], own: ArenaRankEntry | null): void {
        for(let slot=1;slot<=7;slot++){
            const frame=this.node.getChildByPath(`Content/row_${slot}`)?.getComponent(Sprite)?.spriteFrame;
            if(frame&&!this.rankRowFrames.has(slot))this.rankRowFrames.set(slot,frame);
        }
        for (let rank = 1; rank <= 7; rank++) {
            const data = entries[rank-1];
            const background=this.node.getChildByPath(`Content/row_${rank}`)?.getComponent(Sprite);
            if(background&&data)background.spriteFrame=this.rankRowFrames.get(data.rank<=3?data.rank:4)??background.spriteFrame;
            for (const name of ['row_', 'name_', 'points_', 'avatar_', 'avatar_frame_', 'medal_', 'rank_']) {
                const node = this.node.getChildByPath('Content/' + name + rank);
                if (node) node.active = !!data;
            }
            if (data) { this.setText(`Content/name_${rank}`, data.name); this.setText(`Content/points_${rank}`, String(data.score ?? '--')); }
            // 周榜积分与单局擂台目标分分开展示；仅有真实云端发布记录才显示目标。
            const content=this.node.getChildByName('Content')!;
            let targetLabel=content.getChildByName('TargetScore_'+rank);
            if(data?.target){
                if(!targetLabel){targetLabel=new Node('TargetScore_'+rank);targetLabel.layer=this.node.layer;content.addChild(targetLabel);
                    targetLabel.addComponent(UITransform).setContentSize(330,24);
                    const caption=targetLabel.addComponent(Label);caption.fontSize=20;caption.color.set(32,104,164,255);
                    caption.horizontalAlign=Label.HorizontalAlign.CENTER;caption.verticalAlign=Label.VerticalAlign.CENTER;caption.overflow=Label.Overflow.SHRINK;}
                targetLabel.setPosition(60,(content.getChildByName('row_'+rank)?.position.y??0)-36,0);
                targetLabel.getComponent(Label)!.string=`本周擂台目标 ${data.target.score}分`;
                targetLabel.active=true;
            }else if(targetLabel)targetLabel.active=false;
            const avatar=this.node.getChildByPath(`Content/avatar_${rank}/AvatarImage`)?.getComponent(Sprite);
            if(avatar)this.bindAvatar(`avatar_${rank}`,avatar,data?.avatarUrl);
            // 并列名次不丢掉第二位玩家；非顺序名次用真实数值替代烘焙的奖牌数字。
            let actual=content.getChildByName('CloudRank_'+rank);
            if(data&&data.rank!==rank){
                const anchor=content.getChildByName('medal_'+rank)??content.getChildByName('rank_'+rank);
                if(anchor){if(!actual){actual=new Node('CloudRank_'+rank);actual.layer=this.node.layer;content.addChild(actual);actual.addComponent(UITransform).setContentSize(160,130);const label=actual.addComponent(Label);label.fontSize=52;label.color.set(19,47,98,255);label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;}actual.setPosition(anchor.position);actual.getComponent(Label)!.string=String(data.rank);actual.active=true;}
                const medal=content.getChildByName('medal_'+rank),number=content.getChildByName('rank_'+rank);if(medal)medal.active=false;if(number)number.active=false;
            }else if(actual)actual.active=false;
        }
        this.setText('Content/self_rank', own?.rank ? String(own.rank) : '未上榜');
        this.setText('Content/self_points', own?.score === null || !own ? '--' : String(own.score));
        const ownAvatar=this.node.getChildByPath('Content/self_avatar/AvatarImage')?.getComponent(Sprite);
        if(ownAvatar)this.bindAvatar('self_avatar',ownAvatar,own?.avatarUrl);
        if (!entries.length) {
            let status = this.node.getChildByPath('Content/RankingStatus');
            if (!status) {
                status = new Node('RankingStatus'); status.layer = this.node.layer;
                this.node.getChildByName('Content')!.addChild(status);
                status.addComponent(UITransform).setContentSize(700, 180);
                const label = status.addComponent(Label); label.fontSize = 34; label.color.set(19, 47, 98, 255);
                label.horizontalAlign = Label.HorizontalAlign.CENTER;
                label.string = '本周暂无已验证成绩\n积分按服务器结算时间归周';
            }
        }
        const status=this.node.getChildByPath('Content/RankingStatus');if(status)status.active=!entries.length;
    }
    public setResult(_total: number, _clear: number, _combo: number, _cost: number | null, match?:ArenaMatchResult|null): void {
        const challenge=match?.challenge;
        const retryText=this.node.getChildByPath('Content/retry_text');
        if(retryText){
            const pending=challenge?.outcome==='pending',sprite=retryText.getComponent(Sprite);
            if(sprite)sprite.enabled=!pending;
            let caption=retryText.getChildByName('PendingCaption');
            if(pending){
                if(!caption){caption=new Node('PendingCaption');caption.layer=retryText.layer;retryText.addChild(caption);
                    const size=retryText.getComponent(UITransform)!.contentSize;
                    caption.addComponent(UITransform).setContentSize(size.width+40,size.height+10);}
                caption.active=true;
                const label=caption.getComponent(Label)??caption.addComponent(Label);
                label.string='重试验证';label.fontSize=47;label.fontFamily='serif';
                label.color.set(19,47,98,255);label.horizontalAlign=Label.HorizontalAlign.CENTER;
                label.verticalAlign=Label.VerticalAlign.CENTER;label.overflow=Label.Overflow.SHRINK;
            }else if(caption)caption.active=false;
        }
        if(challenge){
            const content=this.node.getChildByName('Content')!;
            const mascot=content.getChildByName('mascot');if(mascot&&challenge.outcome!=='won')mascot.active=false;
            const title=content.getChildByName('title');if(title)title.active=false;
            let outcome=content.getChildByName('ChallengeOutcome');
            if(!outcome){outcome=new Node('ChallengeOutcome');outcome.layer=this.node.layer;content.addChild(outcome);outcome.setPosition(0,170,0);outcome.addComponent(UITransform).setContentSize(550,115);
                const label=outcome.addComponent(Label);label.fontSize=70;label.color.set(19,47,98,255);label.fontFamily='serif';label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;}
            outcome.getComponent(Label)!.string=challenge.outcome==='won'?'挑战成功':challenge.outcome==='lost'?'挑战未胜':'成绩待验证';
            let target=content.getChildByName('ChallengeTarget');
            if(!target){target=new Node('ChallengeTarget');target.layer=this.node.layer;content.addChild(target);target.setPosition(0,-428,0);target.addComponent(UITransform).setContentSize(620,42);
                const label=target.addComponent(Label);label.fontSize=27;label.color.set(19,47,98,255);label.fontFamily='serif';label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;}
            target.getComponent(Label)!.string=`目标 ${challenge.targetScore}分 · 本局 ${match.totalPoints}分`;
        }
        // V3该“云饰”实际烘焙了样例30；改用动态金字显示本局实际积分。
        const baked=this.node.getChildByPath('Content/total_cloud');if(baked)baked.active=false;
        const total = this.node.getChildByPath('Content/total_value');
        if (total) {
            for (const child of total.children) child.active = false;
            const label = total.getComponent(Label) ?? total.addComponent(Label);
            label.string = match?String(match.totalPoints):'--'; label.fontSize = 130; label.color.set(190, 133, 44, 255);
            label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
            label.overflow=Label.Overflow.SHRINK;
            if(match)this.renderGoldTotal(total,label,String(match.totalPoints));
        }
        this.setText('Content/eliminate_value', match?String(match.basePoints)+'分':'--');
        this.setText('Content/combo_value', match?String(match.comboPoints)+'分':'--');
        if(match){
            for(const [name,title] of [['eliminate_label','基础得分'],['combo_label','连击得分']] as const){
                const node=this.node.getChildByPath('Content/'+name)!;
                const sprite=node.getComponent(Sprite);if(sprite)sprite.enabled=false;
                let text=node.getChildByName('Caption');
                if(!text){text=new Node('Caption');text.layer=node.layer;node.addChild(text);const size=node.getComponent(UITransform)!.contentSize;text.addComponent(UITransform).setContentSize(size.width+30,size.height+12);const label=text.addComponent(Label);label.fontSize=37;label.fontFamily='serif';label.color.set(19,47,98,255);label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;label.overflow=Label.Overflow.SHRINK;}
                text.getComponent(Label)!.string=title;
            }
            for(const name of ['eliminate_value','combo_value'])this.centerLobbyText(this.node.getChildByPath('Content/'+name)!.getComponent(Label)!);
            let details=this.node.getChildByPath('Content/MatchDetails');
            if(!details){details=new Node('MatchDetails');details.layer=this.node.layer;this.node.getChildByName('Content')!.addChild(details);details.setPosition(0,-397,0);details.addComponent(UITransform).setContentSize(560,34);}
            const label=details.getComponent(Label)??details.addComponent(Label);label.fontSize=22;label.lineHeight=28;label.color.set(19,47,98,255);label.horizontalAlign=Label.HorizontalAlign.CENTER;
            label.string=`用时 ${String(Math.floor(match.elapsedSeconds/60)).padStart(2,'0')}:${String(match.elapsedSeconds%60).padStart(2,'0')} · 选牌 ${match.moveCount} 次`;
        }
        this.setButtonState('create', match&&!challenge?'normal':'disabled');
        for(const name of ['create_button','create_text']){
            const sprite=this.node.getChildByPath('Content/'+name)?.getComponent(Sprite);
            if(sprite){sprite.enabled=!challenge;sprite.grayscale=!match;}
        }
    }
    private renderGoldTotal(total:Node,fallback:Label,value:string):void {
        const key=total.name;
        if(this.goldTexts.get(key)===value){
            let ready=false;for(const child of total.children)if(child.name.startsWith('LiveGold_')){child.active=true;ready=true;}
            fallback.enabled=!ready;return;
        }
        this.goldTexts.set(key,value);this.goldScopes.get(key)?.dispose();const scope=new LifecycleScope();this.goldScopes.set(key,scope);
        void Promise.all(Array.from(value).map(digit=>ResManager.Instance.acquire('Textures/Calibrated/font/glyph_'+(digit==='+'?'plus':digit==='分'?'fen':digit)+'/spriteFrame',SpriteFrame,{bundle:'game-arena',scope,timeoutMs:15000}))).then(handles=>{
            if(!scope.isActive||!isValid(total,true))return;
            const sizes=handles.map(h=>h.value.originalSize),width=sizes.reduce((n,s)=>n+s.width,0)+Math.max(0,sizes.length-1)*8;
            const bounds=total.getComponent(UITransform)!.contentSize;
            const scale=Math.min(bounds.width/width,bounds.height/Math.max(...sizes.map(s=>s.height)));
            let x=-width*scale/2;
            handles.forEach((handle,index)=>{
                const size=sizes[index],node=new Node('LiveGold_'+index);node.layer=total.layer;total.addChild(node);
                node.addComponent(UITransform).setContentSize(size.width*scale,size.height*scale);node.setPosition(x+size.width*scale/2,0,0);
                const sprite=node.addComponent(Sprite);sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.spriteFrame=handle.value;x+=(size.width+8)*scale;
                scope.add(()=>{if(isValid(node,true)){node.removeFromParent();node.destroy();}});
            });
            fallback.enabled=false;
        }).catch(error=>{if(scope.isActive)console.warn('[ArenaUI] gold digits unavailable; using numeric label',error);});
        scope.add(()=>{if(isValid(fallback,true))fallback.enabled=true;});
    }
    public setCreate(score: number, rewardCount: number,icons?:Readonly<Record<BoardTool,SpriteFrame|null>>,tool:BoardTool='magnet'): void {
        this.setText('Content/round_value',String(score));
        this.setText('Content/reward_quantity','×'+rewardCount);
        this.node.getChildByPath('Content/reward_quantity')!.getComponent(Label)!.enabled=false;
        const content=this.node.getChildByName('Content')!,art=content.getChildByName('magnet')!;
        const oldPool=content.getChildByName('RewardPool');if(oldPool)oldPool.active=false;
        if(icons){
            art.active=true;const frame=icons[tool];art.getComponent(Sprite)!.spriteFrame=frame;
            if(frame){const size=frame.originalSize,scale=Math.min(193/size.width,175/size.height);art.getComponent(UITransform)!.setContentSize(size.width*scale,size.height*scale);}
        }
        const bakedName=content.getChildByName('magnet_label')!;bakedName.active=false;
        let name=content.getChildByName('RewardToolName');
        if(!name){name=new Node('RewardToolName');name.layer=this.node.layer;content.addChild(name);name.setPosition(content.getChildByName('reward_plate')!.position);name.addComponent(UITransform).setContentSize(210,44);const label=name.addComponent(Label);label.fontSize=32;label.fontFamily='serif';label.color.set(19,47,98,255);label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;label.overflow=Label.Overflow.SHRINK;}
        name.getComponent(Label)!.string={magnet:'磁铁',remove:'移出',shuffle:'洗牌',flip:'翻面'}[tool]+'×'+rewardCount;
        for(const [name,value] of [['points_gain','+'+score],['host_score',score+'分']] as const){
            const node=this.node.getChildByPath('Content/'+name)!;
            for(const child of node.children)child.active=false;
            const label=node.getComponent(Label)??node.addComponent(Label);label.enabled=true;
            label.string=value;label.fontSize=60;label.color.set(190,133,44,255);
            label.horizontalAlign=Label.HorizontalAlign.CENTER;label.verticalAlign=Label.VerticalAlign.CENTER;label.overflow=Label.Overflow.SHRINK;
            this.renderGoldTotal(node,label,value);
        }
    }
    /** 复用工程已有的90帧胜利动画，页面关闭时释放本次播放句柄。 */
    public playVictory(): void {
        const hero = this.node.getChildByPath('Content/mascot');
        const sprite = hero?.getComponent(Sprite);
        if (!hero || !sprite) return;
        this.motionScope?.dispose();
        this.motion = null;
        const scope = new LifecycleScope();
        this.motionScope = scope;
        Tween.stopAllByTarget(hero);
        hero.setScale(Vec3.ONE);
        void bindChallengeMascot(sprite, 'Won', scope, 280).then(playback => {
            if (scope.isActive) this.motion = playback;
        }).catch(error => {
            if (scope.isActive) console.warn('[ArenaUI] victory animation unavailable', error);
        });
    }
}

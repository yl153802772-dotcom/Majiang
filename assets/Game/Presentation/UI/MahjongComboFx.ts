import { isValid, _decorator, Component, Node, Sprite, SpriteFrame, Texture2D, Rect, Size, UITransform, UIOpacity, Graphics, Color, Layers, game, Game, director, Director } from 'cc';
import { MahjongUiTile } from './MahjongUiTile';
import type { HudTileFaces } from './MahjongUiTile';
import { ComboFxClock, sampleComboFx, sampleHuCloud, sampleFxStar, FX_CHOREOGRAPHY, crossedComboContact } from './MahjongFxTimeline';
import type { ComboFxKind, ComboFxRequest } from './MahjongFxTimeline';
import { MAHJONG_FX_RECTS, MAHJONG_FX_LAYOUT as LAYOUT, MAHJONG_FX_V6 as V6 } from './MahjongFxAtlas';
const { ccclass, property } = _decorator;
const OUTLINE_COLOR=new Color(255,244,216,255);
type FrameKey = typeof MAHJONG_FX_RECTS[number]['name'];
interface Piece { node: Node; opacity: UIOpacity; sprite: Sprite; }
interface Voice {
    root: Node; badge: Piece; back: Piece; front: Piece; blueBack:Piece; blueFront:Piece; tail: Piece; arrows: Piece[];
    glows: Piece[]; orbitTiles:MahjongUiTile[];orbitOpacity:UIOpacity[]; tiles: MahjongUiTile[]; tileOpacity: UIOpacity[];
    cloud: Piece; cloudPuffs:Piece[]; halo:Piece; rays: Piece; rayEchoes:Piece[]; curl: Piece; curlEcho:Piece; plate: Piece; text: Piece; petals: Piece[]; stars: Piece[];
}
/** 中文注释：V6分层素材和真实牌面。队首独占一个可复用的特效实例。 */
@ccclass('MahjongComboFx')
export class MahjongComboFx extends Component {
    @property(Texture2D) atlas: Texture2D | null = null;
    private readonly frames = new Map<FrameKey, SpriteFrame>();
    private readonly voices: Voice[] = [];
    private readonly clock = new ComboFxClock();
    private faces: HudTileFaces | null = null;
    private retainedAtlas: Texture2D | null = null;
    private manualPause = false;
    private backgroundPause = false;
    private ready = false;
    private readonly bursts:Piece[]=[];
    private burstAge=1;private burstPoints:readonly {x:number;y:number}[]=[];
    private readonly renderedCards = new Map<string,SpriteFrame>();
    onContact: ((kind: ComboFxKind, eventId: string) => void) | null = null;

    onLoad(): void {
        if (!this.atlas || this.atlas.width !== 2048 || this.atlas.height !== 1024)
            throw Error('[COMBO-FX] V6 2048x1024 atlas required');
        this.atlas.addRef(); this.retainedAtlas = this.atlas;
        for (const r of MAHJONG_FX_RECTS) {
            const frame = new SpriteFrame();
            frame.reset({ texture: this.atlas, rect: new Rect(r.x,r.y,r.width,r.height), originalSize: new Size(r.width,r.height) });
            frame.packable = false; this.frames.set(r.name, frame);
        }
        this.voices.push(this.makeVoice(0));
        for(let i=0;i<192;i++){const p=this.piece(this.node,'RemovalPetal'+i,'petal',18);p.node.active=false;this.bursts.push(p);}
        this.ready = true;
    }
    onEnable(): void { this.backgroundPause=false; this.syncPause(); game.on(Game.EVENT_HIDE,this.hide,this); game.on(Game.EVENT_SHOW,this.show,this); }
    onDisable(): void { game.off(Game.EVENT_HIDE,this.hide,this); game.off(Game.EVENT_SHOW,this.show,this); this.cancelAll(); }
    onDestroy(): void {
        this.ready=false; this.onContact=null; this.cancelAll(); this.faces=null;this.renderedCards.clear();
        const frames=Array.from(this.frames.values()), atlas=this.retainedAtlas;
        this.frames.clear(); this.retainedAtlas=null;
        const release=():void=>{ frames.forEach(f=>{if(isValid(f,true))f.destroy();}); atlas?.decRef(); };
        if(director.getScene()) director.once(Director.EVENT_END_FRAME,release); else release();
    }
    private readonly hide=():void=>{this.backgroundPause=true;this.syncPause();};
    private readonly show=():void=>{this.backgroundPause=false;this.syncPause();};
    private syncPause():void{this.clock.paused=this.manualPause||this.backgroundPause;}
    setPaused(value:boolean):void{this.manualPause=value;this.syncPause();}
    bindFaces(faces:HudTileFaces):void{this.cancelAll();this.faces=faces;}

    bindRenderedCards(frames:ReadonlyMap<string,SpriteFrame>):void{this.renderedCards.clear();for(const [key,frame] of frames)this.renderedCards.set(key,frame);}

    get isPlaying(): boolean { return this.clock.slots[0] !== null; }

    play(request:ComboFxRequest):boolean {
        if(!this.ready||!this.faces||!this.enabledInHierarchy||!this.node.activeInHierarchy||!this.node.isValid)return false;
        if(request.kind==='hu'&&(!request.fan||!this.frames.has(('fan_'+request.fan) as FrameKey)))return false;
        const index=this.clock.play(request); if(index<0)return false;
        const v=this.voices[index], kind=request.kind, hu=kind==='hu', l=LAYOUT.combo[kind], o=request.origin??{x:360,y:792};
        v.root.setPosition(o.x-360,640-o.y,0); v.root.active=true; v.root.setSiblingIndex(this.node.children.length-1);
        this.frame(v.badge,`glyph_${kind}`,l.glyphWidth);
        if(hu)this.frame(v.halo,'glyph_hu',l.glyphWidth*1.05);
        const ring=kind==='kong'?'gold':'blue';
        this.frame(v.back,`orbit_${ring}_back`,l.ringSize[0]);
        this.frame(v.front,`orbit_${ring}_front`,l.ringSize[0]);
        v.back.node.active=kind==='kong';v.front.node.active=kind==='kong';v.blueBack.node.active=kind==='kong';v.blueFront.node.active=kind==='kong';
        v.curl.node.active=kind==='chi'||kind==='peng';v.curl.node.angle=0;v.curlEcho.node.active=kind==='chi';
        if(kind==='chi'||kind==='peng')this.frame(v.curl,`${kind}_curl`,V6.titleCurls[kind].width);
        v.arrows.forEach((p,i)=>{
            p.node.active=!hu&&(kind!=='chi'||i===0);
            if(hu)return;
            this.frame(p,kind==='chi'?'chi_guide':'peng_guide',kind==='chi'?186:128);
            p.node.setPosition(kind==='chi'?-52:i===0?-78:78,-13,0); p.node.setScale(i===1?-1:1,1,1);
        });
        const color=OUTLINE_COLOR;
        v.tiles.forEach((tile,i)=>{
            const card=request.cards[i]; v.glows[i].node.active=!!card; v.glows[i].sprite.color=color;
            if(card){
                this.card(tile,card);
            } else tile.clear();
        });
        for(const p of [v.cloud,v.halo,...v.cloudPuffs,v.rays,...v.rayEchoes,v.plate,v.text,v.tail])p.node.active=hu;
        if(hu)this.frame(v.text,('fan_'+request.fan) as FrameKey,136,59);
        const all=request.huMelds?.flatMap(m=>m.cards)??[];
        v.orbitTiles.forEach((t,i)=>{if(hu&&all[i])this.card(t,all[i],48,63);else t.clear();});
        this.paint(index);return true;
    }
    cancelAll():void{if(!this.clock)return;this.clock.cancel();this.burstAge=1;this.burstPoints=[];this.bursts.forEach(p=>p.node.active=false);this.voices.forEach(v=>{v.root.active=false;v.tiles.forEach(t=>t.clear());v.orbitTiles.forEach(t=>t.clear());});}
    update(dt:number):void{
        const job=this.clock.slots[0];
        if(job&&!this.clock.paused&&crossedComboContact(job.request.kind,job.age,dt))
            this.onContact?.(job.request.kind,job.request.id);
        this.clock.update(dt);
        if(!this.clock.paused&&Number.isFinite(dt)&&dt>0&&this.burstAge<.40){this.burstAge+=Math.min(dt,.1);this.paintBurst();}

        this.voices.forEach((v,i)=>{if(this.clock.slots[i])this.paint(i);else if(v.root.active){v.root.active=false;v.tiles.forEach(t=>t.clear());v.orbitTiles.forEach(t=>t.clear());}});
    }
    /** 中文注释：每张目标牌三枚大小不同的花瓣，固定池192，不按点击创建节点。 */
    playPetalBurst(points:readonly {x:number;y:number}[]):void{this.burstPoints=points.slice(0,64);this.burstAge=0;this.paintBurst();}
    private paintBurst():void{
        const t=Math.min(1,this.burstAge/.40);
        this.bursts.forEach((p,i)=>{const point=this.burstPoints[Math.floor(i/3)];p.node.active=!!point&&t<1;if(!p.node.active)return;
            const n=i%3,angle=i*2.39996,dist=(22+n*10)*Math.sin(t*Math.PI/2);
            p.node.setPosition(point.x-360+Math.cos(angle)*dist,640-point.y+Math.sin(angle)*dist-t*t*16,0);
            p.node.setScale((.55+n*.22)*(1-t*.4),(.55+n*.22)*(1-t*.4),1);p.node.angle=i*37+t*(n%2?-140:120);p.opacity.opacity=Math.round((1-t)*220);
        });
    }
    private card(tile:MahjongUiTile,card:NonNullable<ComboFxRequest['cards'][number]>,w=92,h=120):void{
        tile.setCard(card,this.faces!,w,h);const rendered=this.renderedCards.get(card.suit+':'+card.rank);
        if(rendered&&isValid(rendered,true)&&isValid(rendered.texture,true)&&tile.face){tile.hideBodyForModel();tile.face.spriteFrame=rendered;tile.face.node.setPosition(0,0,0);tile.face.node.getComponent(UITransform)!.setContentSize(w*136/92,h*204/120);}
    }
    getDebugInfo(){return{active:this.clock.activeCount,capacity:this.voices.length,paused:this.clock.paused,jobs:this.clock.slots.filter(j=>j!==null).map(j=>({kind:j!.request.kind,age:j!.age}))};}
    private paint(index:number):void {
        const job=this.clock.slots[index];if(!job)return;
        const r=job.request,v=this.voices[index],s=sampleComboFx(r.kind,job.age),hu=r.kind==='hu',l=LAYOUT.combo[r.kind],o=r.origin??{x:360,y:792};
        const alpha=s.displayAlpha;
        v.root.setPosition(o.x-360+s.jolt,640-o.y,0);
        const opacity=(p:Piece,a:number):void=>{p.opacity.opacity=Math.round(a*255);};
        v.badge.node.setPosition(l.glyphOffset[0],-l.glyphOffset[1]+s.lift,0);v.badge.node.setScale(s.scale,s.scale,1);opacity(v.badge,alpha);
        for(const p of [v.back,v.front,v.blueBack,v.blueFront]){p.node.setScale(s.ringScale,s.ringScale,1);opacity(p,s.ringAlpha);}
        v.arrows.forEach((p,i)=>{
            opacity(p,s.arrowAlpha);const spread=1-Math.pow(1-Math.min(1,Math.max(0,(job.age-FX_CHOREOGRAPHY[r.kind].guide)/.12)),3);
            p.node.setScale((i===1?-1:1)*(.62+.38*spread),.84+.16*spread,1);
            const guideMove=Math.max(0,Math.min(1,(job.age-FX_CHOREOGRAPHY[r.kind].guide)/(FX_CHOREOGRAPHY[r.kind].contact-FX_CHOREOGRAPHY[r.kind].guide||1)));
            p.node.setPosition(r.kind==='chi'?-62+16*guideMove:(i===0?-78+10*guideMove:78-10*guideMove),r.kind==='chi'?-24+spread*8:-13,0);
        });
        if(r.kind==='chi'){
            // 中文注释：云先铺开，主字再轻弹；停留时仅次级云带轻流动，避免机械抖动。
            const t=Math.max(0,job.age-FX_CHOREOGRAPHY.chi.word),open=1-Math.pow(1-Math.min(1,t/.20),3),breath=Math.sin(t*4.5)*Math.min(1,t/.30);
            const drift=Math.sin(t*5)*5.5,leave=s.depart;
            v.curl.node.setPosition(-32*(1-open)+drift,90+10*open+breath*3.5+leave*8,0);
            v.curl.node.setScale((.68+.32*open)*(1+.035*breath),(.35+.65*open)*(1+.060*breath),1);v.curl.node.angle=-5*(1-open)+breath*.7;
            opacity(v.curl,alpha*.72);
            v.curlEcho.node.setPosition(10+Math.sin(t*6+1)*10,88+Math.cos(t*5+1)*5,0);v.curlEcho.node.setScale(.92+.07*open,.66+.24*open,1);v.curlEcho.node.angle=2+breath;
            opacity(v.curlEcho,Math.min(1,Math.max(0,(t-.06)/.14))*alpha*.18);
        }else if(r.kind==='peng'){const c=V6.titleCurls.peng,wave=Math.sin(job.age*5);v.curl.node.setPosition(c.offset[0]+wave*3,-c.offset[1]+s.lift*.3+wave*2,0);v.curl.node.setScale(s.scale*(1+.02*wave),s.scale,1);v.curl.node.angle=wave;opacity(v.curl,alpha*.8);}

        const dest=!hu&&r.counted?r.destination:undefined,depart=dest?s.depart:0,k=1+((r.kind==='kong'?33:40)/92-1)*depart;
        r.cards.forEach((_,i)=>{
            const ordered=r.kind==='chi'?r.cards.map((c,n)=>({rank:c.rank,n})).sort((a,b)=>a.rank-b.rank):r.cards.map((_,n)=>({n}));
            const slot=ordered.findIndex(c=>c.n===i),end=(slot-(r.cards.length-1)/2)*LAYOUT.tile.step;
            const x=l.startX[i]+(end-l.startX[i])*s.merge;
            const elapsed=job.age-FX_CHOREOGRAPHY[r.kind].contact;
            const rebound=elapsed>0&&elapsed<.13?Math.sin(Math.PI*elapsed/.13)*Math.exp(-elapsed*12):0;
            const direction=(r.kind==='kong'?i<2:i===0)?-1:1;
            const recoil=hu?0:direction*rebound*(r.kind==='chi'?4:7)*k;
            const arc=hu||s.merge>=1?0:Math.sin(Math.PI*s.merge)*(i===0?13:-4)*k;
            for(const node of [v.tiles[i].node,v.glows[i].node]){
                node.setPosition((dest?dest.x-o.x:0)*depart+x*k+recoil,(dest?o.y-dest.y:0)*depart-(hu?132:0)+(r.kind==='chi'?(i===0?-18:12)*(1-s.merge)*k:0)+arc,0);
                node.setScale(k*s.hitScaleX,k*s.hitScaleY,1);node.angle=-l.startRotation[i]*(1-s.merge);
            }
            v.tileOpacity[i].opacity=Math.round(s.cardAlpha*255);opacity(v.glows[i],s.cardAlpha*(.42+(r.kind==='chi'&&i===0&&job.age<.24?.12*Math.sin(Math.PI*job.age/.24):0)));
        });
        const starPositions=r.kind==='peng'?[[0,74]]:r.kind==='kong'?[[-222,-50],[201,38],[1,0]]:hu?[[-134,-124],[115,-122]]:[[123,-129]];
        v.stars.forEach((p,i)=>{p.node.active=i<starPositions.length;if(!p.node.active)return;
            const star=sampleFxStar(r.kind,job.age,i),drift=r.kind==='kong'?Math.sin(job.age*5+i)*5:0;
            this.frame(p,'spark',r.kind==='peng'?65:46);p.node.setPosition(starPositions[i][0]+drift,-starPositions[i][1]+Math.cos(job.age*4+i)*3,0);
            p.node.setScale(star.scale,star.scale,1);p.node.angle=star.rotation;opacity(p,star.alpha);
        });
        if(r.kind==='kong')for(const [p,i] of [[v.back,0],[v.front,0],[v.blueBack,1],[v.blueFront,1]] as const)p.node.angle=Math.sin(job.age*4)*(i?-1.8:1.2);
        if(hu){
            const h=LAYOUT.combo.hu,c=sampleHuCloud(job.age);
            v.cloud.node.setPosition(c.x,c.y,0);v.cloud.node.setScale(c.scale,c.scale,1);opacity(v.cloud,c.alpha*.82);
            v.cloudPuffs.forEach((p,i)=>{const puff=sampleHuCloud(job.age-i*.045),start=(i-1)*47;
                p.node.setPosition(start*(1-puff.rise)+Math.sin(puff.rise*Math.PI)*(i%2?20:-20),puff.y,0);
                p.node.setScale(.30+.60*puff.rise,.25+.70*puff.rise,1);p.node.angle=(1-puff.rise)*(i-1)*12;
                opacity(p,puff.alpha*(1-puff.rise*.75)*.55);
            });
            for(const [p,offset] of [[v.plate,h.fanPlate.offset],[v.text,h.fanText.offset]] as const){p.node.setPosition(offset[0],-offset[1],0);opacity(p,alpha);}
            v.rays.node.setPosition(0,150,0);const rayScale=.65+.55*Math.min(1,Math.max(0,(job.age-FX_CHOREOGRAPHY.hu.word)/.22));v.rays.node.setScale(rayScale,rayScale*1.15,1);v.rays.sprite.color=new Color(255,231,166,255);v.rays.node.angle=job.age*9;opacity(v.rays,Math.min(1,c.raysAlpha*1.6));
            v.rayEchoes.forEach((p,i)=>{p.node.setPosition((i-1)*24,190,0);p.node.setScale(.85+.05*Math.sin(job.age*4+i),rayScale,1);p.node.angle=(i-1)*24+Math.sin(job.age*3)*2;p.sprite.color=new Color(255,231,166,255);opacity(p,Math.min(1,c.raysAlpha*1.8));});
            v.halo.node.setPosition(0,-h.glyphOffset[1]+s.lift,0);v.halo.node.setScale(s.scale*(1+.02*Math.sin(job.age*6)),s.scale,1);opacity(v.halo,alpha*(.16+.04*Math.sin(job.age*7)));
            v.tail.node.setPosition(h.tail.offset[0],-h.tail.offset[1],0);v.tail.node.angle=13;opacity(v.tail,s.tailAlpha);
        }
        if(hu){
            const cards=r.huMelds?.flatMap((m,slot)=>m.cards.map((card,i)=>({card,slot,i,count:m.cards.length,source:m.source})))??[];
            v.orbitTiles.forEach((tile,i)=>{
                const c=cards[i];if(!c)return;const age=Math.max(0,job.age-FX_CHOREOGRAPHY.hu.cards);tile.node.active=job.age>=FX_CHOREOGRAPHY.hu.cards&&age<.95;
                const pull=Math.min(1,age/.35),turn=Math.max(0,Math.min(1,(age-.35)/.48));
                const angle=c.slot*Math.PI/2-Math.PI/2+turn*Math.PI*.85;
                const x=Math.cos(angle)*205+(c.i-(c.count-1)/2)*38;
                const y=40+Math.sin(angle)*140;
                tile.node.setPosition((c.source.x-o.x+(c.i-(c.count-1)/2)*38)*(1-pull)+x*pull,(o.y-c.source.y)*(1-pull)+y*pull,0);
                tile.node.setScale(1,1,1);tile.node.angle=Math.sin(turn*Math.PI)*8*(c.slot%2?1:-1);
                v.orbitOpacity[i].opacity=Math.round(Math.min(1,age/.09)*(1-Math.max(0,Math.min(1,(age-.80)/.15)))*(1-.65*Math.min(1,Math.max(0,(age-.64)/.10)))*255);
            });
        }
        v.petals.forEach((p,i)=>{
            p.node.active=hu||(r.kind==='chi'&&i<2);if(!p.node.active)return;
            const t=Math.max(0,job.age-FX_CHOREOGRAPHY[r.kind].word-i*.025),appear=1-Math.pow(1-Math.min(1,t/.07),3);
            this.frame(p,'petal',hu?(i===0?34:i===1?27:22):i===0?30:21);
            if(hu){const rise=sampleHuCloud(job.age).rise;
                p.node.setPosition(i===0?150+t*22:i===1?-136+t*12:148+t*15,i===0?130-t*30+Math.sin(t*5)*7:i===1?-108+rise*160-t*18:20+Math.sin(t*5+1)*7-t*22,0);
            }else p.node.setPosition((i===0?112:140)+t*(i===0?24:16),(i===0?144:120)+Math.sin(t*5+i)*7-t*16,0);
            p.node.angle=(i%2?-24:18)+t*(i%2?-30:24);p.node.setScale(.65+.35*appear,.65+.35*appear,1);
            opacity(p,Math.max(alpha,s.tailAlpha)*appear*(i===0?.85:.55));
        });

    }
    private makeVoice(i:number):Voice {
        const root=this.nodeAt(this.node,'Voice'+i,600,420);root.active=false;
        const rays=this.piece(root,'HuRays','hu_rays',420);
        const rayEchoes=Array.from({length:3},(_,j)=>this.piece(root,'HuRayEcho'+j,'spark',36,440));
        const back=this.piece(root,'OrbitBack','orbit_gold_back',524);
        const blueBack=this.piece(root,'BlueOrbitBack','orbit_blue_back',524);
        const cloudPuffs=Array.from({length:3},(_,j)=>this.piece(root,'HuRisingCloud'+j,'hu_cloud',110+j*30));
        const arrows=[this.piece(root,'GuideLeft','chi_guide',186),this.piece(root,'GuideRight','peng_guide',128)];
        const orbitTiles:MahjongUiTile[]=[],orbitOpacity:UIOpacity[]=[];
        for(let j=0;j<16;j++){
            const n=this.nodeAt(root,'HuMeldCard'+j,48,63),body=n.addComponent(Graphics),f=this.nodeAt(n,'Face',40,52),tile=n.addComponent(MahjongUiTile);tile.body=body;tile.face=f.addComponent(Sprite);n.active=false;orbitTiles.push(tile);orbitOpacity.push(n.addComponent(UIOpacity));
        }
        // 中文注释：所有光框先于所有牌，防止相邻牌的光框盖住牌面。
        const glows=Array.from({length:4},(_,j)=>this.piece(root,'TileGlow'+j,'tile_glow',140,168));
        const tiles:MahjongUiTile[]=[],tileOpacity:UIOpacity[]=[];
        for(let j=0;j<4;j++){
            const n=this.nodeAt(root,'EventTile'+j,92,120),body=n.addComponent(Graphics),faceNode=this.nodeAt(n,'Face',40,52),face=faceNode.addComponent(Sprite),tile=n.addComponent(MahjongUiTile);
            tile.body=body;tile.face=face;n.active=false;tiles.push(tile);tileOpacity.push(n.addComponent(UIOpacity));
        }
        const front=this.piece(root,'OrbitFront','orbit_gold_front',524),curl=this.piece(root,'TitleCurl','chi_curl',300),curlEcho=this.piece(root,'ChiCurlFlow','chi_curl',300),cloud=this.piece(root,'HuCloud','hu_cloud',338),halo=this.piece(root,'HuOuterGlow','glyph_hu',248),badge=this.piece(root,'Calligraphy','glyph_chi',196);
        cloud.node.setSiblingIndex(root.children.indexOf(orbitTiles[0].node));
        const blueFront=this.piece(root,'BlueOrbitFront','orbit_blue_front',524);blueFront.node.setSiblingIndex(root.children.indexOf(front.node)+1);
        const stars=Array.from({length:3},(_,j)=>this.piece(root,'Star'+j,'spark',51));
        const plate=this.piece(root,'FanPlate','fan_plate',230),text=this.piece(root,'FanText','fan_pinghu',136,59);
        const tail=this.piece(root,'HuTail','hu_tail',277);
        const petals=Array.from({length:3},(_,j)=>this.piece(root,'Petal'+j,'petal',42));
        return{root,back,blueBack,blueFront,arrows,glows,orbitTiles,orbitOpacity,tiles,tileOpacity,front,cloud,cloudPuffs,halo,badge,stars,rays,rayEchoes,curl,curlEcho,plate,text,tail,petals};
    }
    private nodeAt(parent:Node,name:string,w:number,h:number):Node{const n=new Node(name);n.layer=Layers.Enum.UI_2D;parent.addChild(n);n.addComponent(UITransform).setContentSize(w,h);return n;}
    private frame(p:Piece,key:FrameKey,w:number,h?:number):void{
        const f=this.frames.get(key)!;p.sprite.spriteFrame=f;
        p.node.getComponent(UITransform)!.setContentSize(w,h??w*f.originalSize.height/f.originalSize.width);
    }
    private piece(parent:Node,name:string,key:FrameKey,w:number,h?:number):Piece{const n=this.nodeAt(parent,name,w,h??w),sprite=n.addComponent(Sprite);sprite.sizeMode=Sprite.SizeMode.CUSTOM;const p={node:n,sprite,opacity:n.addComponent(UIOpacity)};this.frame(p,key,w,h);return p;}
}

import { isValid, _decorator, Component, Graphics, Label, Layers, Node, Sprite, SpriteAtlas, SpriteFrame, Texture2D, Color, UITransform, Rect, Size } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { cardKey, isZodiacSheep } from '../../Domain/CardTypes';
import type { Card } from '../../Domain/CardTypes';
import { specialTileDisplayName, specialTileFrameId } from '../../Domain/SpecialTileSkin';
import type { FlowerSkinSet } from '../../Domain/SpecialTileSkin';
import { MAHJONG_FACE_BOUNDS, MAHJONG_ALL_RECTS } from '../Table3D/MahjongVisualLayout';
import { face42UiSize, MAHJONG_CARD_ART_IDS } from '../Table3D/MahjongFaceLayout';
import type { MahjongFaceRect } from '../Table3D/MahjongFaceLayout';
const { ccclass, property, executeInEditMode } = _decorator;

/** 中文注释：每个页面共享38张牌面，不逐次点击加载；先解绑Sprite再销毁帧。 */
export class HudTileFaces {
    private readonly scope = new LifecycleScope();
    private readonly frames = new Map<string, SpriteFrame>();
    private completeAtlas?: SpriteAtlas;
    private specialTiles?: SpriteAtlas;
    private flowerSkin: FlowerSkinSet = 'flowers';
    constructor(textures: ReadonlyMap<string, Texture2D>, readonly atlasV2=false, readonly delivered42=false,
        rects?:ReadonlyMap<string,MahjongFaceRect>, completeAtlas?: SpriteAtlas, specialTiles?: SpriteAtlas) {
        try {
            if(completeAtlas)this.bindCompleteAtlas(completeAtlas);
            if(specialTiles)this.bindSpecialTiles(specialTiles);
            for (const [key, texture] of textures) {
                texture.addRef(); this.scope.add(() => texture.decRef());
                const frame = new SpriteFrame(); this.scope.add(() => { if (isValid(frame, true)) frame.destroy(); });
                const r=delivered42?rects?.get(key):atlasV2?(rects?.get(key)??MAHJONG_ALL_RECTS[key]):null;
                if(delivered42&&!r)throw new Error('Missing plist HUD frame: '+key);
                frame.reset(r?{texture,rect:new Rect(r.x,r.y,r.w,r.h),originalSize:new Size(r.w,r.h)}:{ texture }); this.frames.set(key, frame);
            }
        } catch (error) { throw this.scope.rollback(error); }
    }
    bindCompleteAtlas(atlas: SpriteAtlas): void {
        if(this.completeAtlas===atlas)return;
        this.scope.assertActive();
        if(this.completeAtlas)throw new Error('HUD tile atlas already bound');
        atlas.addRef();
        this.scope.add(()=>atlas.decRef());
        this.completeAtlas=atlas;
    }
    bindSpecialTiles(atlas: SpriteAtlas): void {
        this.setSpecialTiles(atlas);
    }
    /** 动态切换或清空远程特色牌图集（离桌释放显存时传 null，避免悬挂引用）。 */
    setSpecialTiles(atlas: SpriteAtlas | null): void {
        if (this.specialTiles === atlas) return;
        this.scope.assertActive();
        if (this.specialTiles) {
            this.specialTiles.decRef();
            this.specialTiles = undefined;
        }
        if (atlas) {
            atlas.addRef();
            this.specialTiles = atlas;
        }
    }
    setFlowerSkin(skin: FlowerSkinSet): void {
        this.flowerSkin = skin;
    }
    getFlowerSkin(): FlowerSkinSet {
        return this.flowerSkin;
    }
    specialFrame(card: Card): SpriteFrame | null {
        if (!this.specialTiles) return null;
        const frameId = specialTileFrameId(card, this.flowerSkin);
        if (!frameId) return null;
        return this.specialTiles.getSpriteFrame(frameId) ?? this.specialTiles.getSpriteFrame(frameId + '.png') ?? null;
    }
    fallbackSpecialGlyph(card: Card): string | null {
        if (isZodiacSheep(card)) return '羊';
        if (card.suit === 'hua' && this.flowerSkin !== 'flowers') {
            return specialTileDisplayName(card, this.flowerSkin);
        }
        return null;
    }
    get(key: string): SpriteFrame {
        const frame = this.frames.get(key) ?? (key === 'zodiac:1' ? this.frames.get('hua:1') : undefined);
        if (!this.scope.isActive || !frame) throw new Error('HUD tile face unavailable: ' + key);
        return frame;
    }
    completeFrame(key: string, width: number, height: number): SpriteFrame | null {
        if (!this.completeAtlas) return null;
        const artId = MAHJONG_CARD_ART_IDS[key];
        if (!artId) return null;
        const size = (width + 'x' + height).replace(/\./g, 'p');
        const name = size + '_' + artId;
        return this.completeAtlas.getSpriteFrame(name) ?? this.completeAtlas.getSpriteFrame(name + '.png') ?? null;
    }
    dispose(): void {
        if (this.specialTiles) {
            this.specialTiles.decRef();
            this.specialTiles = undefined;
        }
        this.frames.clear();
        this.scope.dispose();
    }
}

/** 中文注释：真正可编辑的原生UI牌：Graphics牌身和独立牌面Sprite，无摄像机/截图。 */
@ccclass('MahjongUiTile')
@executeInEditMode
export class MahjongUiTile extends Component {
    @property(Graphics) body: Graphics | null = null;
    @property(Sprite) face: Sprite | null = null;
    @property tileWidth = 86;
    @property tileHeight = 104;
    private drawn = '';
    private specialBadgeNode: Node | null = null;
    private specialBadgeLabel: Label | null = null;
    onLoad(): void { this.drawBody(); }
    private drawBody(festive = false): void {
        if (!this.body) return;
        const w = this.tileWidth, h = this.tileHeight, key = w + ':' + h + ':' + (festive ? 'z' : 'n');
        this.node.getComponent(UITransform)?.setContentSize(w, h);
        if (key === this.drawn) return;
        this.drawn = key;
        const g = this.body; g.clear();
        const rect = (x:number,y:number,width:number,height:number,r:number,c:Color):void => {
            g.fillColor=c; g.roundRect(x,y,width,height,r); g.fill();
        };
        rect(-w/2,-h/2,w,h,Math.min(9,w*.13),new Color(37,74,107,60));
        if (festive) {
            rect(-w/2,-h/2+2,w,h-4,Math.min(9,w*.13),new Color(193,52,40,255));
            rect(-w/2+1,-h/2+h*.09,w-2,h*.88,Math.min(8,w*.12),new Color(236,193,108,255));
            rect(-w/2+2,-h/2+h*.16,w-4,h*.81,Math.min(7,w*.11),new Color(255,244,225,255));
            return;
        }
        // 与桌面body_palette绿色色块一致，特效/底槽不再沿用旧蓝色牌背。
        rect(-w/2,-h/2+2,w,h-4,Math.min(9,w*.13),new Color(66,147,88,255));
        rect(-w/2+1,-h/2+h*.09,w-2,h*.88,Math.min(8,w*.12),new Color(216,216,207,255));
        rect(-w/2+1,-h/2+h*.16,w-2,h*.82,Math.min(8,w*.12),new Color(251,248,239,255));
        rect(-w/2+3,-h/2+h*.20,w-6,h*.75,Math.min(7,w*.11),new Color(255,253,247,255));
    }
    private hideSpecialBadge(): void {
        if (this.specialBadgeNode && isValid(this.specialBadgeNode, true)) this.specialBadgeNode.active = false;
    }
    private showSpecialBadge(text: string, width: number, height: number, fullCenter: boolean): void {
        if (!this.specialBadgeNode || !isValid(this.specialBadgeNode, true)) {
            const node = new Node('SpecialTileBadge');
            node.layer = Layers.Enum.UI_2D;
            this.node.addChild(node);
            node.addComponent(UITransform);
            const label = node.addComponent(Label);
            label.fontFamily = 'Arial';
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.overflow = Label.Overflow.SHRINK;
            label.enableWrapText = false;
            label.isBold = true;
            this.specialBadgeNode = node;
            this.specialBadgeLabel = label;
        }
        const label = this.specialBadgeLabel!;
        const fontSize = fullCenter ? Math.max(18, Math.round(width * 0.5)) : Math.max(12, Math.round(width * 0.28));
        label.fontSize = fontSize;
        label.lineHeight = Math.ceil(fontSize * 1.15);
        label.color = fullCenter ? new Color(196, 44, 34, 255) : new Color(172, 92, 24, 255);
        label.string = text;
        const sizeW = fullCenter ? width * 0.8 : Math.max(20, width * 0.42);
        const sizeH = fullCenter ? height * 0.72 : Math.max(18, height * 0.34);
        this.specialBadgeNode.getComponent(UITransform)!.setContentSize(sizeW, sizeH);
        this.specialBadgeNode.setPosition(fullCenter ? 0 : width * 0.24, fullCenter ? height * 0.05 : height * 0.26, 0);
        this.specialBadgeNode.active = true;
    }
    setCard(card: Card | null, faces: HudTileFaces, width=this.tileWidth, height=this.tileHeight):void {
        if (!this.node.isValid) return;
        if (!card) { this.clear(); return; }
        if (!this.body || !this.face) throw new Error('MahjongUiTile serialized bindings incomplete');
        const key=cardKey(card);
        this.tileWidth=width; this.tileHeight=height;
        const special = faces.specialFrame(card);
        if (special) {
            this.hideSpecialBadge();
            this.body.enabled = false;
            this.node.getComponent(UITransform)?.setContentSize(width, height);
            this.face.sizeMode = Sprite.SizeMode.CUSTOM;
            this.face.trim = false;
            this.face.spriteFrame = special;
            this.face.node.getComponent(UITransform)!.setContentSize(width, height);
            this.face.node.setPosition(0, 0, 0);
            this.face.node.active = this.node.active = true;
            return;
        }
        if (isZodiacSheep(card)) {
            this.body.enabled = true;
            this.node.active = true;
            this.drawBody(true);
            this.face.spriteFrame = null;
            this.face.node.active = false;
            this.showSpecialBadge('羊', width, height, true);
            return;
        }
        const fallbackBadge = faces.fallbackSpecialGlyph(card);
        const complete = faces.completeFrame(key, width, height);
        if (complete) {
            this.body.enabled = false;
            this.node.getComponent(UITransform)?.setContentSize(width, height);
            this.face.sizeMode = Sprite.SizeMode.CUSTOM;
            this.face.trim = false;
            this.face.spriteFrame = complete;
            this.face.node.getComponent(UITransform)!.setContentSize(width, height);
            this.face.node.setPosition(0, 0, 0);
            this.face.node.active = this.node.active = true;
            if (fallbackBadge) this.showSpecialBadge(fallbackBadge, width, height, false);
            else this.hideSpecialBadge();
            return;
        }
        this.body.enabled = true;
        this.node.active=true; this.drawBody(false);
        if (fallbackBadge) this.showSpecialBadge(fallbackBadge, width, height, false);
        else this.hideSpecialBadge();
        if(faces.delivered42){
            this.hideBodyForModel();
            this.face.node.active=true;this.face.spriteFrame=faces.get(key);this.face.sizeMode=Sprite.SizeMode.CUSTOM;
            const size=face42UiSize(width,height),transform=this.face.node.getComponent(UITransform)!;
            transform.setAnchorPoint(.5,.5);transform.setContentSize(size.width,size.height);
            this.face.node.setPosition(0,0,0);return;
        }
        if(faces.atlasV2){
            this.face.node.active=true;this.face.spriteFrame=faces.get(key);this.face.sizeMode=Sprite.SizeMode.CUSTOM;
            const w=Math.min(width*.86,height*.78*256/352);
            this.face.node.getComponent(UITransform)!.setContentSize(w,w*352/256);
            this.face.node.setPosition(0,height*.06,0);return;
        }
        const crop=MAHJONG_FACE_BOUNDS[key] ?? MAHJONG_FACE_BOUNDS['hua:1'];
        if (!crop) throw new Error('HUD face bounds missing: '+key);
        this.face.node.active=true; this.face.spriteFrame=faces.get(key); this.face.sizeMode=Sprite.SizeMode.CUSTOM;
        const glyphW=Math.min(width*.70,height*.68*crop.aspect),fullW=glyphW/crop.width,fullH=fullW*176/128;
        this.face.node.getComponent(UITransform)!.setContentSize(fullW,fullH);
        this.face.node.setPosition((.5-crop.u-crop.width/2)*fullW,
            height*.07+(crop.v+crop.height/2-.5)*fullH,0);
    }
    clear():void {
        // 中文注释：编辑器停播/场景退场可能已销毁子组件，不向失效Sprite写入属性。
        if (this.face && this.face.isValid !== false && this.face.node?.isValid !== false && this.face.node) this.face.spriteFrame=null;
        this.hideSpecialBadge();
        if (this.node?.isValid) this.node.active=false;
    }
    /** 中文注释：缓存模型接管外观后使原生牌身失效；下次回退必须重画，不能沿用空Graphics。 */
    hideBodyForModel():void { this.body?.clear(); this.drawn=''; }
}

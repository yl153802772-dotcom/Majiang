import { isValid, Node, Prefab, instantiate, Camera, RenderTexture, Texture2D, Color, SpriteAtlas, SpriteFrame, Rect, Size, director, Director } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { ResManager } from '../../../Framework/Core/ResManager';
import { MahjongModels } from '../Table3D/MahjongModels';
import type { MahjongArt } from '../Table3D/MahjongModels';
import { ALL_CARDS } from '../../Domain/CardTypes';
import type { FlowerSkinSet } from '../../Domain/SpecialTileSkin';
import { HudTileFaces } from './MahjongUiTile';
import { MahjongComboFx } from './MahjongComboFx';
import { MahjongFxEventBridge } from './MahjongFxEventBridge';
/** 中文注释：场景级一次挂载；失败/迟到回滚，关闭先清效果再释放牌面与Prefab句柄。 */
export async function mountMahjongComboFx(parent: Node, art: MahjongArt, owner: LifecycleScope) {
    const scope = owner.child();
    try {
        const handle = await ResManager.Instance.acquire('Prefabs/MahjongComboFx', Prefab,
            { bundle: 'game-vfx', scope, timeoutMs: 15000, evictWhenUnused: true });
        if (!scope.isActive || !parent.isValid) throw new Error('[COMBO-FX] Mount owner closed');
        const faces = new HudTileFaces(art.faces, !!art.variants,
            art.uiStyle !== 'legacy38' && art.faceStyle === 'delivered42', art.faceRects, art.uiCards, art.specialTiles);
        scope.add(() => faces.dispose());
        // 当前美术直接取与底槽共用的完整2D图集，后景、前景和文字继续在各自的动画层。
        const rendered = art.uiCards || art.uiStyle === 'legacy38' || art.faceStyle === 'delivered42'
            ? new Map<string, SpriteFrame>() : await renderModelCards(parent, art, scope);
        if(!scope.isActive||!parent.isValid)throw new Error('[COMBO-FX] Model owner closed');
        const node = instantiate(handle.value);
        const fx = node.getComponent(MahjongComboFx);
        scope.add(() => { if(fx?.isValid!==false)fx?.cancelAll(); if (isValid(node, true)) { node.active = false; node.removeFromParent(); node.destroy(); } });
        if (!fx) throw new Error('[COMBO-FX] Prefab controller missing');
        parent.addChild(node); fx.bindFaces(faces);fx.bindRenderedCards(rendered);
        const bridge = new MahjongFxEventBridge(fx);
        scope.add(() => bridge.dispose());
        const setSpecialTiles = (atlas: SpriteAtlas | null, flowerSkin: FlowerSkinSet): void => {
            if (!scope.isActive) return;
            if (!atlas && fx.isValid !== false) fx.cancelAll();
            faces.setSpecialTiles(atlas);
            faces.setFlowerSkin(flowerSkin);
        };
        const setTileBackSkin = (tileBackId: string | null): void => {
            if (!scope.isActive) return;
            faces.setTileBackSkin(tileBackId);
        };
        return { fx, bridge, node, setSpecialTiles, setTileBackSkin, dispose: (): void => scope.dispose() };
    } catch (error) { throw scope.rollback(error); }
}

/** 中文注释：真实3D模型只烘焙一次，读回普通纹理后销毁临时相机与RT。
 * 部分小游戏后端会在相机关停后丢失RT内容；读回失败则用原生UI牌面，绝不显示空牌。 */
async function renderModelCards(parent:Node,art:MahjongArt,scope:LifecycleScope):Promise<ReadonlyMap<string,SpriteFrame>> {
    const modelScope=new LifecycleScope();scope.add(()=>modelScope.dispose());
    const models=new MahjongModels(art);modelScope.add(()=>models.dispose());
    const root=new Node('FxModelBake');parent.scene.addChild(root);
    modelScope.add(()=>{if(isValid(root, true)){root.active=false;root.destroy();}});
    const target=new RenderTexture();
    let texture:Texture2D|null=null;
    const frames=new Map<string,SpriteFrame>();
    scope.add(()=>{const release=():void=>{frames.forEach(f=>{if(isValid(f,true))f.destroy();});frames.clear();if(texture&&isValid(texture,true))texture.destroy();if(isValid(target,true))target.destroy();};if(director.getScene())director.once(Director.EVENT_END_FRAME,release);else release();});
    target.reset({width:1024,height:1024});
    const layer=1<<20,cellW=128,cellH=192;
    const cameraNode=new Node('FxBakeCamera');root.addChild(cameraNode);cameraNode.setPosition(0,0,1000);
    const camera=cameraNode.addComponent(Camera);camera.projection=Camera.ProjectionType.ORTHO;camera.orthoHeight=512;camera.near=.01;camera.far=2000;
    camera.clearFlags=Camera.ClearFlag.SOLID_COLOR;camera.clearColor=new Color(0,0,0,0);camera.visibility=layer;camera.priority=5;camera.targetTexture=target;
    const assignLayer=(n:Node):void=>{n.layer=layer;for(const c of n.children)assignLayer(c);};
    ALL_CARDS.forEach((card,index)=>{
        const col=index%8,row=Math.floor(index/8),tile=models.createCard(root,card);
        // 上表面向镜头倾斜，蓝底与圆角厚度保留；视角一致，字面不逐牌压暗。
        const wrapper=new Node('FxPortrait'+index);root.addChild(wrapper);tile.root.parent=wrapper;
        wrapper.setPosition(-512+col*cellW+cellW/2,512-row*cellH-cellH/2,0);wrapper.setRotationFromEuler(-25,0,0);
        tile.root.setScale(3200,3200,3200);tile.edgeNode.active=false;tile.shadowNode.active=false;assignLayer(wrapper);
    });
    await new Promise<void>(resolve=>{
        let remaining=3,closed=false;
        const finish=():void=>{if(closed)return;closed=true;director.off(Director.EVENT_AFTER_DRAW,onDraw);resolve();};
        const onDraw=():void=>{if(--remaining<=0)finish();};
        director.on(Director.EVENT_AFTER_DRAW,onDraw);scope.add(finish);
    });
    if(scope.isActive){
        try {
            const pixels=target.readPixels();
            if(!pixels||pixels.length!==1024*1024*4)throw new Error('render target readback unavailable');
            // 中文注释：每一格至少有可见牌身；缺任一格即退回原生牌，避免透明模型遮掉底牌。
            for(let index=0;index<ALL_CARDS.length;index++){
                const col=index%8,row=Math.floor(index/8);let visible=0;
                for(let y=1024-(row+1)*cellH+32;y<1024-row*cellH-32;y+=8)
                    for(let x=col*cellW+24;x<col*cellW+cellW-24;x+=8)
                        if(pixels[(y*1024+x)*4+3]>32)visible++;
                if(visible<20)throw new Error('blank model card '+index);
            }
            texture=new Texture2D();texture.reset({width:1024,height:1024});
            // Cocos的RenderTexture Sprite会按屏幕原点翻转UV；普通纹理需烘焙相同方向。
            const upright=new Uint8Array(pixels.length),stride=1024*4;
            for(let y=0;y<1024;y++)upright.set(pixels.subarray(y*stride,(y+1)*stride),(1023-y)*stride);
            texture.uploadData(upright);
            ALL_CARDS.forEach((card,index)=>{
                const frame=new SpriteFrame(),col=index%8,row=Math.floor(index/8);
                frame.reset({texture:texture!,rect:new Rect(col*cellW,row*cellH,cellW,cellH),originalSize:new Size(cellW,cellH)});
                frame.packable=false;frames.set(card.suit+':'+card.rank,frame);
            });
        }catch(error){console.warn('[COMBO-FX] Model cache unavailable; using native tile faces',error);}
        camera.enabled=false;camera.targetTexture=null;
    }
    modelScope.dispose();
    return frames;
}

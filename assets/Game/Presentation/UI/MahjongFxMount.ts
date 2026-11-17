import { isValid, Node, Prefab, instantiate, Camera, RenderTexture, Color, SpriteFrame, Rect, Size, director, Director } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { ResManager } from '../../../Framework/Core/ResManager';
import { MahjongModels } from '../Table3D/MahjongModels';
import type { MahjongArt } from '../Table3D/MahjongModels';
import { SUITS, RANKS } from '../../Domain/CardTypes';
import { HudTileFaces } from './MahjongUiTile';
import { MahjongComboFx } from './MahjongComboFx';
import { MahjongFxEventBridge } from './MahjongFxEventBridge';
/** 中文注释：场景级一次挂载；失败/迟到回滚，关闭先清效果再释放牌面与Prefab句柄。 */
export async function mountMahjongComboFx(parent: Node, art: MahjongArt, owner: LifecycleScope) {
    const scope = new LifecycleScope();
    owner.add(() => scope.dispose());
    try {
        const handle = await ResManager.Instance.acquire('Prefabs/MahjongComboFx', Prefab,
            { bundle: 'game-vfx', scope, timeoutMs: 15000 });
        if (!scope.isActive || !parent.isValid) throw new Error('[COMBO-FX] Mount owner closed');
        const faces = new HudTileFaces(art.faces, !!art.variants);
        scope.add(() => faces.dispose());
        const rendered=await renderModelCards(parent,art,scope);
        if(!scope.isActive||!parent.isValid)throw new Error('[COMBO-FX] Model owner closed');
        const node = instantiate(handle.value);
        const fx = node.getComponent(MahjongComboFx);
        scope.add(() => { if(fx?.isValid!==false)fx?.cancelAll(); if (isValid(node, true)) { node.active = false; node.removeFromParent(); node.destroy(); } });
        if (!fx) throw new Error('[COMBO-FX] Prefab controller missing');
        parent.addChild(node); fx.bindFaces(faces);fx.bindRenderedCards(rendered);
        const bridge = new MahjongFxEventBridge(fx);
        scope.add(() => bridge.dispose());
        return { fx, bridge, node, dispose: (): void => scope.dispose() };
    } catch (error) { throw scope.rollback(error); }
}

/** 中文注释：真实3D模型在场景加载时一次渲染为27张缓存，播放只变换Sprite。
 * 固定4MiB RT，不为每次动效添加相机/模型/光源；临时相机渲染后关闭并销毁。 */
async function renderModelCards(parent:Node,art:MahjongArt,scope:LifecycleScope):Promise<ReadonlyMap<string,SpriteFrame>> {
    const modelScope=new LifecycleScope();scope.add(()=>modelScope.dispose());
    const models=new MahjongModels(art);modelScope.add(()=>models.dispose());
    const root=new Node('FxModelBake');parent.scene.addChild(root);
    modelScope.add(()=>{if(isValid(root, true)){root.active=false;root.destroy();}});
    const texture=new RenderTexture();
    const frames=new Map<string,SpriteFrame>();
    scope.add(()=>{const release=():void=>{frames.forEach(f=>{if(isValid(f,true))f.destroy();});frames.clear();if(isValid(texture,true))texture.destroy();};if(director.getScene())director.once(Director.EVENT_END_FRAME,release);else release();});
    texture.reset({width:1024,height:1024});
    const layer=1<<20,cellW=128,cellH=192;
    const cameraNode=new Node('FxBakeCamera');root.addChild(cameraNode);cameraNode.setPosition(0,0,1000);
    const camera=cameraNode.addComponent(Camera);camera.projection=Camera.ProjectionType.ORTHO;camera.orthoHeight=512;camera.near=.01;camera.far=2000;
    camera.clearFlags=Camera.ClearFlag.SOLID_COLOR;camera.clearColor=new Color(0,0,0,0);camera.visibility=layer;camera.priority=5;camera.targetTexture=texture;
    const assignLayer=(n:Node):void=>{n.layer=layer;for(const c of n.children)assignLayer(c);};
    SUITS.flatMap(suit=>RANKS.map(rank=>({suit,rank}))).forEach((card,index)=>{
        const col=index%8,row=Math.floor(index/8),tile=models.createCard(root,card);
        // 上表面向镜头倾斜，蓝底与圆角厚度保留；视角一致，字面不逐牌压暗。
        const wrapper=new Node('FxPortrait'+index);root.addChild(wrapper);tile.root.parent=wrapper;
        wrapper.setPosition(-512+col*cellW+cellW/2,512-row*cellH-cellH/2,0);wrapper.setRotationFromEuler(-25,0,0);
        tile.root.setScale(3200,3200,3200);tile.edgeNode.active=false;tile.shadowNode.active=false;assignLayer(wrapper);
        const frame=new SpriteFrame();frames.set(card.suit+':'+card.rank,frame);frame.reset({texture,rect:new Rect(col*cellW,row*cellH,cellW,cellH),originalSize:new Size(cellW,cellH)});frame.flipUVY=false;frame.packable=false;
    });
    await new Promise<void>(resolve=>{
        let remaining=3,closed=false;
        const finish=():void=>{if(closed)return;closed=true;director.off(Director.EVENT_AFTER_DRAW,onDraw);resolve();};
        const onDraw=():void=>{if(--remaining<=0)finish();};
        director.on(Director.EVENT_AFTER_DRAW,onDraw);scope.add(finish);
    });
    if(scope.isActive){camera.enabled=false;camera.targetTexture=null;}modelScope.dispose();
    return frames;
}

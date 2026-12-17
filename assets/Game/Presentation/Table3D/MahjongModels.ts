import { isValid, Color, Material, Mesh, MeshRenderer, Node, Prefab, Texture2D, SpriteAtlas, gfx, instantiate, primitives, utils, Vec3, Vec4, sys } from 'cc';
import { ResManager } from '../../../Framework/Core/ResManager';
import { SubpackageLoader } from '../../../Framework/Core/Platform/SubpackageLoader';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { cardKey, RANKS, NUMBERED_SUITS, ALL_CARDS, SPECIAL_CARDS } from '../../Domain/CardTypes';
import type { Card } from '../../Domain/CardTypes';
import { JOINED_FACE_OFFSET } from '../../Domain/MahjongGeometry';
import { COLORS } from '../../Config/PresentationConfig';
import { MAHJONG_MODEL, MAHJONG_FACE_BOUNDS, MAHJONG_ALL_RECTS, neutralFrontUV } from './MahjongVisualLayout';
import { MAHJONG_CARD_ART_IDS, MAHJONG_ART42_RECTS, face42Geometry } from './MahjongFaceLayout';
import type { MahjongFaceRect } from './MahjongFaceLayout';

const USE_LOW_SHELL_AB = true;
export interface MahjongArt {
    readonly variants?: ReadonlyMap<string, Prefab>;
    readonly bamboo9: Prefab;
    readonly white: Prefab;
    readonly faces: ReadonlyMap<string, Texture2D>;
    readonly atlasHeight?: number;
    readonly glyphTexture?: Texture2D;
    readonly faceStyle?: 'delivered42'|'legacy38';
    /** 桌面3D、底槽、凑副和特效共用同一图集及牌值矩形，不能混用不同画法。 */
    readonly uiStyle?: 'legacy38';
    readonly faceRects?: ReadonlyMap<string,MahjongFaceRect>;
    readonly glyphRects?: ReadonlyMap<string,MahjongFaceRect>;
    /** 底槽、凑副及吃碰杠胡共享的完整平面牌图。 */
    readonly uiCards?: SpriteAtlas;
    readonly lowShell?: Mesh;
}

/** 共用圆角阴影网格。保留柔边的三圈透明度及轴线和拐角采样。 */
function contactShadowGeometry(){
    const positions:number[]=[],colors:number[]=[],indices:number[]=[];
    const rings=[[0.56,0],[0.50,0.16],[0.43,0.27]];
    const angles = [0, 15, 45, 75, 90, 105, 135, 165, 180, 195, 225, 255, 270, 285, 315, 345];
    const segments = angles.length;
    for(const [radius,alpha] of rings)for(const degrees of angles){
        const angle=degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
        positions.push(Math.sign(c)*Math.pow(Math.abs(c),0.35)*radius,Math.sign(s)*Math.pow(Math.abs(s),0.35)*radius,0);
        colors.push(0.12,0.20,0.30,alpha);
    }
    for(let ring=0;ring<rings.length-1;ring++)for(let i=0;i<segments;i++){
        const a=ring*segments+i,b=ring*segments+(i+1)%segments,c=a+segments,d=b+segments;
        indices.push(a,b,c,b,d,c);
    }
    const center=positions.length/3;positions.push(0,0,0);colors.push(0.12,0.20,0.30,0.28);
    for(let i=0;i<segments;i++)indices.push(center,(rings.length-1)*segments+i,(rings.length-1)*segments+(i+1)%segments);
    return{positions,colors,indices};
}

/** 读取plist导入结果；换肤可重排图集，但保留语义帧名、完整画布与中心锚点。 */
function readFaceAtlas(atlas:SpriteAtlas,legacy=false) {
    const byId=new Map<string,MahjongFaceRect>();let texture:Texture2D|undefined;
    const width=legacy?256:128,height=legacy?352:160;
    for(const id of legacy?Object.values(MAHJONG_CARD_ART_IDS):Object.keys(MAHJONG_ART42_RECTS)){
        const frame=atlas.getSpriteFrame(id)??atlas.getSpriteFrame(id+'.png');
        if(!frame||frame.rotated||frame.rect.width!==width||frame.rect.height!==height||
            frame.originalSize.width!==width||frame.originalSize.height!==height||frame.offset.x!==0||frame.offset.y!==0)
            throw new Error('Mahjong skin requires centered untrimmed '+width+'x'+height+' frame: '+id);
        const t=frame.texture,r=frame.rect;
        if(!(t instanceof Texture2D)||r.x<0||r.y<0||r.x+r.width>t.width||r.y+r.height>t.height||texture&&texture!==t)
            throw new Error('Mahjong skin texture mismatch: '+id);
        texture=t;byId.set(id,{x:r.x,y:r.y,w:r.width,h:r.height});
    }
    const rects=new Map<string,MahjongFaceRect>();
    for(const key of Object.keys(MAHJONG_CARD_ART_IDS))rects.set(key,byId.get(MAHJONG_CARD_ART_IDS[key])!);
    return {texture:texture!,rects};
}

/** 中文注释：资源模块就绪后统一加载；失败/迟到由现有scope取消，不能悄悄退回占位图。 */
export async function loadMahjongArt(scope: LifecycleScope): Promise<MahjongArt> {
    // 微信本地原生贴图必须等分包下载完成；仅加载 Bundle 清单时模拟器可能尚未挂载 native 目录。
    if (sys.platform === sys.Platform.WECHAT_GAME) {
        const loader = new SubpackageLoader();
        scope.add(() => loader.dispose());
        await loader.load('game-3d', { scope, timeoutMs: 30000 });
    }
    const descriptors = NUMBERED_SUITS.flatMap(suit => RANKS.map(rank => ({ suit, rank })));
    const names: Readonly<Record<string,string>> = {wan:'characters',tong:'dots',tiao:'bamboo'};
    const [variants, white, atlas, uiCards] = await Promise.all([
        Promise.all(descriptors.map(async card=>{
            const h=await ResManager.Instance.acquire('prefabs/'+names[card.suit]+'_'+card.rank,Prefab,{bundle:'game-3d',scope,timeoutMs:15000});
            return [cardKey(card),h.value] as const;
        })),
        ResManager.Instance.acquire('prefabs/white',Prefab,{bundle:'game-3d',scope,timeoutMs:15000}),
        ResManager.Instance.acquire('textures/atlases/legacy_faces',SpriteAtlas,{bundle:'game-3d',scope,timeoutMs:15000}),
        ResManager.Instance.acquire('textures/atlases/ui_cards',SpriteAtlas,{bundle:'game-3d',scope,timeoutMs:15000}),
    ]);

    let lowShell: Mesh | undefined;
    if (USE_LOW_SHELL_AB) {
        const h = await ResManager.Instance.acquire('prefabs/shell_low', Prefab, {
            bundle: 'game-3d', scope, timeoutMs: 15000,
        });
        lowShell = h.value.data.getComponentInChildren(MeshRenderer)?.mesh ?? undefined;
        if (!lowShell) throw new Error('shell_low Prefab 缺少 Mesh');
    }

    const faceAtlas=readFaceAtlas(atlas.value,true);
    const completeFrames = uiCards.value.getSpriteFrames().filter(frame => frame !== null);
    const completeTexture = completeFrames[0]?.texture;
    if (!completeTexture || completeFrames.length !== ALL_CARDS.length * 5 ||
        completeFrames.some(frame => frame.texture !== completeTexture || frame.rotated))
        throw new Error('UI cards require one centered, unrotated atlas');
    completeFrames.forEach(frame => { frame.packable = false; });
    const models=new Map(variants);
    for(const card of SPECIAL_CARDS)models.set(cardKey(card),white.value);
    return {lowShell,variants:models,bamboo9:models.get('tiao:9')!,white:white.value,atlasHeight:faceAtlas.texture.height,uiStyle:'legacy38',faceRects:faceAtlas.rects,glyphRects:faceAtlas.rects,uiCards:uiCards.value,
        glyphTexture:faceAtlas.texture,faceStyle:'legacy38',faces:new Map(ALL_CARDS.map(c=>[cardKey(c),faceAtlas.texture]))};
}

/** 共用模型/材质由场景owner持有；节点移除后帧末释放，资源句柄提前关闭也不会悬空。 */
export class MahjongModels {
    // 中文注释：统计本场景持有/释放次数（含借用共享资产），不是引擎GPU新建次数。
    private static stats = { liveMeshes: 0, liveMaterials: 0, createdMeshes: 0, createdMaterials: 0, releasedMeshes: 0, releasedMaterials: 0 };
    static counts(): Readonly<typeof MahjongModels.stats> { return { ...this.stats }; }
    readonly sourceMesh: Mesh;
    readonly neutralMesh: Mesh;
    readonly glyphMesh: Mesh;
    private uniformBodyMesh:Mesh|null=null;
    readonly blankFrontMesh:Mesh|null=null;
    private uniformFaceMaterial:Material|null=null;
    readonly shadowMesh:Mesh;
    readonly shadowMaterial:Material;
    readonly normalMaterial: Material;
    readonly dimMaterial: Material;
    readonly edgeMaterial: Material;
    readonly hintMaterial: Material;
    private readonly hintColor = new Color(98, 212, 255, 0);
    private readonly faceMaterials = new Map<string, Material>();
    private readonly variantMeshes = new Map<string,Mesh>();
    private readonly edges = new Map<string, Material>();
    private readonly lifetime = new LifecycleScope();

    constructor(readonly art: MahjongArt) {
        try {
            // 独立retain原Prefab及纹理，直到实例销毁后的帧末；不克隆源材质/网格到每张牌。
            for (const asset of Array.from(new Set([art.bamboo9, art.white, ...Array.from(art.variants?.values()??[]), ...Array.from(art.faces.values()), ...(art.glyphTexture?[art.glyphTexture]:[])]))) {
                const before = asset.refCount;
                try { asset.addRef(); } catch (error) { if (asset.refCount > before) asset.decRef(); throw error; }
                this.lifetime.add(() => asset.decRef());
            }
            const renderer = art.bamboo9.data.getComponentInChildren(MeshRenderer);
            const mesh = renderer?.mesh, material = renderer?.getSharedMaterial(0);
            if (!mesh || !material) throw new Error('Mahjong prefab mesh/material missing');
            this.sourceMesh = this.trackMesh(mesh, false);
            // 中文注释：单牌和联牌共用瓷质牌壳，圆角反射主光，透明牌字独立保色。
            this.normalMaterial = this.trackMaterial(new Material());this.normalMaterial.copy(material,{defines:{USE_INSTANCING:true,USE_PBR_MAP:false,USE_EMISSIVE_MAP:false}});
            this.normalMaterial.setProperty('albedoScale',new Vec3(1,1,1));
            this.normalMaterial.setProperty('emissive',new Color(0,0,0,255));
            this.normalMaterial.setProperty('metallic',0);
            this.normalMaterial.setProperty('occlusion',1);
            this.normalMaterial.setProperty('roughness',0.34);
            this.normalMaterial.setProperty('specularIntensity',1);
            const positions = mesh.readAttribute(0, gfx.AttributeName.ATTR_POSITION);
            const normals = mesh.readAttribute(0, gfx.AttributeName.ATTR_NORMAL);
            const uv = mesh.readAttribute(0, gfx.AttributeName.ATTR_TEX_COORD);
            const indices = mesh.readIndices(0);
            if (!positions || !normals || !uv || !indices) throw new Error('Mahjong mesh must retain readable geometry');
            this.neutralMesh = art.variants ? this.trackMesh(art.white.data.getComponentInChildren(MeshRenderer)!.mesh!,false) : this.trackMesh(utils.MeshUtils.createMesh({ positions: Array.from(positions), normals: Array.from(normals),
                uvs: neutralFrontUV(uv), indices: Array.from(indices) }));
            if(art.variants){
                this.uniformBodyMesh = this.paletteShell(art.lowShell ?? mesh);
                this.blankFrontMesh=this.splitSurface(this.neutralMesh,true);
                this.uniformFaceMaterial=this.trackMaterial(new Material());
                this.uniformFaceMaterial.initialize({effectName:'builtin-unlit',defines:{USE_TEXTURE:true,USE_ALPHA_TEST:true,USE_INSTANCING:true}});
                this.uniformFaceMaterial.setProperty('mainTexture',art.glyphTexture??art.faces.values().next().value!);
                this.uniformFaceMaterial.setProperty('mainColor',new Color(255,255,255,255));
                this.uniformFaceMaterial.setProperty('alphaThreshold',.05);
            }
            this.glyphMesh = this.trackMesh(utils.MeshUtils.createMesh(primitives.quad()));
            this.shadowMesh=this.trackMesh(utils.MeshUtils.createMesh(contactShadowGeometry()));
            this.shadowMaterial=this.trackMaterial(new Material());
            this.shadowMaterial.initialize({effectName:'builtin-unlit',technique:1,defines:{USE_VERTEX_COLOR:true,USE_INSTANCING:true}});
            const dim = this.trackMaterial(new Material()); dim.copy(this.normalMaterial);
            dim.setProperty('mainColor', new Color(225,232,240,255)); this.dimMaterial = dim;
            for (const [kind, hex] of [['selectable', COLORS.selectableOutline], ['tenpai-match', COLORS.tenpaiMatchOutline],
                ['winning-pair', COLORS.winningPairOutline]] as const) {
                const edge = this.trackMaterial(new Material()); edge.initialize({ effectName: 'builtin-unlit',defines:{USE_INSTANCING:true} });
                edge.setProperty('mainColor', new Color().fromHEX(hex)); this.edges.set(kind, edge);
            }
            this.edgeMaterial = this.edges.get('selectable')!;
            // 单面、深度测试的透明提示。不能再用放大的不透明封闭牌壳作高亮。
            this.hintMaterial = this.trackMaterial(new Material());
            this.hintMaterial.initialize({effectName:'builtin-unlit',technique:1,defines:{USE_INSTANCING:true}});
            this.hintMaterial.setProperty('mainColor', this.hintColor);
            for(const [key,prefab] of Array.from(art.variants??[])){
                const mesh=prefab.data.getComponentInChildren(MeshRenderer)?.mesh;
                if(!mesh)throw new Error("V2 mesh missing: "+key);
                this.trackMesh(mesh,false);this.variantMeshes.set(key,this.alphaFace(mesh,key));
            }
            for (const [key, texture] of art.variants?[]:Array.from(art.faces)) {
                const face = this.trackMaterial(new Material());
                face.initialize({ effectName: 'builtin-unlit', defines: { USE_TEXTURE: true, USE_ALPHA_TEST: true,USE_INSTANCING:true } });
                face.setProperty('mainTexture', texture); face.setProperty('alphaThreshold', 0.15);
                const bounds = MAHJONG_FACE_BOUNDS[key];
                if (!bounds) throw new Error('Missing face bounds: ' + key);
                face.setProperty('tilingOffset', new Vec4(bounds.width, -bounds.height, bounds.u, bounds.v + bounds.height));
                this.faceMaterials.set(key, face);
            }
        } catch (error) { throw this.lifetime.rollback(error); }
    }

    /** 单独提取真正的平整牌面；牌身/倒角继续PBR，字面强度不再受光照与选择状态影响。 */
    private splitSurface(mesh:Mesh,front:boolean):Mesh {
        const p=mesh.readAttribute(0,gfx.AttributeName.ATTR_POSITION),n=mesh.readAttribute(0,gfx.AttributeName.ATTR_NORMAL),uv=mesh.readAttribute(0,gfx.AttributeName.ATTR_TEX_COORD),indices=mesh.readIndices(0);
        if(!p||!n||!uv||!indices)throw new Error('Mahjong face geometry unavailable');
        const selected:number[]=[];
        for(let i=0;i<indices.length;i+=3){const a=indices[i],b=indices[i+1],c=indices[i+2],top=p[a*3+1]>.01199&&p[b*3+1]>.01199&&p[c*3+1]>.01199;
            if(top===front)selected.push(a,b,c);
        }
        if(!selected.length)throw new Error('Mahjong front/body surface missing');
        return this.trackMesh(utils.MeshUtils.createMesh({positions:Array.from(p),normals:Array.from(n),uvs:Array.from(uv),indices:selected}));
    }

    /** 中文注释：封闭牌壳全部受光照；小色板取代随Prefab加载的2K不透明字面图集。 */
    private paletteShell(mesh:Mesh):Mesh {
        const p=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_POSITION)!),n=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_NORMAL)!),indices=Array.from(mesh.readIndices(0)!),uv:number[]=[];
        for(let i=0;i<p.length;i+=3)uv.push(p[i+1]<.003?.75:.25,.5);
        return this.trackMesh(utils.MeshUtils.createMesh({positions:p,normals:n,uvs:uv,indices}));
    }
    /** 透明字面贴在不透明牌壳上；所有牌同一共享unlit字面材质，不逐牌调色。 */
    private alphaFace(mesh:Mesh,key:string):Mesh {
        if(this.art.faceStyle==='delivered42')return this.trackMesh(utils.MeshUtils.createMesh(face42Geometry(key,this.art.glyphRects,this.art.glyphTexture!.width,this.art.glyphTexture!.height)));
        const p=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_POSITION)!),n=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_NORMAL)!),all=Array.from(mesh.readIndices(0)!),indices:number[]=[],uv:number[]=[],r=this.art.glyphRects?.get(key)??MAHJONG_ALL_RECTS[key];
        for(let i=0;i<all.length;i+=3)if(all.slice(i,i+3).every(j=>p[j*3+1]>.01199))indices.push(all[i],all[i+1],all[i+2]);
        for(let i=0;i<p.length;i+=3){uv.push((r.x+(p[i]/.028+.5)*r.w)/(this.art.glyphTexture?.width??2048),(r.y+(p[i+2]/.038+.5)*r.h)/(this.art.glyphTexture?.height??this.art.atlasHeight??1536));p[i+1]+=.00003;}
        return this.trackMesh(utils.MeshUtils.createMesh({positions:p,normals:n,uvs:uv,indices}));
    }

    private trackMesh(mesh: Mesh, owned = true): Mesh {
        MahjongModels.stats.liveMeshes++; MahjongModels.stats.createdMeshes++;
        this.lifetime.add(() => { if (owned && isValid(mesh,true)) mesh.destroy(); MahjongModels.stats.liveMeshes--; MahjongModels.stats.releasedMeshes++; });
        return mesh;
    }
    private trackMaterial(material: Material, owned = true): Material {
        MahjongModels.stats.liveMaterials++; MahjongModels.stats.createdMaterials++;
        this.lifetime.add(() => { if (owned && isValid(material,true)) material.destroy(); MahjongModels.stats.liveMaterials--; MahjongModels.stats.releasedMaterials++; });
        return material;
    }

    private joinedBody:Mesh|null=null;
    private joinedBlank:Mesh|null=null;
    /** 中文注释：从单牌壳连续拓宽中段，保留外圆角；不是两个独立牌体合并，整块只有一个封闭外壳。 */
    private widen(mesh:Mesh):Mesh{
        const p=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_POSITION)!),n=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_NORMAL)!),uv=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_TEX_COORD)!),indices=Array.from(mesh.readIndices(0)!);
        for(let i=0;i<p.length;i+=3)p[i]+=Math.sign(p[i])*JOINED_FACE_OFFSET;
        return this.trackMesh(utils.MeshUtils.createMesh({positions:p,normals:n,uvs:uv,indices}));
    }
    createJoined(parent:Node,cards:readonly Card[]){
        if(!this.uniformBodyMesh||!this.blankFrontMesh||!this.uniformFaceMaterial||cards.length!==2)throw Error('Joined model needs V2 faces');
        if(!this.joinedBody){this.joinedBody=this.widen(this.uniformBodyMesh);this.joinedBlank=this.widen(this.blankFrontMesh);}
        const root=new Node('JoinedMahjong');parent.addChild(root);root.setRotationFromEuler(90,0,0);
        const model=new Node('ContinuousShell');root.addChild(model);model.setPosition(0,-MAHJONG_MODEL.thickness/2,0);
        const body=model.addComponent(MeshRenderer);body.mesh=this.joinedBody;body.setSharedMaterial(this.normalMaterial,0);
        const faceBodies=cards.map((card,i)=>{const n=new Node('JoinedFace'+i);model.addChild(n);n.setPosition(i===0?-JOINED_FACE_OFFSET:JOINED_FACE_OFFSET,.00003,0);const face=n.addComponent(MeshRenderer);face.mesh=this.variantMeshes.get(cardKey(card))!;face.setSharedMaterial(this.uniformFaceMaterial!,0);face.shadowCastingMode=MeshRenderer.ShadowCastingMode.OFF;face.receiveShadow=MeshRenderer.ShadowReceivingMode.OFF;return face;});
        const edgeNode=new Node('JoinedSelection');root.addChild(edgeNode);edgeNode.setPosition(0,-MAHJONG_MODEL.thickness/2-.0004,0);edgeNode.setScale(1.025,.96,1.04);
        const edge=edgeNode.addComponent(MeshRenderer);edge.mesh=this.joinedBody;edge.setSharedMaterial(this.edgeMaterial,0);
        const shadowNode=new Node('JoinedContactShadow');root.addChild(shadowNode);shadowNode.setPosition(0,-MAHJONG_MODEL.thickness/2-.0008,.002);shadowNode.setRotationFromEuler(-90,0,0);shadowNode.setScale(MAHJONG_MODEL.width*2.2,MAHJONG_MODEL.length*1.16,1);
        const shadow=shadowNode.addComponent(MeshRenderer);shadow.mesh=this.shadowMesh;shadow.setSharedMaterial(this.shadowMaterial,0);
        return{root,body,edge,edgeNode,shadowNode,faceMesh:this.joinedBlank!,faceBodies};
    }

    createCard(parent: Node, card: Card): { root: Node; body: MeshRenderer; edge: MeshRenderer; edgeNode: Node; shadowNode:Node; faceMesh:Mesh; faceBody?:MeshRenderer } {
        if (!this.lifetime.isActive) throw new Error('Mahjong models disposed');
        const isNine = card.suit === 'tiao' && card.rank === 9;
        const root = new Node('Card-' + cardKey(card)); parent.addChild(root);
        root.setRotationFromEuler(90, 0, 0);
        const model = instantiate(this.art.variants?.get(cardKey(card)) ?? (isNine ? this.art.bamboo9 : this.art.white));
        model.name = 'MahjongModel'; model.setPosition(0, -MAHJONG_MODEL.thickness / 2, 0); root.addChild(model);
        const body = model.getComponentInChildren(MeshRenderer);
        if (!body) throw new Error('Mahjong renderer missing');
        const faceMesh=this.variantMeshes.get(cardKey(card))??(isNine ? this.sourceMesh : this.neutralMesh);
        body.mesh = this.uniformBodyMesh??faceMesh;
        let faceBody:MeshRenderer|undefined;
        if(this.uniformFaceMaterial){const front=new Node('UniformFace');model.addChild(front);faceBody=front.addComponent(MeshRenderer);faceBody.mesh=faceMesh;faceBody.setSharedMaterial(this.uniformFaceMaterial,0);
            faceBody.shadowCastingMode=MeshRenderer.ShadowCastingMode.OFF;faceBody.receiveShadow=MeshRenderer.ShadowReceivingMode.OFF;
        }
        body.setSharedMaterial(this.normalMaterial, 0);
        if (!this.art.variants && !isNine) {
            const faceMaterial = this.faceMaterials.get(cardKey(card));
            if (!faceMaterial) throw new Error('Missing 3D face: ' + cardKey(card));
            const face = new Node('FaceDecal-' + cardKey(card)); root.addChild(face);
            face.setPosition(0, MAHJONG_MODEL.faceY, 0); face.setRotationFromEuler(-90, 0, 0);
            const bounds = MAHJONG_FACE_BOUNDS[cardKey(card)];
            const width = Math.min(MAHJONG_MODEL.faceWidth, MAHJONG_MODEL.faceLength * bounds.aspect);
            face.setScale(width, width / bounds.aspect, 1);
            const renderer = face.addComponent(MeshRenderer); renderer.mesh = this.glyphMesh; renderer.setSharedMaterial(faceMaterial, 0);
            renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.OFF; renderer.receiveShadow = MeshRenderer.ShadowReceivingMode.OFF;
        }
        const edgeNode = new Node('Selection3D'); root.addChild(edgeNode);
        edgeNode.setPosition(0, -MAHJONG_MODEL.thickness / 2 - 0.0004, 0); edgeNode.setScale(1.05, 0.96, 1.04);
        const edge = edgeNode.addComponent(MeshRenderer); edge.mesh = this.neutralMesh; edge.setSharedMaterial(this.edgeMaterial, 0);
        edge.shadowCastingMode = MeshRenderer.ShadowCastingMode.OFF; edge.receiveShadow = MeshRenderer.ShadowReceivingMode.OFF;
        const shadowNode=new Node('ContactShadow');root.addChild(shadowNode);
        shadowNode.setPosition(0,-MAHJONG_MODEL.thickness/2-0.0008,0.002);
        shadowNode.setRotationFromEuler(-90,0,0);shadowNode.setScale(MAHJONG_MODEL.width*1.2,MAHJONG_MODEL.length*1.16,1);
        const shadow=shadowNode.addComponent(MeshRenderer);shadow.mesh=this.shadowMesh;shadow.setSharedMaterial(this.shadowMaterial,0);
        shadow.shadowCastingMode=MeshRenderer.ShadowCastingMode.OFF;shadow.receiveShadow=MeshRenderer.ShadowReceivingMode.OFF;
        return { root, body, edge, edgeNode,shadowNode, faceMesh,faceBody };
    }
    highlight(kind: string): Material { return this.edges.get(kind) ?? this.edgeMaterial; }
    setHintOpacity(opacity: number): void {
        const alpha = Math.round(Math.max(0, Math.min(.28, opacity)) * 255);
        if (this.hintColor.a === alpha) return;
        this.hintColor.a = alpha;
        this.hintMaterial.setProperty('mainColor', this.hintColor);
    }
    dispose(): void { this.lifetime.dispose(); }
}

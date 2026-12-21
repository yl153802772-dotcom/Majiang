import { isValid, Color, director, EffectAsset, Material, Mesh, MeshRenderer, Node, Prefab, Texture2D, SpriteAtlas, gfx, instantiate, primitives, utils, Vec2, Vec3, Vec4, sys } from 'cc';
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
import { MahjongFaceAtlasRenderer } from './MahjongFaceAtlasRenderer';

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
    readonly faceInstancingEffect?: EffectAsset;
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

export async function loadMahjongUiCards(scope: LifecycleScope): Promise<SpriteAtlas> {
    const handle=await ResManager.Instance.acquire('textures/atlases/ui_cards',SpriteAtlas,{bundle:'game-3d',scope,timeoutMs:15000});
    try {
        const frames=handle.value.getSpriteFrames().filter(frame=>frame!==null);
        const texture=frames[0]?.texture;
        if(!texture||frames.length!==ALL_CARDS.length*5||frames.some(frame=>frame.texture!==texture||frame.rotated))
            throw new Error('UI cards require one centered, unrotated atlas');
        frames.forEach(frame=>{frame.packable=false;});
        return handle.value;
    } catch(error) {
        handle.release();
        throw error;
    }
}

/** 中文注释：资源模块就绪后加载桌面牌；每日挑战可在发牌时补齐底槽牌图。 */
export async function loadMahjongArt(scope: LifecycleScope, loadUiCards=true): Promise<MahjongArt> {
    // 微信本地原生贴图必须等分包下载完成；仅加载 Bundle 清单时模拟器可能尚未挂载 native 目录。
    if (sys.platform === sys.Platform.WECHAT_GAME) {
        await SubpackageLoader.Instance.load('game-3d', { scope, timeoutMs: 30000 });
    }
    // 所有牌身均复用 shell_low / white 同一瓷壳材质，字面走 legacy_faces 图集与 Instancing，
    // 不再冗余加载 27 个独立牌面 3D Prefab（节省约 27 份网格与资产常驻内存）。
    const [white, atlas, uiCards, faceInstancingEffect, lowShellHandle] = await Promise.all([
        ResManager.Instance.acquire('prefabs/white',Prefab,{bundle:'game-3d',scope,timeoutMs:15000}),
        ResManager.Instance.acquire('textures/atlases/legacy_faces',SpriteAtlas,{bundle:'game-3d',scope,timeoutMs:15000}),
        loadUiCards ? loadMahjongUiCards(scope) : undefined,
        director.root?.device.hasFeature(gfx.Feature.INSTANCED_ARRAYS)
            ? ResManager.Instance.acquire('materials/face_atlas_instanced', EffectAsset, {bundle:'game-3d',scope,timeoutMs:15000})
                .then(handle => handle.value).catch(error => {
                    scope.assertActive();
                    console.warn('[MahjongFaces] instancing effect unavailable', error);
                    return undefined;
                })
            : undefined,
        USE_LOW_SHELL_AB
            ? ResManager.Instance.acquire('prefabs/shell_low', Prefab, { bundle: 'game-3d', scope, timeoutMs: 15000 })
            : undefined,
    ]);

    const lowShell = lowShellHandle?.value.data.getComponentInChildren(MeshRenderer)?.mesh ?? undefined;
    if (USE_LOW_SHELL_AB && !lowShell) throw new Error('shell_low Prefab 缺少 Mesh');

    const faceAtlas=readFaceAtlas(atlas.value,true);
    const models=new Map(ALL_CARDS.map(card=>[cardKey(card),white.value] as const));
    return {lowShell,faceInstancingEffect,variants:models,bamboo9:white.value,white:white.value,atlasHeight:faceAtlas.texture.height,uiStyle:'legacy38',faceRects:faceAtlas.rects,glyphRects:faceAtlas.rects,uiCards,
        glyphTexture:faceAtlas.texture,faceStyle:'legacy38',faces:new Map(ALL_CARDS.map(c=>[cardKey(c),faceAtlas.texture]))};
}

let mahjongShadersWarmed = false;
/**
 * 首页空闲时分帧静默预编译 3D 麻将核心 Shader，避免首次进牌桌触发 500ms+ 同步 getProgramParameter 卡顿。
 * 临时 Material 编译完成后立即销毁，已编译的 WebGL Program 会留在引擎 programLib 全局缓存中。
 */
export async function warmUpMahjongShaders(scope: LifecycleScope, isCancelled: () => boolean): Promise<void> {
    if (mahjongShadersWarmed || !scope.isActive || isCancelled()) return;
    mahjongShadersWarmed = true;
    const steps: Array<() => void> = [
        () => {
            const mat = new Material();
            try {
                mat.initialize({ effectName: 'builtin-standard', defines: { USE_INSTANCING: true, USE_PBR_MAP: false, USE_EMISSIVE_MAP: false } });
                for (const pass of mat.passes) pass.getShaderVariant();
            } finally { if (isValid(mat, true)) mat.destroy(); }
        },
        () => {
            const mat = new Material();
            try {
                mat.initialize({ effectName: 'builtin-unlit', technique: 1, defines: { USE_VERTEX_COLOR: true, USE_INSTANCING: true } });
                for (const pass of mat.passes) pass.getShaderVariant();
            } finally { if (isValid(mat, true)) mat.destroy(); }
        },
        () => {
            const mat = new Material();
            try {
                mat.initialize({ effectName: 'builtin-unlit', defines: { USE_INSTANCING: true } });
                for (const pass of mat.passes) pass.getShaderVariant();
            } finally { if (isValid(mat, true)) mat.destroy(); }
        },
    ];
    if (director.root?.device.hasFeature(gfx.Feature.INSTANCED_ARRAYS)) {
        const effectHandle = await ResManager.Instance.acquire('materials/face_atlas_instanced', EffectAsset, { bundle: 'game-3d', scope, timeoutMs: 15000 }).catch(() => undefined);
        if (effectHandle && scope.isActive && !isCancelled()) {
            steps.push(() => {
                const mat = new Material();
                try {
                    mat.initialize({ effectAsset: effectHandle.value, defines: { USE_INSTANCING: true } });
                    for (const pass of mat.passes) pass.getShaderVariant();
                } finally {
                    if (isValid(mat, true)) mat.destroy();
                    effectHandle.release();
                }
            });
        } else {
            effectHandle?.release();
        }
    }
    for (const run of steps) {
        if (!scope.isActive || isCancelled()) return;
        try { run(); } catch {}
        await new Promise<void>(resolve => setTimeout(resolve, 80));
    }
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
    private instancedFaces?: {mesh: Mesh; material: Material};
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
            const assets = new Set([
                art.bamboo9, art.white, ...Array.from(art.variants?.values()??[]), ...Array.from(art.faces.values()),
                ...(art.glyphTexture?[art.glyphTexture]:[]), ...(art.faceInstancingEffect?[art.faceInstancingEffect]:[]),
            ]);
            for (const asset of Array.from(assets)) {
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
                if(art.faceInstancingEffect && art.faceStyle==='legacy38' && art.glyphTexture && this.hasCommonFaceGeometry(mesh)){
                    const sharedMesh=this.trackMesh(utils.MeshUtils.createMesh(this.legacyFaceGeometry(mesh)));
                    const sharedMaterial=this.trackMaterial(new Material());
                    sharedMaterial.initialize({effectAsset:art.faceInstancingEffect,defines:{USE_INSTANCING:true}});
                    sharedMaterial.setProperty('mainTexture',art.glyphTexture);
                    sharedMaterial.setProperty('atlasSize',new Vec2(art.glyphTexture.width,art.glyphTexture.height));
                    this.instancedFaces={mesh:sharedMesh,material:sharedMaterial};
                }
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
            // 启用 GPU Instancing 时所有牌面共用 instancedFaces.mesh，跳过构建 38 份独立字面网格以节省显存。
            if (!this.instancedFaces) {
                for(const [key,prefab] of Array.from(art.variants??[])){
                    const mesh=prefab.data.getComponentInChildren(MeshRenderer)?.mesh;
                    if(!mesh)throw new Error("V2 mesh missing: "+key);
                    this.trackMesh(mesh,false);this.variantMeshes.set(key,this.alphaFace(mesh,key));
                }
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
    /** 换肤模型的几何若有区别，继续使用各牌原有网格。 */
    private hasCommonFaceGeometry(mesh:Mesh):boolean {
        const referencePositions=mesh.readAttribute(0,gfx.AttributeName.ATTR_POSITION);
        const referenceIndices=mesh.readIndices(0);
        if(!referencePositions||!referenceIndices)return false;
        const matches=(values:ArrayLike<number>|null,reference:ArrayLike<number>):boolean=>{
            if(!values||values.length!==reference.length)return false;
            for(let i=0;i<values.length;i++)if(values[i]!==reference[i])return false;
            return true;
        };
        return Array.from(new Set(this.art.variants?.values())).every(prefab=>{
            const variant=prefab.data.getComponentInChildren(MeshRenderer)?.mesh;
            return !!variant&&matches(variant.readAttribute(0,gfx.AttributeName.ATTR_POSITION),referencePositions)
                &&matches(variant.readIndices(0),referenceIndices);
        });
    }

    /** 字面保留旧模型的平面轮廓、深度偏移和归一化的 UV。 */
    private legacyFaceGeometry(mesh:Mesh) {
        const positions=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_POSITION)!);
        const normals=Array.from(mesh.readAttribute(0,gfx.AttributeName.ATTR_NORMAL)!);
        const original=Array.from(mesh.readIndices(0)!);
        const indices:number[]=[];
        const uvs:number[]=[];
        for(let i=0;i<original.length;i+=3){
            const a=original[i],b=original[i+1],c=original[i+2];
            if(positions[a*3+1]>.01199&&positions[b*3+1]>.01199&&positions[c*3+1]>.01199)indices.push(a,b,c);
        }
        for(let i=0;i<positions.length;i+=3){
            uvs.push(positions[i]/.028+.5,positions[i+2]/.038+.5);
            positions[i+1]+=.00003;
        }
        return {positions,normals,uvs,indices};
    }

    private alphaFace(mesh:Mesh,key:string):Mesh {
        if(this.art.faceStyle==='delivered42')return this.trackMesh(utils.MeshUtils.createMesh(face42Geometry(key,this.art.glyphRects,this.art.glyphTexture!.width,this.art.glyphTexture!.height)));
        const geometry=this.legacyFaceGeometry(mesh);
        const rect=this.art.glyphRects?.get(key)??MAHJONG_ALL_RECTS[key];
        const width=this.art.glyphTexture?.width??2048;
        const height=this.art.glyphTexture?.height??this.art.atlasHeight??1536;
        for(let i=0;i<geometry.uvs.length;i+=2){
            geometry.uvs[i]=(rect.x+geometry.uvs[i]*rect.w)/width;
            geometry.uvs[i+1]=(rect.y+geometry.uvs[i+1]*rect.h)/height;
        }
        return this.trackMesh(utils.MeshUtils.createMesh(geometry));
    }

    private createFaceRenderer(node:Node,key:string,faceMesh:Mesh):MeshRenderer {
        const batch=this.instancedFaces;
        const instance=batch?node.addComponent(MahjongFaceAtlasRenderer):null;
        const face=instance??node.addComponent(MeshRenderer);
        face.mesh=batch?.mesh??faceMesh;
        face.setSharedMaterial(batch?.material??this.uniformFaceMaterial!,0);
        face.shadowCastingMode=MeshRenderer.ShadowCastingMode.OFF;
        face.receiveShadow=MeshRenderer.ShadowReceivingMode.OFF;
        if(instance){
            const rect=this.art.glyphRects?.get(key)??MAHJONG_ALL_RECTS[key];
            instance.setAtlasRect(rect.x,rect.y,rect.w,rect.h);
        }
        return face;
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
        const faceBodies=cards.map((card,i)=>{
            const key=cardKey(card);
            const node=new Node('JoinedFace'+i);
            model.addChild(node);
            node.setPosition(i===0?-JOINED_FACE_OFFSET:JOINED_FACE_OFFSET,.00003,0);
            return this.createFaceRenderer(node,key,this.variantMeshes.get(key)!);
        });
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
        let model: Node;
        let body: MeshRenderer;
        const faceMesh = this.variantMeshes.get(cardKey(card)) ?? (isNine ? this.sourceMesh : this.neutralMesh);
        if (this.uniformBodyMesh) {
            // 直接组装轻量节点，避免开局 190 次 instantiate() 克隆完整 Prefab 树后再替换 Mesh/Material。
            model = new Node('MahjongModel');
            model.setPosition(0, -MAHJONG_MODEL.thickness / 2, 0);
            root.addChild(model);
            body = model.addComponent(MeshRenderer);
            body.mesh = this.uniformBodyMesh;
            body.shadowCastingMode = MeshRenderer.ShadowCastingMode.OFF;
            body.receiveShadow = MeshRenderer.ShadowReceivingMode.OFF;
        } else {
            model = instantiate(this.art.variants?.get(cardKey(card)) ?? (isNine ? this.art.bamboo9 : this.art.white));
            model.name = 'MahjongModel'; model.setPosition(0, -MAHJONG_MODEL.thickness / 2, 0); root.addChild(model);
            const existing = model.getComponentInChildren(MeshRenderer);
            if (!existing) throw new Error('Mahjong renderer missing');
            body = existing;
            body.mesh = faceMesh;
        }
        let faceBody:MeshRenderer|undefined;
        if(this.uniformFaceMaterial){
            const front=new Node('UniformFace');
            model.addChild(front);
            faceBody=this.createFaceRenderer(front,cardKey(card),faceMesh);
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
    updateFaceKey(faceBody: MeshRenderer | undefined, key: string): boolean {
        if (!(faceBody instanceof MahjongFaceAtlasRenderer)) return false;
        const rect = this.art.glyphRects?.get(key) ?? MAHJONG_ALL_RECTS[key];
        if (!rect) return false;
        faceBody.setAtlasRect(rect.x, rect.y, rect.w, rect.h);
        return true;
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

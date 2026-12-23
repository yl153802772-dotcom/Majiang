import { cardKey, specialCardName } from '../../Domain/CardTypes';
import {EngineMahjongTable} from './EngineMahjongTable';
import {MahjongGeometry} from '../../Domain/MahjongGeometry';
import type {MahjongPilePose} from '../../Domain/MahjongGeometry';
import { MahjongNeighbourMotion } from './MahjongNeighbourMotion';
/**
 * 桌面层：Main使用一体3D麻将与引擎刚体，旧白膜仅供兼容验证。
 * 物理姿态经GameSession验证后同步遮挡/命中；表现不直接改配方、库存或胜负。
 */

import {
    isValid,
    Camera,
    Color,
    Director,
    Graphics,
    Label,
    Layers,
    Material,
    Mesh,
    Node,
    Quat,
    UITransform,
    UIOpacity,
    director,
    primitives,
    utils,
} from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import type { BoardBlockSnapshot, GameSnapshot } from '../../Application/GameSnapshot';
import type { BlockID } from '../../Domain/BlockTypes';
import { LEVEL_888 } from '../../Config/Level888';
import { BLOCK_VISUALS, COLORS } from '../../Config/PresentationConfig';
import type { TableProjector } from '../TableProjector';
import { BlockView } from './BlockView';
import { MahjongModels } from './MahjongModels';
import type { MahjongArt } from './MahjongModels';
import { MahjongBlockView } from './MahjongBlockView';
import { chooseMahjongHint, mahjongHintOpacity } from './MahjongHint';
import { createMahjongEntrance, MahjongEntranceStyle } from './MahjongEntrance';
import type { MahjongEntranceEffect, MahjongEntranceFactory } from './MahjongEntrance';
import { getMahjongPilePose, hitMahjongPile } from './MahjongPileLayout';

function colorFromHex(hex: string): Color {
    return new Color().fromHEX(hex);
}

function makeUnlitMaterial(hex: string): Material {
    const material = new Material();
    const construction = new LifecycleScope();
    const transferred = construction.track(() => { if(isValid(material,true))material.destroy(); });
    try {
        material.initialize({ effectName: 'builtin-unlit' });
        material.setProperty('mainColor', colorFromHex(hex));
        transferred();
        return material;
    } catch (error) {
        return construction.rollback(error);
    }
}

export interface BoardResourceCounts {
    readonly liveMeshes: number;
    readonly liveMaterials: number;
    readonly createdMeshes: number;
    readonly createdMaterials: number;
    readonly releasedMeshes: number;
    readonly releasedMaterials: number;
}

/**
 * 场景拥有的白膜共享资源。BoardView 只使用，不负责销毁；
 * 场景 owner 在节点销毁后延迟到帧末释放，避开场景 teardown 的引擎缓存竞争。
 */
export class BoardResources {
    private static liveMeshes = 0;
    private static liveMaterials = 0;
    private static createdMeshes = 0;
    private static createdMaterials = 0;
    private static releasedMeshes = 0;
    private static releasedMaterials = 0;

    readonly artwork: MahjongModels | null;
    readonly mesh: Mesh;
    readonly normalMaterial: Material;
    readonly dimMaterial: Material;
    readonly edgeMaterial: Material;
    private released = false;
    private readonly lifetime = new LifecycleScope();

    constructor(art?: MahjongArt) {
        try {
            this.artwork = art ? new MahjongModels(art) : null;
            if (this.artwork) {
                this.lifetime.add(() => this.artwork!.dispose());
                this.mesh = this.artwork.neutralMesh;
                this.normalMaterial = this.artwork.normalMaterial;
                this.dimMaterial = this.artwork.dimMaterial;
                this.edgeMaterial = this.artwork.edgeMaterial;
                return;
            }
            this.mesh = utils.MeshUtils.createMesh(primitives.box({ width: 1, height: 1, length: 1 }));
            BoardResources.liveMeshes++;
            BoardResources.createdMeshes++;
            this.lifetime.add(() => {
                if (isValid(this.mesh, true)) this.mesh.destroy();
                BoardResources.liveMeshes--;
                BoardResources.releasedMeshes++;
            });
            this.normalMaterial = this.acquireMaterial(COLORS.blockFace);
            this.dimMaterial = this.acquireMaterial(COLORS.lockedOverlay);
            this.edgeMaterial = this.acquireMaterial(COLORS.blockEdge);
        } catch (error) {
            throw this.lifetime.rollback(error);
        }
    }

    private acquireMaterial(hex: string): Material {
        const material = makeUnlitMaterial(hex);
        BoardResources.liveMaterials++;
        BoardResources.createdMaterials++;
        this.lifetime.add(() => {
            if (isValid(material, true)) material.destroy();
            BoardResources.liveMaterials--;
            BoardResources.releasedMaterials++;
        });
        return material;
    }

    static counts(): BoardResourceCounts {
        const art = MahjongModels.counts();
        return {
            liveMeshes: BoardResources.liveMeshes + art.liveMeshes,
            liveMaterials: BoardResources.liveMaterials + art.liveMaterials,
            createdMeshes: BoardResources.createdMeshes + art.createdMeshes,
            createdMaterials: BoardResources.createdMaterials + art.createdMaterials,
            releasedMeshes: BoardResources.releasedMeshes + art.releasedMeshes,
            releasedMaterials: BoardResources.releasedMaterials + art.releasedMaterials,
        };
    }

    release(): void {
        if (this.released) return;
        this.released = true;
        const releaseNow = (): void => {
            try { this.lifetime.dispose(); }
            catch (error) { console.error('[R03] shared board resource cleanup failed', error); }
        };
        try {
            if (director.getScene()) director.once(Director.EVENT_END_FRAME, releaseNow);
            else releaseNow();
        } catch (error) {
            console.error('[R03] frame-end release scheduling failed; releasing now', error);
            releaseNow();
        }
    }
}

function suitGlyph(suit: string): string {
    if (suit === 'wan') return '万';
    if (suit === 'tong') return '筒';
    return '条';
}

function suitColor(suit: string): Color {
    if (suit === 'zodiac') return colorFromHex('#C9362B');
    if (suit === 'wan') return colorFromHex(COLORS.wanText);
    if (suit === 'tong') return colorFromHex(COLORS.tongText);
    return colorFromHex(COLORS.tiaoText);
}

function createFaceLabel(parent: Node, name: string): Label {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    parent.addChild(node);
    const transform = node.addComponent(UITransform);
    transform.setContentSize(60, 78);
    const label = node.addComponent(Label);
    label.string = '';
    label.fontSize = 20;
    label.lineHeight = 22;
    label.fontFamily = 'Arial';
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = false;
    node.addComponent(UIOpacity);
    node.active = false;
    return label;
}

function placeAtDesign(projector: TableProjector, node: Node, x: number, y: number): void {
    const local = projector.designToLocal(x, y);
    node.setPosition(local.x, local.y, 0);
}

export class BoardView {
    private readonly projector: TableProjector;
    private tableParent:Node;
    private readonly resources: BoardResources;
    private readonly views = new Map<BlockID, BlockView | MahjongBlockView>();
    private readonly pendingEntries = new Map<BlockID, BoardBlockSnapshot>();
    private readonly viewPool = new Map<string, MahjongBlockView[]>();
    private readonly tmpFlightQuat = new Quat();
    private pooledViewCount = 0;
    private static readonly MAX_POOLED_VIEWS = 200;
    private readonly labelRoot: Node | null;
    private readonly labels = new Map<BlockID, readonly [Label, Label]>();
    private readonly highlightRoot: Node | null;
    private readonly highlight: Graphics | null;
    private lastSnapshot: GameSnapshot | null = null;
    private hintIds: readonly BlockID[] = [];
    private hintAge = 0;
    private hintSession: string | null = null;
    private rigid:EngineMahjongTable|null=null;
    private inputSnapshot:GameSnapshot|null=null;
    private lastGeometryBoard:readonly BoardBlockSnapshot[]|null=null;
    private opened=false;
    private dealSessionId:string|null=null;
    /** 中文注释：命中只使用最新事实快照，视觉暂留的牌不能再被选择。 */
    setInputSnapshot(snapshot:GameSnapshot):void{
        if(this.inputSnapshot===snapshot)return;this.inputSnapshot=snapshot;
        if(this.lastGeometryBoard===snapshot.board)return;
        this.lastGeometryBoard=snapshot.board;
        if(snapshot.board.every(b=>!!b.placement.pile))this.geometry=new MahjongGeometry(snapshot.board.map(b=>({...b.placement.pile!,id:b.definition.id,count:b.definition.cards.length as 1|2})),{left:-100,right:820,top:0,bottom:1280});
    }
    get canSelect():boolean{return this.resources.artwork?.art.variants?this.opened:!this.isOpening;}
    private geometry:MahjongGeometry|null=null;
    private settled=false;
    private toolLayout: { readonly ids: ReadonlySet<BlockID>; readonly redeal: boolean; readonly drop: boolean } | null = null;
    private flightCamera:Camera|null=null;
    private flight:{node:Node;pooled:boolean;age:number;tilt:number;angle:number;rotation?:readonly [number,number,number,number];from:{x:number;y:number;z:number};to:{x:number;y:number;z:number}}|null=null;
    private flightPool: { single?: { node: Node; card: ReturnType<MahjongModels['createCard']> }; joined?: { node: Node; card: ReturnType<MahjongModels['createJoined']> } } = {};
    private readonly hitTilesBuffer: Array<MahjongPilePose & { id: BlockID; count: 1 | 2 }> = [];
    private readonly neighbours=new MahjongNeighbourMotion();
    private readonly entrance:MahjongEntranceEffect|null;

    constructor(tableParent: Node, uiParent: Node, projector: TableProjector, resources: BoardResources, entranceFactory?:MahjongEntranceFactory) {
        this.projector = projector;this.tableParent=tableParent;
        this.resources = resources;
        this.entrance=resources.artwork?(entranceFactory?.()??createMahjongEntrance(MahjongEntranceStyle.Drop)):null;
        if (resources.artwork) {
            this.labelRoot = null; this.highlightRoot = null; this.highlight = null;
            return; // 中文注释：Main不创建HUD牌面文字、二维框或白膜box占位。
        }

        for (const definition of LEVEL_888.blocks) {
            const view = new BlockView(tableParent, resources.mesh, resources.normalMaterial, resources.dimMaterial, resources.edgeMaterial);
            view.bind(definition.id, definition);
            this.views.set(definition.id, view);
        }

        this.highlightRoot = new Node('BoardHighlights');
        this.highlightRoot.layer = Layers.Enum.UI_2D;
        uiParent.addChild(this.highlightRoot);
        const highlightTransform = this.highlightRoot.addComponent(UITransform);
        highlightTransform.setContentSize(720, 1280);
        this.highlight = this.highlightRoot.addComponent(Graphics);

        this.labelRoot = new Node('BoardLabels');
        this.labelRoot.layer = Layers.Enum.UI_2D;
        uiParent.addChild(this.labelRoot);
        const labelTransform = this.labelRoot.addComponent(UITransform);
        labelTransform.setContentSize(720, 1280);
        for (const definition of LEVEL_888.blocks) {
            const first = createFaceLabel(this.labelRoot, 'Face-' + definition.id + '-0');
            const second = createFaceLabel(this.labelRoot, 'Face-' + definition.id + '-1');
            this.labels.set(definition.id, [first, second]);
        }
    }

    /** 中文注释：只收缩表现根，快照和牌去向已由会话结算，结束后下一次render恢复。 */
    shrinkRemoved(entries:readonly BoardBlockSnapshot[],progress:number):void{
        const k=Math.max(.001,1-Math.min(1,progress));
        for(const entry of entries)this.views.get(entry.definition.id)?.node.setScale(k,k,k);
    }

    render(snapshot: GameSnapshot): void {
        const newSession=this.lastSnapshot?.sessionId!==snapshot.sessionId;
        const previous=this.lastSnapshot;
        this.lastSnapshot = snapshot;
        const boardEntries = snapshot.board;
        if (this.hintSession !== snapshot.sessionId) { this.hintSession = snapshot.sessionId; this.hintIds = []; this.hintAge = 0; }
        this.hintIds = chooseMahjongHint(this.inputSnapshot?.sessionId === snapshot.sessionId ? this.inputSnapshot : snapshot, this.hintIds);
        if (!this.hintIds.length) this.hintAge = 0;
        this.resources.artwork?.setHintOpacity(mahjongHintOpacity(this.hintAge));
        if(this.resources.artwork&&newSession){
            this.recycleAllViews();this.pendingEntries.clear();this.rigid?.clear();
            if(this.resources.artwork.art.variants){
                // 延迟到发牌物理真正 spawn 显隐时再按帧逐批取/建 3D 牌节点，避免开局首帧同步创建 190 块牌引发 BigJank。
                for(const entry of boardEntries)this.pendingEntries.set(entry.definition.id,entry);
            }else{
                for(const entry of boardEntries){const model=this.acquireBlockView(entry);this.views.set(entry.definition.id,model);}
            }
        }
        const entryById = new Map(boardEntries.map(entry => [entry.definition.id, entry]));
        if(this.pendingEntries.size){
            for(const id of Array.from(this.pendingEntries.keys()))if(!entryById.has(id))this.pendingEntries.delete(id);
            for(const entry of boardEntries)if(!this.views.has(entry.definition.id))this.pendingEntries.set(entry.definition.id,entry);
        }

        for (const [blockId, view] of this.views) {
            const entry = entryById.get(blockId);
            if (entry) {view.node.setScale(1,1,1);view.render(entry, this.projector, this.hintIds.includes(blockId));}
            else view.reset();
        }
        if (this.resources.artwork) {
            if(this.resources.artwork.art.variants){
                if(!this.rigid)this.rigid=new EngineMahjongTable(this.tableRootForRigid(),this.projector);
                const toTile=(entry:BoardBlockSnapshot)=>{const id=entry.definition.id;return{id,concealed:entry.concealed,count:entry.definition.cards.length as 1|2,pose:entry.placement.pile??getMahjongPilePose(id),apply:(pose:MahjongPilePose,visible=true)=>{let v=this.views.get(id) as MahjongBlockView|undefined;if(!v){if(!visible)return;v=this.ensureBlockView(this.pendingEntries.get(id)??entry);}v.setPose(pose,this.projector);v.node.active=visible;}};};
                if(newSession){this.opened=false;this.cancelFlight();this.settled=false;const opening=this.dealSessionId!==snapshot.sessionId;this.dealSessionId=snapshot.sessionId;this.rigid.start(boardEntries.map(toTile),opening);}
                else if (this.toolLayout) {
                    const { ids, redeal, drop } = this.toolLayout;
                    this.toolLayout = null;
                    const tiles = boardEntries.filter(entry => ids.has(entry.definition.id)).map(toTile);
                    if (redeal) {
                        this.opened = false;
                        this.settled = false;
                        this.cancelFlight();
                        this.rigid.start(tiles, true, true);
                    } else {
                        this.rigid.applyToolLayout(tiles, drop);
                    }
                } else if(previous){const ids=new Set(boardEntries.map(e=>e.definition.id)),removed=previous.board.filter(e=>!ids.has(e.definition.id)).map(e=>e.definition.id);if(removed.length)this.rigid.remove(removed);}
                if(this.rigid.running){
                    // 中文注释：HUD秒跳/事件重绘不得把活动刚体瞬间拉回旧快照姿态；直接遍历零拷贝，不克隆位姿数组。
                    this.rigid.forEachPose((id, pose) => {if(!this.rigid!.isRevealed(id))return;let v=this.views.get(id) as MahjongBlockView|undefined;if(!v){const pending=this.pendingEntries.get(id);if(pending)v=this.ensureBlockView(pending);}if(v){v.setPose(pose,this.projector);v.node.active=true;}});
                    const visibleFacts=new Set((this.inputSnapshot?.board??boardEntries).map(e=>e.definition.id));
                    for(const [id,view]of this.views)if(visibleFacts.has(id)&&!this.rigid.isRevealed(id))view.node.active=false;
                }
                if(!this.inputSnapshot&&boardEntries.every(e=>!!e.placement.pile))this.geometry=new MahjongGeometry(boardEntries.map(e=>({...e.placement.pile!,id:e.definition.id,count:e.definition.cards.length as 1|2})),{left:-100,right:820,top:0,bottom:1280});
            } else {
                const target=(id:string)=>{const pose=getMahjongPilePose(id);return{id,x:pose.x,y:pose.y,depth:pose.depth,apply:(this.views.get(id) as MahjongBlockView).applyMotion};};
                if(newSession)this.neighbours.finish();
                else if(previous&&previous.revision!==snapshot.revision){const ids=new Set(boardEntries.map(e=>e.definition.id));const removed=previous.board.filter(e=>!ids.has(e.definition.id)).map(e=>target(e.definition.id));if(removed.length)this.neighbours.start(removed,boardEntries.map(e=>target(e.definition.id)));}
                if(newSession)this.entrance!.start(boardEntries.map(entry=>{const id=entry.definition.id,pose=getMahjongPilePose(id);return{id,depth:pose.depth,x:pose.x,apply:(this.views.get(id) as MahjongBlockView).applyMotion};}));
            }
            return;
        }
        for (const pair of this.labels.values()) {
            pair[0].node.active = false;
            pair[1].node.active = false;
        }

        const visibleLabels: Array<{ layer: number; label: Label }> = [];
        for (const entry of boardEntries) {
            const pair = this.labels.get(entry.definition.id);
            if (!pair) continue;
            const isDouble = entry.definition.cards.length === 2;
            const offsets = isDouble ? [-33, 33] : [0];
            for (let index = 0; index < entry.definition.cards.length && index < 2; index++) {
                const card = entry.definition.cards[index];
                const logicalX = entry.placement.x + offsets[index];
                const logicalY = entry.placement.y;
                if (this.isLabelOccluded(boardEntries, entry, logicalX, logicalY)) continue;
                const art = this.projector.logicalToArt(logicalX, logicalY);
                const designX = art.x;
                const designY = art.y;
                const label = pair[index];
                label.string = specialCardName(card) ?? String(card.rank) + '\n' + suitGlyph(card.suit);
                label.color = suitColor(card.suit);
                const opacity = label.node.getComponent(UIOpacity);
                if (opacity) opacity.opacity = entry.selectable ? 255 : 150;
                label.node.active = true;
                placeAtDesign(this.projector, label.node, designX, designY);
                visibleLabels.push({ layer: entry.placement.layer, label });
            }
        }
        visibleLabels.sort((a, b) => a.layer - b.layer);
        for (let index = 0; index < visibleLabels.length; index++) {
            visibleLabels[index].label.node.setSiblingIndex(index);
        }

        this.highlight!.clear();
        for (const entry of boardEntries) {
            if (!entry.selectable || !this.hintIds.includes(entry.definition.id)) continue;
            const width = entry.definition.cards.length === 2 ? BLOCK_VISUALS.doubleWidth : BLOCK_VISUALS.singleWidth;
            const art = this.projector.logicalToArt(entry.placement.x, entry.placement.y);
            const center = this.projector.designToLocal(art.x, art.y);
            this.highlight!.strokeColor = new Color(98, 212, 255, 71);
            this.highlight!.lineWidth = 2.5;
            this.highlight!.rect(center.x - width / 2, center.y - BLOCK_VISUALS.height / 2, width, BLOCK_VISUALS.height);
            this.highlight!.stroke();
        }
    }

    // 胡牌收尾可以继续画缩退动画，移除碰撞体时保持幸存牌的现有位置。
    retireHuTargets(ids: readonly BlockID[]): void { this.rigid?.remove(ids, false); }
    applyToolLayout(ids: readonly BlockID[], redeal: boolean, drop = false): void {
        if (this.resources.artwork?.art.variants) this.toolLayout = { ids: new Set(ids), redeal, drop };
    }
    refreshLayout(): void {
        if (this.lastSnapshot) this.render(this.lastSnapshot);
    }

    get isOpening():boolean {return !!this.flight||!!this.rigid?.running||(this.entrance?.running??false)||this.neighbours.running;}
    get motionStats(){return this.entrance?.stats??null;}
    get collisionCount():number { return this.rigid?.stats.impacts ?? 0; }
    updateHint(dt: number): void {
        if (!this.hintIds.length) return;
        this.hintAge += Math.max(0, Math.min(dt, .1));
        const opacity = mahjongHintOpacity(this.hintAge);
        this.resources.artwork?.setHintOpacity(opacity);
        if (this.highlightRoot) {
            const alpha = this.highlightRoot.getComponent(UIOpacity) ?? this.highlightRoot.addComponent(UIOpacity);
            alpha.opacity = Math.round(opacity / .28 * 255);
        }
    }
    update(dt:number):void {this.entrance?.update(dt);this.neighbours.update(dt);if(this.rigid?.update(dt)){this.settled=true;this.opened=true;}
        if(this.flight){this.syncFlightCamera();const f=this.flight;f.age+=Math.min(dt,.05);const t=Math.min(1,f.age/.16),q=1-Math.pow(1-t,3);if(f.rotation){const sign=f.rotation[3]<0?-1:1,v=f.rotation.map((n,i)=>n*sign*(1-q)+(i===3?q:0)),d=Math.hypot(...v);this.tmpFlightQuat.set(v[0]/d,v[1]/d,v[2]/d,v[3]/d);f.node.setRotation(this.tmpFlightQuat);}else f.node.setRotationFromEuler(f.tilt*(1-q),0,f.angle*(1-q));f.node.setPosition(f.from.x+(f.to.x-f.from.x)*q,f.from.y+(f.to.y-f.from.y)*q,f.from.z+(f.to.z-f.from.z)*q+Math.sin(t*Math.PI)*.22);if(t===1)this.cancelFlight();}}
    hitTest(x:number,y:number):BlockID|null {
        const snapshot=this.inputSnapshot??this.lastSnapshot;if(!snapshot||!this.canSelect)return null;
        if(this.opened&&this.rigid?.running){
            const tiles=this.hitTilesBuffer;
            tiles.length=0;
            for(const b of snapshot.board){
                const p=this.rigid.getPose(b.definition.id);
                if(p)tiles.push({...p,id:b.definition.id,count:b.definition.cards.length as 1|2});
            }
            return new MahjongGeometry(tiles,{left:-100,right:820,top:0,bottom:1280}).hit(snapshot.board,x,y);
        }
        return this.geometry?this.geometry.hit(snapshot.board,x,y):hitMahjongPile(snapshot.board,x,y);
    }

    private tableRootForRigid():Node {return this.tableParent;}
    get isFlying(){return !!this.flight;}
    takeMovingLayout(){return this.opened&&this.rigid?.running?this.rigid.poses():null;}
    takeSettled(){if(!this.settled)return null;this.settled=false;return this.rigid!.poses();}
    pausePhysics(){this.rigid?.pause();if(this.flightCamera?.node&&this.flightCamera.node.isValid!==false)this.flightCamera.enabled=false;}
    resumePhysics(){this.rigid?.resume();if(this.flightCamera&&this.flight)this.flightCamera.enabled=true;}

    /** 中文注释：回首页时回收本局刚体和牌节点，保留场景共享资源供下一局复用。 */
    clearRound(): void {
        this.cancelFlight();
        this.rigid?.clear();
        this.entrance?.finish();
        this.neighbours.finish();
        this.opened = this.settled = false;
        this.toolLayout = null;
        this.lastSnapshot = this.inputSnapshot = this.geometry = null;
        this.lastGeometryBoard = null;
        this.pendingEntries.clear();
        this.hintIds = []; this.hintAge = 0; this.hintSession = null;
        this.resources.artwork?.setHintOpacity(0);
        if (this.resources.artwork) {
            this.recycleAllViews();
        } else {
            for (const tile of this.views.values()) tile.reset();
        }
    }
    private ensureBlockView(entry: BoardBlockSnapshot): MahjongBlockView {
        const existing = this.views.get(entry.definition.id);
        if (existing instanceof MahjongBlockView) return existing;
        const model = this.acquireBlockView(entry);
        this.views.set(entry.definition.id, model);
        this.pendingEntries.delete(entry.definition.id);
        model.node.setScale(1, 1, 1);
        model.render(entry, this.projector, this.hintIds.includes(entry.definition.id));
        return model;
    }
    private recycleAllViews(): void {
        for (const tile of this.views.values()) {
            if (tile instanceof MahjongBlockView && isValid(tile.node, true) && this.pooledViewCount < BoardView.MAX_POOLED_VIEWS) {
                tile.recycle();
                const key = tile.currentFaceKey;
                let bucket = this.viewPool.get(key);
                if (!bucket) { bucket = []; this.viewPool.set(key, bucket); }
                bucket.push(tile);
                this.pooledViewCount++;
            } else {
                tile.dispose();
            }
        }
        this.views.clear();
    }
    private acquireBlockView(entry: BoardBlockSnapshot): MahjongBlockView {
        const key = entry.definition.cards.map(c => c.suit + c.rank).join('/');
        const exact = this.viewPool.get(key);
        let reused = exact?.pop();
        if (exact && !exact.length) this.viewPool.delete(key);
        if (!reused) {
            for (const [k, bucket] of this.viewPool) {
                reused = bucket.pop();
                if (!bucket.length) this.viewPool.delete(k);
                if (reused) break;
            }
        }
        if (reused) {
            this.pooledViewCount--;
            reused.rebind(entry.definition.id, entry.definition);
            return reused;
        }
        const model = new MahjongBlockView(this.tableParent, this.resources.artwork!, true);
        model.bind(entry.definition.id, entry.definition);
        return model;
    }
    private disposeViewPool(): void {
        for (const bucket of this.viewPool.values()) {
            for (const tile of bucket) tile.dispose();
        }
        this.viewPool.clear();
        this.pooledViewCount = 0;
    }
    trimViewPool(maxKeep: number): number {
        let removed = 0;
        const target = Math.max(0, maxKeep);
        if (this.pooledViewCount <= target) return 0;
        for (const [key, bucket] of Array.from(this.viewPool.entries())) {
            while (bucket.length > 0 && this.pooledViewCount > target) {
                const tile = bucket.pop()!;
                tile.dispose();
                this.pooledViewCount--;
                removed++;
            }
            if (!bucket.length) this.viewPool.delete(key);
            if (this.pooledViewCount <= target) break;
        }
        return removed;
    }
    private disposeFlightPool(): void {
        if (this.flightPool.single && isValid(this.flightPool.single.node, true)) this.flightPool.single.node.destroy();
        if (this.flightPool.joined && isValid(this.flightPool.joined.node, true)) this.flightPool.joined.node.destroy();
        this.flightPool = {};
    }
    cancelFlight(): void {
        if (this.flightCamera?.node && this.flightCamera.node.isValid !== false) this.flightCamera.enabled = false;
        if (!this.flight) return;
        if (isValid(this.flight.node, true)) {
            this.flight.node.active = false;
            if (!this.flight.pooled) this.flight.node.destroy();
        }
        this.flight = null;
    }
    fly(entry:BoardBlockSnapshot,target:{x:number;y:number}):void{
        const models=this.resources.artwork;if(!models?.art.variants)return;this.cancelFlight();
        this.ensureFlightCamera();
        const pose=entry.placement.pile??getMahjongPilePose(entry.definition.id);
        let maxDepth=pose.depth;
        if(this.lastSnapshot){for(const b of this.lastSnapshot.board){const d=b.placement.pile?.depth??0;if(d>maxDepth)maxDepth=d;}}
        const highest=maxDepth/100+.8;
        const from=this.projector.designToWorld(pose.x,pose.y,highest),to=this.projector.designToWorld(target.x,target.y,highest);
        const scale=this.projector.designToWorldScale(70)/.028;
        const isJoined=entry.definition.cards.length===2;
        const applyLayer=(node:Node):void=>{node.layer=1<<21;for(const child of node.children)applyLayer(child);};
        let root:Node|null=null, pooled=false;
        if(isJoined){
            let slot=this.flightPool.joined;
            if(slot&&!isValid(slot.node,true)){this.flightPool.joined=undefined;slot=undefined;}
            if(!slot){
                const node=new Node('FlyingMahjongJoined');this.tableRootForRigid().addChild(node);
                const card=models.createJoined(node,entry.definition.cards);
                card.edgeNode.active=false;card.shadowNode.active=false;applyLayer(node);
                slot=this.flightPool.joined={node,card};
                root=node;pooled=true;
            } else if(slot.card.faceBodies.length===2
                &&models.updateFaceKey(slot.card.faceBodies[0],cardKey(entry.definition.cards[0]))
                &&models.updateFaceKey(slot.card.faceBodies[1],cardKey(entry.definition.cards[1]))){
                slot.card.body.setSharedMaterial(models.bodyMaterialFor(entry.definition.cards),0);
                root=slot.node;pooled=true;
            }
            if(root&&slot){slot.card.root.setScale(scale,scale,scale);}
        } else {
            let slot=this.flightPool.single;
            if(slot&&!isValid(slot.node,true)){this.flightPool.single=undefined;slot=undefined;}
            if(!slot){
                const node=new Node('FlyingMahjongSingle');this.tableRootForRigid().addChild(node);
                const card=models.createCard(node,entry.definition.cards[0]);
                card.edgeNode.active=false;card.shadowNode.active=false;applyLayer(node);
                slot=this.flightPool.single={node,card};
                root=node;pooled=true;
            } else if(models.updateFaceKey(slot.card.faceBody,cardKey(entry.definition.cards[0]))){
                slot.card.body.setSharedMaterial(models.bodyMaterialFor([entry.definition.cards[0]]),0);
                root=slot.node;pooled=true;
            }
            if(root&&slot){slot.card.root.setScale(scale,scale,scale);}
        }
        if(!root){
            root=new Node('FlyingMahjong');this.tableRootForRigid().addChild(root);
            const cards=isJoined?[models.createJoined(root,entry.definition.cards)]:[models.createCard(root,entry.definition.cards[0])];
            for(const c of cards){c.root.setScale(scale,scale,scale);c.edgeNode.active=false;c.shadowNode.active=false;}
            applyLayer(root);
        }
        root.active=true;
        root.setPosition(from.x,from.y,from.z);
        if(pose.rotation){this.tmpFlightQuat.set(pose.rotation[0],pose.rotation[1],pose.rotation[2],pose.rotation[3]);root.setRotation(this.tmpFlightQuat);}
        else root.setRotationFromEuler(pose.tilt,0,pose.angle);
        this.flight={node:root,pooled,age:0,tilt:pose.tilt,angle:pose.angle,rotation:pose.rotation,from,to};
    }

    private ensureFlightCamera():void {
        if(!this.flightCamera){const source=this.projector.getCamera();if(!source)throw new Error('Flight requires board camera');
            const n=new Node('MahjongFlightCamera');source.node.parent!.addChild(n);this.flightCamera=n.addComponent(Camera);
            this.flightCamera.priority=30;this.flightCamera.visibility=1<<21;this.flightCamera.clearFlags=Camera.ClearFlag.DEPTH_ONLY;
        }this.syncFlightCamera();this.flightCamera.enabled=true;
    }
    private syncFlightCamera():void {const source=this.projector.getCamera(),camera=this.flightCamera;if(!source||!camera)return;
        camera.projection=source.projection;camera.orthoHeight=source.orthoHeight;camera.near=source.near;camera.far=source.far;camera.rect=source.rect;
        camera.node.setWorldPosition(source.node.worldPosition);camera.node.setWorldRotation(source.node.worldRotation);
    }

    private isLabelOccluded(
        entries: readonly BoardBlockSnapshot[],
        own: BoardBlockSnapshot,
        designX: number,
        designY: number,
    ): boolean {
        const labelRect = {
            x: designX - 30,
            y: designY - 39,
            width: 60,
            height: 78,
        };
        for (const other of entries) {
            if (other.definition.id === own.definition.id) continue;
            if (other.placement.layer <= own.placement.layer) continue;
            const cardCount = other.definition.cards.length === 2 ? 2 : 1;
            const rect = this.projector.getHitRect(other.placement.x, other.placement.y, cardCount);
            const overlaps = labelRect.x < rect.x + rect.width && labelRect.x + labelRect.width > rect.x &&
                labelRect.y < rect.y + rect.height && labelRect.y + labelRect.height > rect.y;
            if (overlaps) return true;
        }
        return false;
    }

    dispose(): void {
        this.entrance?.dispose();
        this.rigid?.dispose();this.cancelFlight();if(this.flightCamera){if(isValid(this.flightCamera.node,true))this.flightCamera.node.destroy();this.flightCamera=null;}
        this.neighbours.dispose();
        this.lastSnapshot=null;
        this.pendingEntries.clear();
        for (const view of this.views.values()) view.dispose();
        this.views.clear();
        this.disposeViewPool();
        this.disposeFlightPool();
        if (isValid(this.labelRoot, true)) this.labelRoot!.destroy();
        if (isValid(this.highlightRoot, true)) this.highlightRoot!.destroy();
    }
}

import { Layers, Node, Quat, isValid } from 'cc';
import type { BoardBlockSnapshot } from '../../Application/GameSnapshot';
import type { BlockDefinition, BlockID } from '../../Domain/BlockTypes';
import { BLOCK_VISUALS } from '../../Config/PresentationConfig';
import type { TableProjector } from '../TableProjector';
import { MahjongModels } from './MahjongModels';
import { MAHJONG_MODEL } from './MahjongVisualLayout';
import { getMahjongPilePose } from './MahjongPileLayout';
import type { MahjongPilePose } from './MahjongPileLayout';
import { REST_MOTION } from './MahjongEntrance';
import type { MahjongMotion } from './MahjongEntrance';

/** 中文注释：一个BlockID对应一个交互根；双块只是两个视觉子牌，不新增规则实体或物理体。 */
export class MahjongBlockView {
    readonly node: Node;
    private readonly cards: Array<ReturnType<MahjongModels['createCard']>&{faceBodies?:readonly import('cc').MeshRenderer[]}> = [];
    private bound = false;
    private faceKey = '';
    private readonly tmpQuat = new Quat();
    get currentFaceKey(): string { return this.faceKey; }
    private updateFaces(definition: BlockDefinition): void {
        const key = definition.cards.map(c => c.suit + c.rank).join('/');
        if (key === this.faceKey) return;
        // 仅牌型变化时替换子模型；共享材质仍由原场景owner管理，重开也恢复原牌。
        for (const card of this.cards) if (isValid(card.root, true)) { card.root.active = false; card.root.destroy(); }
        this.cards.length = 0;
        if(definition.cards.length===2&&this.models.art?.variants)this.cards.push(this.models.createJoined(this.lean,definition.cards));
        else for (const card of definition.cards) this.cards.push(this.models.createCard(this.lean, card));
        this.faceKey = key;
    }
    private readonly lean: Node;
    private pose: MahjongPilePose | null = null;
    private world = { x:0,y:0,z:0 };
    private unit = 0.01;
    private motion:MahjongMotion=REST_MOTION;
    private visible=false;
    readonly applyMotion=(motion:MahjongMotion):void=>{
        this.motion=motion;
        if(this.node.isValid===false)return;
        this.node.active=this.visible&&motion.visible;
        if(!this.pose)return;
        this.node.setPosition(this.world.x+motion.x*this.unit,
            this.world.y+(motion.y+motion.height*0.65)*this.unit,this.world.z+motion.height*this.unit);
        if(this.pose.rotation){const r=this.pose.rotation;this.tmpQuat.set(r[0],r[1],r[2],r[3]);this.node.setRotation(this.tmpQuat);this.lean.setRotationFromEuler(0,0,0);}else{this.node.setRotationFromEuler(0,0,this.pose.angle+motion.angle);this.lean.setRotationFromEuler(this.pose.tilt+motion.lean,0,0);}
    };
    constructor(parent: Node, private readonly models: MahjongModels, private readonly pile=false) {
        this.node = new Node('MahjongBlock'); this.node.layer = Layers.Enum.DEFAULT; parent.addChild(this.node);
        this.lean=pile?new Node('ModelLean'):this.node;
        if(pile)this.node.addChild(this.lean);
        this.lean.setRotationFromEuler(MAHJONG_MODEL.tiltDegrees, 0, 0); this.node.active = false;
    }
    bind(id: BlockID, definition: BlockDefinition): void {
        if (this.bound) throw new Error('Mahjong block already bound'); this.bound = true;
        this.node.name = 'Tile-' + id + '-' + definition.kind;
        // 中文注释：生成关由快照提供实际摆位，不查询旧888关的ID坐标。
        this.updateFaces(definition);
    }
    /** 对象池复用：保留已生成的3D牌体与同牌面子模型，避免重开/换关单帧销毁重建上百节点。 */
    rebind(id: BlockID, definition: BlockDefinition): void {
        this.bound = true;
        this.pose = null;
        this.motion = REST_MOTION;
        this.visible = false;
        this.node.active = false;
        this.node.setScale(1, 1, 1);
        this.node.name = 'Tile-' + id + '-' + definition.kind;
        this.updateFaces(definition);
    }
    recycle(): void {
        this.visible = false;
        this.pose = null;
        this.motion = REST_MOTION;
        if (isValid(this.node, true)) {
            this.node.active = false;
            this.node.setScale(1, 1, 1);
        }
    }
    render(entry: BoardBlockSnapshot, projector: TableProjector, hint = false): void {
        if (!this.bound) throw new Error('Mahjong block not bound');
        this.updateFaces(entry.definition);
        if(entry.placement.pile)this.pose=entry.placement.pile;
        this.visible=true;this.node.active = true;
        const art = projector.logicalToArt(entry.placement.x, entry.placement.y);
        const world = projector.designToWorld(art.x, art.y, (entry.placement.layer - 1) * projector.logicalToWorldScale(MAHJONG_MODEL.layerSpacing));
        this.world=this.pose?projector.designToWorld(this.pose.x,this.pose.y,this.pose.depth/100):world;
        this.unit=this.pose?projector.designToWorldScale(1):0.01;
        this.node.setPosition(this.world.x,this.world.y,this.world.z);
        const scale = (this.pose?projector.designToWorldScale(this.pose.width):projector.logicalToWorldScale(BLOCK_VISUALS.singleWidth)) / MAHJONG_MODEL.width;
        this.cards.forEach((card, i) => {
            card.root.setScale(scale, scale, scale);
            card.root.setPosition(this.cards.length === 2 ? (this.pose?projector.designToWorldScale((i===0?-1:1)*this.pose.width*0.515):projector.logicalToWorldScale((i === 0 ? -1 : 1) * MAHJONG_MODEL.doubleOffset)) : 0, 0, 0);
            // 字面是实体模型的一部分，暗牌标记不能关闭渲染；是否可见由真实姿态和深度遮挡决定。
            // 否则侧立/倒扣牌被碰翻后，会露出没有字的白色正面。
            if (card.faceBody) card.faceBody.enabled = true;
            card.faceBodies?.forEach(face=>face.enabled=true);
            for(const child of card.root.children)if(child.name.startsWith('FaceDecal-'))child.active=true;
            card.body.setSharedMaterial(this.models.bodyMaterialFor(entry.definition.cards), 0);
            // 只为表层可交互牌绘制接触阴影，省掉被覆盖的底层透明overdraw；网格仍整局复用。
            card.shadowNode.active=entry.selectable;
            card.edgeNode.active = entry.selectable && (!this.pile || hint);
            if (this.pile) {
                // 提示只贴平整正面，沿真实姿态遮挡；不放大牌体，不覆盖侧面和背面。
                if (card.edge.mesh !== card.faceMesh) {
                    card.edge.mesh = card.faceMesh;
                }
                card.edgeNode.setScale(1, 1, 1);
                card.edgeNode.setPosition(0, -MAHJONG_MODEL.thickness / 2 + .00018, 0);
                card.edge.setSharedMaterial(this.models.hintMaterial, 0);
                card.edge.shadowCastingMode = 0;
                card.edge.receiveShadow = 0;
            } else card.edge.setSharedMaterial(this.models.highlight(entry.highlight), 0);
        });
        this.applyMotion(this.motion);
    }
    setPose(pose:MahjongPilePose,projector:TableProjector):void {
        this.pose=pose;this.world=projector.designToWorld(pose.x,pose.y,pose.depth/100);this.applyMotion(REST_MOTION);
    }
    reset(): void { this.visible=false;this.node.active = false; }
    dispose(): void { if (isValid(this.node, true)) this.node.destroy(); }
}

/**
 * 桌面可选性规则。
 * 有牌桌姿态时按投影几何判断遮挡；旧关仍支持直接遮挡表和组依赖。
 */

import { bodyPolygons,pileFaces,visibleArea,frontCos,containsPileFace } from './MahjongGeometry';
import type { MahjongPilePose, PilePoint } from './MahjongGeometry';
import type { BlockID, GroupID } from './BlockTypes';
import type { RuleBlock, RulesPosition, SelectionProbe } from './GameState';

/** 阻挡组的两块都离开桌面才算移除；缺组/缺块按未满足处理。 */
function isGroupRemoved(
    position: RulesPosition,
    groupId: GroupID,
    blockById: ReadonlyMap<BlockID, RuleBlock>,
): boolean {
    const group = position.groups.find(entry => entry.definition.id === groupId);
    if (!group) return false;
    for (const blockId of group.definition.blockIds) {
        const block = blockById.get(blockId);
        if (!block || block.location === 'board') return false;
    }
    return true;
}

/** 终局/未知块/不在桌面/被遮挡/逻辑锁定均拒绝；不提交任何状态。 */
export function canSelect(position: RulesPosition, blockId: BlockID): SelectionProbe {
    if (position.phase === 'Won' || position.phase === 'Lost') {
        return { legal: false, reason: 'terminal' };
    }
    const prepared = prepare(position.blocks), blockById = prepared.byId;
    const block = blockById.get(blockId);
    if (!block) return { legal: false, reason: 'unknown-block' };
    if (block.location !== 'board') return { legal: false, reason: 'not-on-board' };
    const footprint = prepared.footprints.get(blockId);
    if (footprint) {
        let visible = prepared.exposure.get(blockId);
        if (visible === undefined) {
            const occluders: Polygon[] = [];
            for (const upper of prepared.byDepth) {
                if (!isAbove(upper, footprint)) break;
                if (overlaps(upper.bodyBounds, footprint.faceBounds)) occluders.push(...upper.body);
            }
            visible = hasExposedArea(footprint.faces, occluders);
            prepared.exposure.set(blockId, visible);
        }
        if (!visible) return { legal: false, reason: 'blocked' };
    } else if(block.placement.coveredBy!==undefined){
        for(const coveringId of block.placement.coveredBy){
            const covering=blockById.get(coveringId);
            if(!covering||covering.location==='board')return{legal:false,reason:'blocked'};
        }
    } else for (const groupId of block.placement.blockedBy) {
        if (!isGroupRemoved(position, groupId, blockById)) {
            return { legal: false, reason: 'blocked' };
        }
    }
    if (position.logicalLocks.includes(blockId)) return { legal: false, reason: 'locked' };
    return { legal: true };
}

type Polygon = readonly PilePoint[];
interface Bounds { readonly l: number; readonly r: number; readonly t: number; readonly b: number; }
interface Footprint {
    readonly depth: number;
    readonly faces: readonly Polygon[];
    readonly body: readonly Polygon[];
    readonly faceBounds: Bounds;
    readonly bodyBounds: Bounds;
}
interface PreparedBoard {
    readonly byId: ReadonlyMap<BlockID, RuleBlock>;
    readonly footprints: ReadonlyMap<BlockID, Footprint>;
    readonly byDepth: readonly Footprint[];
    readonly exposure: Map<BlockID, boolean>;
}

const shapes = new WeakMap<MahjongPilePose, Map<number, Footprint>>();
const preparedPositions = new WeakMap<RulesPosition['blocks'], PreparedBoard>();

function bounds(polygons: readonly Polygon[]): Bounds {
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (const points of polygons) for (const point of points) {
        l = Math.min(l, point.x);
        r = Math.max(r, point.x);
        t = Math.min(t, point.y);
        b = Math.max(b, point.y);
    }
    return { l, r, t, b };
}

function shape(pose: MahjongPilePose, count: number): Footprint {
    let variants = shapes.get(pose);
    if (!variants) { variants = new Map(); shapes.set(pose, variants); }
    let footprint = variants.get(count);
    if (!footprint) {
        const body = bodyPolygons(pose, count);
        const faces = frontCos(pose) < .35 ? body : pileFaces(pose, count).map(face => face.points);
        const bodyBounds = bounds(body);
        footprint = { depth: pose.depth, body, faces, bodyBounds, faceBounds: faces === body ? bodyBounds : bounds(faces) };
        variants.set(count, footprint);
    }
    return footprint;
}

function overlaps(a: Bounds, b: Bounds): boolean {
    return a.l <= b.r && a.r >= b.l && a.t <= b.b && a.b >= b.t;
}

function isAbove(upper: Footprint, lower: Footprint): boolean {
    return upper.depth > lower.depth + 1e-6;
}

function prepare(blocks: RulesPosition['blocks']): PreparedBoard {
    const cached = preparedPositions.get(blocks);
    if (cached) return cached;
    const byId = new Map<BlockID, RuleBlock>();
    const footprints = new Map<BlockID, Footprint>();
    for (const block of blocks) {
        const id = block.definition.id;
        byId.set(id, block);
        const pose = block.placement.pile;
        if (block.location === 'board' && pose) footprints.set(id, shape(pose, block.definition.cards.length));
    }
    const byDepth = Array.from(footprints.values()).sort((a, b) => b.depth - a.depth);
    const prepared = { byId, footprints, byDepth, exposure: new Map<BlockID, boolean>() };
    preparedPositions.set(blocks, prepared);
    return prepared;
}

/** 沿同一局的牌块顺序复用露出结果；只要旧或新遮挡范围可能碰到牌面，就重新做精确判定。 */
export function inheritBoardExposure(previous: RulesPosition, next: RulesPosition): void {
    if (previous.blocks === next.blocks) return;
    const before = preparedPositions.get(previous.blocks);
    if (!before?.exposure.size) return;
    const after = prepare(next.blocks);
    const changed: Footprint[] = [];
    for (const [id, old] of before.footprints) {
        if (old !== after.footprints.get(id)) changed.push(old);
    }
    for (const [id, current] of after.footprints) {
        if (current !== before.footprints.get(id)) changed.push(current);
    }
    for (const [id, visible] of before.exposure) {
        const current = after.footprints.get(id);
        if (!current || current !== before.footprints.get(id) || after.exposure.has(id)) continue;
        if (changed.some(body => isAbove(body, current) && overlaps(body.bodyBounds, current.faceBounds))) continue;
        after.exposure.set(id, visible);
    }
}

/** 中文注释：内部点露出是正面积的直接证据；单个凸遮挡完整包含也是直接证据。其余仍做精确联合差集，不用采样猜全遮挡。 */
function hasExposedArea(faces:readonly (readonly {x:number;y:number}[])[],occluders:readonly (readonly {x:number;y:number}[])[]):boolean{
 if(!occluders.length)return true;
 const inside=(p:{x:number;y:number},poly:readonly {x:number;y:number}[])=>containsPileFace({points:poly,depth:0},p.x,p.y);
 for(const face of faces){
  const center={x:face.reduce((n,p)=>n+p.x,0)/face.length,y:face.reduce((n,p)=>n+p.y,0)/face.length};
  for(let i=0;i<face.length;i+=4){const point={x:face[i].x*.97+center.x*.03,y:face[i].y*.97+center.y*.03};if(!occluders.some(poly=>inside(point,poly)))return true;}
 }
 if(faces.every(face=>occluders.some(poly=>face.every(point=>inside(point,poly)))))return false;
 return visibleArea(faces,occluders)>1e-5;
}

/**
 * 桌面可选性规则。
 * 当前输入以固定几何生成的coveredBy直接块图判定；undefined仅供历史组锁回归，不读取动画/物理轨迹。
 */

import { bodyPolygons,pileFaces,visibleArea,frontCos,containsPileFace } from './MahjongGeometry';
import type { Placement } from './LevelDefinition';
import type { BlockID, GroupID } from './BlockTypes';
import type { RuleBlock, RulesPosition, SelectionProbe } from './GameState';

function blockMapOf(position: RulesPosition): ReadonlyMap<BlockID, RuleBlock> {
    const blockById = new Map<BlockID, RuleBlock>();
    for (const block of position.blocks) blockById.set(block.definition.id, block);
    return blockById;
}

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
    const prepared=prepare(position),blockById=prepared.byId;
    const block = blockById.get(blockId);
    if (!block) return { legal: false, reason: 'unknown-block' };
    if (block.location !== 'board') return { legal: false, reason: 'not-on-board' };
    if(block.placement.pile){
        let cache=exposureCache.get(position);if(!cache){cache=new Map();exposureCache.set(position,cache);}
        if(cache.has(blockId)){if(!cache.get(blockId))return{legal:false,reason:'blocked'};}else{
        const own=shape(block);
        const nearby=prepared.items.filter(o=>o.depth>block.placement.pile!.depth+1e-6&&o.box.l<=own.box.r&&o.box.r>=own.box.l&&o.box.t<=own.box.b&&o.box.b>=own.box.t).flatMap(o=>o.body);
        const visible=hasExposedArea(own.face,nearby);cache.set(blockId,visible);if(!visible)return{legal:false,reason:'blocked'};
        }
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

const shapes=new WeakMap<Placement,{face:readonly (readonly {x:number;y:number}[])[];body:readonly (readonly {x:number;y:number}[])[];box:{l:number;r:number;t:number;b:number}}>();
function shape(block:RuleBlock){let s=shapes.get(block.placement);if(!s){const pose=block.placement.pile!;const face=frontCos(pose)<.35?bodyPolygons(pose,block.definition.cards.length):pileFaces(pose,block.definition.cards.length).map(f=>f.points),points=face.flat();s={face,body:bodyPolygons(pose,block.definition.cards.length),box:{l:Math.min(...points.map(p=>p.x)),r:Math.max(...points.map(p=>p.x)),t:Math.min(...points.map(p=>p.y)),b:Math.max(...points.map(p=>p.y))}};shapes.set(block.placement,s);}return s;}

const exposureCache=new WeakMap<RulesPosition,Map<BlockID,boolean>>();

/** 中文注释：一次规则状态构造一次实体索引；先矩形宽相位过滤，最高层先裁剪，避免324张每次命中展开全部圆角顶点。 */
const preparedPositions=new WeakMap<RulesPosition,{byId:ReadonlyMap<BlockID,RuleBlock>;items:readonly {depth:number;body:readonly (readonly {x:number;y:number}[])[];box:{l:number;r:number;t:number;b:number}}[]}>();
function prepare(p:RulesPosition){
 let result=preparedPositions.get(p);if(result)return result;
 const items=p.blocks.filter(b=>b.location==='board'&&b.placement.pile).map(b=>{const body=shape(b).body,points=body.flat();return{depth:b.placement.pile!.depth,body,box:{l:Math.min(...points.map(p=>p.x)),r:Math.max(...points.map(p=>p.x)),t:Math.min(...points.map(p=>p.y)),b:Math.max(...points.map(p=>p.y))}};}).sort((a,b)=>b.depth-a.depth);
 result={byId:blockMapOf(p),items};preparedPositions.set(p,result);return result;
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

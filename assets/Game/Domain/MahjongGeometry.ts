import type { BlockID } from './BlockTypes';

/** 牌桌可用轮廓；发牌、道具、碰撞和输入共同使用，避开页眉/右侧道具/凑副栏。 */
export const TOOL_RAIL=Object.freeze({left:642,top:300,bottom:724});
export const PILE_PLAY_AREA=Object.freeze({left:0,right:720,top:112,bottom:1004,rail:TOOL_RAIL});

/** 中文注释：确定性麻将形体：遮挡、渲染与命中共用；不读取引擎或物理轨迹。 */
export interface MahjongPilePose {
    readonly x: number; readonly y: number; readonly angle: number;
    readonly rotation?:readonly [number,number,number,number];
    readonly tilt: number; readonly width: number; readonly depth: number;
    /** 一体双宽牌壳，与渲染共用连续形体。 */
    readonly joined?:boolean;
}
export function frontCos(pose:MahjongPilePose):number {return pose.rotation?1-2*(pose.rotation[0]**2+pose.rotation[1]**2):Math.cos(pose.tilt*Math.PI/180);}
function rotate(q:readonly number[],x:number,y:number,z:number):{x:number;y:number;z:number}{const [a,b,c,d]=q,tx=2*(b*z-c*y),ty=2*(c*x-a*z),tz=2*(a*y-b*x);return{x:x+d*tx+b*tz-c*ty,y:y+d*ty+c*tx-a*tz,z:z+d*tz+a*ty-b*tx};}
function project(pose:MahjongPilePose,x:number,y:number,z:number):{x:number;y:number}{if(pose.rotation){const v=rotate(pose.rotation,x,y,z);return{x:pose.x+v.x,y:pose.y-v.y};}const a=pose.angle*DEG,t=pose.tilt*DEG,yy=y*Math.cos(t)-z*Math.sin(t);return{x:pose.x+x*Math.cos(a)-yy*Math.sin(a),y:pose.y-x*Math.sin(a)-yy*Math.cos(a)};}
export interface PilePoint { readonly x: number; readonly y: number; }
export interface PileFace { readonly points: readonly PilePoint[]; readonly depth: number; }


const DEG=Math.PI/180;
interface BodyVertex { readonly x:number; readonly y:number; readonly z:number; }
/** 源模型的确定性圆角/倒角轮廓（米）；朝屏幕的局部轴为+Z，形体中心为原点。 */
const RING_SIZE=32;
const BODY_RINGS:readonly (readonly BodyVertex[])[]=(()=>{
    const profile:Array<{height:number;inset:number}>=[];
    for(let i=0;i<=3;i++){const a=i*Math.PI/6;profile.push({height:.0012-.0012*Math.cos(a),inset:.0012-.0012*Math.sin(a)});}
    for(let i=0;i<=4;i++){const a=i*Math.PI/8;profile.push({height:.0102+.0018*Math.sin(a),inset:.0018-.0018*Math.cos(a)});}
    return profile.map(({height,inset})=>{
        const ring:BodyVertex[]=[];
        for(const [cx,cy,start]of [[.0102,.0152,0],[-.0102,.0152,90],[-.0102,-.0152,180],[.0102,-.0152,270]])
            for(let i=0;i<=7;i++){const a=(start+i*90/7)*DEG,r=.0038-inset;ring.push({x:cx+r*Math.cos(a),y:cy+r*Math.sin(a),z:height-.006});}
        return ring;
    });
})();
interface BodyPlane extends BodyVertex { readonly d: number }
interface BodyShape {
    readonly vertices: readonly BodyVertex[];
    readonly front: readonly BodyVertex[];
    readonly planes: readonly BodyPlane[];
}
function makeBodyShape(rings: readonly (readonly BodyVertex[])[]): BodyShape {
    const planes: BodyPlane[] = [{ x: 0, y: 0, z: 1, d: .006 }, { x: 0, y: 0, z: -1, d: .006 }];
    for (let ring = 0; ring < rings.length - 1; ring++) {
        for (let i = 0; i < RING_SIZE; i++) {
            const a = rings[ring][i], b = rings[ring][(i + 1) % RING_SIZE], c = rings[ring + 1][i];
            const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
            const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
            let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
            let d = x * a.x + y * a.y + z * a.z;
            if (d < 0) { x = -x; y = -y; z = -z; d = -d; }
            const length = Math.hypot(x, y, z);
            if (length > 0) planes.push({ x: x / length, y: y / length, z: z / length, d: d / length });
        }
    }
    return { vertices: rings.flat(), front: rings[rings.length - 1], planes };
}
const SINGLE_BODY = makeBodyShape(BODY_RINGS);
// 与麻将模型一样先拓宽顶点、再求凸体平面。射线方向与原点必须处在同一套坐标里。
export const JOINED_FACE_OFFSET = .01442;
const JOINED_BODY = makeBodyShape(BODY_RINGS.map(ring =>
    ring.map(v => ({ ...v, x: v.x + Math.sign(v.x) * JOINED_FACE_OFFSET }))));
function bodyOf(pose: MahjongPilePose, count: number): BodyShape {
    return count === 2 && pose.joined ? JOINED_BODY : SINGLE_BODY;
}
function offsetsOf(pose: MahjongPilePose, count: number): readonly number[] {
    return count === 2 && !pose.joined ? [-pose.width * .515, pose.width * .515] : [0];
}
function intersectBody(planes: readonly BodyPlane[], origin: BodyVertex, direction: BodyVertex, offset: number): number {
    let near = 0, far = Infinity;
    for (const plane of planes) {
        const rest = plane.d - plane.x * (origin.x - offset) - plane.y * origin.y - plane.z * origin.z;
        const speed = plane.x * direction.x + plane.y * direction.y + plane.z * direction.z;
        if (Math.abs(speed) < 1e-12) {
            if (rest < -1e-8) return Infinity;
            continue;
        }
        const distance = rest / speed;
        if (speed < 0) near = Math.max(near, distance);
        else far = Math.min(far, distance);
        if (near > far + 1e-8) return Infinity;
    }
    return near;
}
export interface RawTilePose extends Omit<MahjongPilePose,'depth'> {readonly id:BlockID;readonly count:1|2; readonly depth?:number;}
/** 可见正面的32点圆角轮廓：先倾斜X，再旋转Z，与实际Node变换一致。 */
export function pileFaces(pose: MahjongPilePose, cardCount: number): readonly PileFace[] {
    return projectPolygons(pose, cardCount, bodyOf(pose, cardCount).front)
        .map(points => ({ points: hull(points), depth: pose.depth }));
}

function projectPolygons(pose: MahjongPilePose, count: number, vertices: readonly BodyVertex[]): PilePoint[][] {
    const scale = pose.width / .028;
    return offsetsOf(pose, count).map(offset => vertices.map(vertex =>
        project(pose, offset + vertex.x * scale, vertex.y * scale, vertex.z * scale)));
}

function bounds(pose: MahjongPilePose, count: number) {
    const points = projectPolygons(pose, count, bodyOf(pose, count).vertices).flat();
    return { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
        top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)) };
}
function depthSize(pose:MahjongPilePose):number {
    const t=Math.abs(pose.tilt)*DEG;
    return pose.width/0.028*(0.038*Math.abs(Math.sin(t))+0.012*Math.abs(Math.cos(t)));
}


function cross(a:PilePoint,b:PilePoint,c:PilePoint):number{return(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);}
export function polygonOverlap(a:readonly PilePoint[],b:readonly PilePoint[]):boolean{
    // 凸多边形SAT；只接边不算遮挡，微小浮点误差不制造一条锁。
    for(const p of [a,b])for(let i=0;i<p.length;i++){
        const u=p[i],v=p[(i+1)%p.length],nx=-(v.y-u.y),ny=v.x-u.x;
        let amin=Infinity,amax=-Infinity,bmin=Infinity,bmax=-Infinity;
        for(const q of a){const d=q.x*nx+q.y*ny;amin=Math.min(amin,d);amax=Math.max(amax,d);}
        for(const q of b){const d=q.x*nx+q.y*ny;bmin=Math.min(bmin,d);bmax=Math.max(bmax,d);}
        if(Math.min(amax,bmax)-Math.max(amin,bmin)<=0.02*Math.hypot(nx,ny))return false;
    }
    return true;
}
function hull(points:PilePoint[]):PilePoint[]{
    const p=points.sort((a,b)=>a.x-b.x||a.y-b.y),lower:PilePoint[]=[],upper:PilePoint[]=[];
    for(const q of p){while(lower.length>1&&cross(lower[lower.length-2],lower[lower.length-1],q)<=0)lower.pop();lower.push(q);}
    for(let i=p.length-1;i>=0;i--){const q=p[i];while(upper.length>1&&cross(upper[upper.length-2],upper[upper.length-1],q)<=0)upper.pop();upper.push(q);}
    lower.pop();upper.pop();return lower.concat(upper);
}
export function bodyPolygons(pose: MahjongPilePose, count: number): readonly (readonly PilePoint[])[] {
    return projectPolygons(pose, count, bodyOf(pose, count).vertices).map(hull);
}
export class MahjongGeometry {
    private readonly poses=new Map<BlockID,MahjongPilePose>();
    private readonly counts=new Map<BlockID,number>();
    private readonly shapes=new Map<BlockID,{pose:MahjongPilePose;box:ReturnType<typeof bounds>;c:number;s:number;ct:number;st:number;offsets:readonly number[];body:BodyShape}>();
    constructor(raw:readonly RawTilePose[],table:{left:number;right:number;top:number;bottom:number}){
        const placed:{pose:MahjongPilePose;box:ReturnType<typeof bounds>}[]=[];
        for(const entry of raw){
            let pose:MahjongPilePose={...entry,depth:entry.depth??0};
            if(entry.depth===undefined)pose=containPilePose(pose,entry.count,table);
            const box=bounds(pose,entry.count);let depth=depthSize(pose)/2;
            if(entry.depth===undefined)for(const p of placed)if(box.left<p.box.right+8&&box.right>p.box.left-8&&box.top<p.box.bottom+8&&box.bottom>p.box.top-8)
                depth=Math.max(depth,p.pose.depth+(depthSize(pose)+depthSize(p.pose))/2+8);
            pose=Object.freeze(entry.depth===undefined?{...pose,depth}:{...entry,depth:entry.depth});this.poses.set(entry.id,pose);this.counts.set(entry.id,entry.count);placed.push({pose,box});
            this.shapes.set(entry.id,{pose,box,c:Math.cos(pose.angle*DEG),s:Math.sin(pose.angle*DEG),ct:Math.cos(pose.tilt*DEG),st:Math.sin(pose.tilt*DEG),offsets:offsetsOf(pose,entry.count),body:bodyOf(pose,entry.count)});
        }
    }
    getPose(id:BlockID):MahjongPilePose{const p=this.poses.get(id);if(!p)throw new Error('Unknown pile BlockID: '+id);return p;}
    coveringGraph():ReadonlyMap<BlockID,readonly BlockID[]>{
        const graph=new Map<BlockID,readonly BlockID[]>();
        // 每关只算一次各块圆角投影，不在两两比较或每帧重复生成轮廓。
        const bodies=new Map(Array.from(this.poses,([id,p])=>[id,bodyPolygons(p,this.counts.get(id)!)]));
        for(const [id,pose]of this.poses){
            const faces=pileFaces(pose,this.counts.get(id)!),covers:BlockID[]=[];
            for(const [other,upper]of this.poses){
                if(id===other||upper.depth<=pose.depth)continue;
                if(faces.some(f=>bodies.get(other)!.some(b=>polygonOverlap(f.points,b))))covers.push(other);
            }
            graph.set(id,Object.freeze(covers.sort()));
        }
        return graph;
    }
    hit(blocks:readonly {definition:{id:BlockID}}[],x:number,y:number):BlockID|null{
        if(!Number.isFinite(x)||!Number.isFinite(y))return null;
        let selected:BlockID|null=null,depth=-Infinity;
        for(const block of blocks){
            const shape=this.shapes.get(block.definition.id);if(!shape)continue;
            if(x<shape.box.left||x>shape.box.right||y<shape.box.top||y>shape.box.bottom)continue;
            const pose = shape.pose, scale = pose.width / .028;
            const dx = (x - pose.x) / scale, dy = (pose.y - y) / scale, dz = 4096 / scale;
            let origin: BodyVertex, direction: BodyVertex;
            if (pose.rotation) {
                const [qx, qy, qz, qw] = pose.rotation, inverse = [-qx, -qy, -qz, qw];
                origin = rotate(inverse, dx, dy, dz);
                direction = rotate(inverse, 0, 0, -1);
            } else {
                const unrotatedY = -dx * shape.s + dy * shape.c;
                origin = { x: dx * shape.c + dy * shape.s, y: unrotatedY * shape.ct + dz * shape.st,
                    z: -unrotatedY * shape.st + dz * shape.ct };
                direction = { x: 0, y: -shape.st, z: -shape.ct };
            }
            for (const offset of shape.offsets) {
                const near = intersectBody(shape.body.planes, origin, direction, offset / scale);
                const hitDepth = pose.depth + 4096 - near * scale;
                if (hitDepth > depth) {
                    selected = block.definition.id;
                    depth = hitDepth;
                }
            }
        }
        return selected;
    }
}
export function containsPileFace(face:PileFace,x:number,y:number):boolean {
    let positive=false,negative=false;
    for(let i=0;i<face.points.length;i++){
        const a=face.points[i],b=face.points[(i+1)%face.points.length];
        const cross=(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);
        positive ||= cross>0.0001;negative ||= cross< -0.0001;
        if(positive&&negative)return false;
    }
    return true;
}


/** 凸多边形差集：依次保留裁剪半平面外部，支持多块联合全遮挡，不按遮挡者个数猜测。 */
function area(poly:readonly PilePoint[]):number {let a=0;for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];a+=p.x*q.y-q.x*p.y;}return a/2;}
function cut(poly:readonly PilePoint[],a:PilePoint,b:PilePoint,sign:number,inside:boolean):PilePoint[]{
 const out:PilePoint[]=[];if(!poly.length)return out;
 for(let i=0;i<poly.length;i++){
  const p=poly[i],q=poly[(i+1)%poly.length],dp=cross(a,b,p)*sign,dq=cross(a,b,q)*sign;
  const ip=inside?dp>=0:dp<=0,iq=inside?dq>=0:dq<=0;
  if(ip)out.push(p);if(ip!==iq){const t=dp/(dp-dq);out.push({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});}
 }return out;
}
export function visibleArea(faces:readonly (readonly PilePoint[])[],occluders:readonly (readonly PilePoint[])[]):number{
 let pieces=faces.map(p=>Array.from(p));
 for(const occ of occluders){const next:PilePoint[][]=[],sign=area(occ)>=0?1:-1;
  for(const piece of pieces){let rest=piece;for(let i=0;i<occ.length&&rest.length>=3;i++){
   const a=occ[i],b=occ[(i+1)%occ.length],outside=cut(rest,a,b,sign,false);if(outside.length>=3&&Math.abs(area(outside))>1e-7)next.push(outside);
   rest=cut(rest,a,b,sign,true);
  }}pieces=next;if(!pieces.length)return 0;
 }return pieces.reduce((n,p)=>n+Math.abs(area(p)),0);
}

/** 中文注释：生成和手写运动共用完整实体边界，路线证明前即约束在石头区域，避免开场二次夹紧改变已验证布局。 */
export function containPilePose(pose:MahjongPilePose,count:number,table:{left:number;right:number;top:number;bottom:number;rail?:typeof TOOL_RAIL}):MahjongPilePose{
 const box=bounds(pose,count);
 const dy=Math.max(0,table.top-box.top)-Math.max(0,box.bottom-table.bottom);
 // 按整块旋转后的投影避让道具栏，右上、右下仍可铺到屏幕边。
 const rail=table.rail;
 const right=rail&&box.bottom+dy>rail.top&&box.top+dy<rail.bottom?Math.min(table.right,rail.left):table.right;
 return{...pose,x:pose.x+Math.max(0,table.left-box.left)-Math.max(0,box.right-right),y:pose.y+dy};
}

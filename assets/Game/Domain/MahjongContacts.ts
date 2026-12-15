import {containPilePose,PILE_PLAY_AREA} from './MahjongGeometry';
import type {MahjongPilePose} from './MahjongGeometry';
export interface ContactTile {readonly id:string;readonly count:1|2;readonly pose:MahjongPilePose;readonly order?:number;}
export interface ContactWorkspace {boxes:Map<string,{key:string;box:TileBox}>;pairs:Map<string,{a:readonly V[];b:readonly V[];planes:readonly {n:V;r:number}[];dx?:number;dy?:number;window?:readonly [number,number]|null}>;}
export const contactWorkspace=():ContactWorkspace=>({boxes:new Map(),pairs:new Map()});
type V=readonly [number,number,number];
export interface TileBox {readonly tile:ContactTile;readonly axes:readonly V[];readonly half:V;readonly radius:V;}
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const radius=(b:TileBox,n:V)=>b.half.reduce((s,h,i)=>s+h*Math.abs(dot(b.axes[i],n)),0);
export const TABLE_COLLIDER_SKIN=5;
/** 中文注释：规则验交只用模型实体；碰撞壳只能由调用方显式选择。 */
export function tileBox(tile:ContactTile):TileBox{return tileBoxWithSkin(tile,0);}
export function tileBoxWithSkin(tile:ContactTile,skin:number):TileBox{
 const p=tile.pose,r=Math.PI/180,a=p.angle*r,t=p.tilt*r;
 let axes:V[]=[[Math.cos(a),Math.sin(a),0],[-Math.sin(a)*Math.cos(t),Math.cos(a)*Math.cos(t),Math.sin(t)],[Math.sin(a)*Math.sin(t),-Math.cos(a)*Math.sin(t),Math.cos(t)]];
 if(p.rotation){const [x,y,z,w]=p.rotation;axes=[[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)],[2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)],[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]];}
 const half:V=[p.width*(tile.count===2?1.015:.5)+skin*.5,p.width*19/28+skin*.5,p.width*6/28+skin*.5];
 const box:TileBox={tile,axes,half,radius:[0,0,0]};return{...box,radius:[radius(box,[1,0,0]),radius(box,[0,1,0]),radius(box,[0,0,1])]};
}
/** 15轴SAT：返回沿Z相交的中心间距开区间；空则任何高度都不会相撞。 */
export function verticalContactWindow(a:TileBox,b:TileBox,workspace?:ContactWorkspace):readonly [number,number]|null{
 const dx=b.tile.pose.x-a.tile.pose.x,dy=a.tile.pose.y-b.tile.pose.y;
 const key=a.tile.id+'|'+b.tile.id;let cached=workspace?.pairs.get(key);
 if(!cached||cached.a!==a.axes||cached.b!==b.axes){const axes:V[]=[...a.axes,...b.axes];for(const u of a.axes)for(const v of b.axes)axes.push(cross(u,v));cached={a:a.axes,b:b.axes,planes:axes.filter(n=>Math.hypot(...n)>1e-8).map(n=>({n,r:radius(a,n)+radius(b,n)}))};workspace?.pairs.set(key,cached);}
 if(cached.dx===dx&&cached.dy===dy&&cached.window!==undefined)return cached.window;
 const done=(w:readonly [number,number]|null)=>{cached!.dx=dx;cached!.dy=dy;cached!.window=w;return w;};
 let lo=-Infinity,hi=Infinity;
 for(const {n,r} of cached.planes){const lateral=dx*n[0]+dy*n[1];
  if(Math.abs(n[2])<1e-9){if(Math.abs(lateral)>=r-1e-7)return done(null);continue;}
  const x=(-r-lateral)/n[2],y=(r-lateral)/n[2];lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));if(lo>=hi-1e-7)return done(null);
 }return done([lo,hi]);
}
export function boxesIntersect(a:ContactTile,b:ContactTile,tolerance=.001):boolean{
 return boxIntersection(tileBox(a),tileBox(b),tolerance);
}
/** 中文注释：验交容差沿单位分离轴计量，不能沿Z窗口计量；近乎竖直接触会放大浮点误差。 */
function boxIntersection(a:TileBox,b:TileBox,tolerance:number):boolean{
 const p:V=[b.tile.pose.x-a.tile.pose.x,a.tile.pose.y-b.tile.pose.y,b.tile.pose.depth-a.tile.pose.depth];
 const separates=(n:V)=>{const length=Math.hypot(...n);return length>1e-8&&Math.abs(dot(p,n))>=radius(a,n)+radius(b,n)-tolerance*length;};
 for(const n of a.axes)if(separates(n))return false;
 for(const n of b.axes)if(separates(n))return false;
 for(const u of a.axes)for(const v of b.axes)if(separates(cross(u,v)))return false;
 return true;
}
export interface SupportPlan {readonly tiles:readonly ContactTile[];readonly contacts:readonly {lower:string;upper:string;gap:number}[];readonly candidates:number;}
/** 中文注释：空间网格宽相位覆盖全部牌；固定深度顺序建立无环支撑图，不按前24个截断。 */
export function supportPlan(input:readonly ContactTile[],keepHeight=false,workspace?:ContactWorkspace,floorTilt=0):SupportPlan{
 const tiles=input.slice().sort((a,b)=>(a.order??a.pose.depth)-(b.order??b.pose.depth)||a.id.localeCompare(b.id)),boxes=tiles.map(tile=>{if(!workspace)return tileBox(tile);const p=tile.pose,key=[tile.count,p.width,p.angle,p.tilt,p.joined,p.rotation?.join(',')].join('|'),old=workspace.boxes.get(tile.id);if(old?.key===key)return{...old.box,tile};const box=tileBox(tile);workspace.boxes.set(tile.id,{key,box});return box;}),grid=new Map<string,number[]>(),pairs=new Set<number>();let candidates=0;
 for(let i=0;i<boxes.length;i++){
  const b=boxes[i],p=b.tile.pose;for(let x=Math.floor((p.x-b.radius[0])/160);x<=Math.floor((p.x+b.radius[0])/160);x++)for(let y=Math.floor((p.y-b.radius[1])/160);y<=Math.floor((p.y+b.radius[1])/160);y++){
   const key=x+','+y,list=grid.get(key)??[];for(const j of list)pairs.add(j*tiles.length+i);list.push(i);grid.set(key,list);
  }
 }
 const incoming=tiles.map(()=>[] as {index:number;gap:number}[]),contacts:{lower:string;upper:string;gap:number}[]=[];
 for(const pair of pairs){const i=Math.floor(pair/tiles.length),j=pair%tiles.length,a=boxes[i],b=boxes[j];candidates++;
  if(Math.abs(a.tile.pose.x-b.tile.pose.x)>=a.radius[0]+b.radius[0]||Math.abs(a.tile.pose.y-b.tile.pose.y)>=a.radius[1]+b.radius[1])continue;
  const window=verticalContactWindow(a,b,workspace);if(!window)continue;const gap=Math.max(.25,window[1]+.08);incoming[j].push({index:i,gap});contacts.push({lower:tiles[i].id,upper:tiles[j].id,gap});
 }
 const result:ContactTile[]=[];
 for(let i=0;i<tiles.length;i++){const t=floorTilt*Math.PI/180;let depth=-(tiles[i].pose.y-TABLE_FLOOR_ORIGIN_Y)*Math.tan(t)+radius(boxes[i],[0,-Math.sin(t),Math.cos(t)])/Math.cos(t)+.08;if(keepHeight)depth=Math.max(depth,tiles[i].pose.depth);
  for(const edge of incoming[i])depth=Math.max(depth,result[edge.index].pose.depth+edge.gap);
  result.push({...tiles[i],pose:{...tiles[i].pose,depth}});
 }return{tiles:result,contacts,candidates};
}

/** 中文注释：牌桌视角倾斜18度，物理支撑平面和渲染旋转共用，避免落平后看不见厚度。 */
export const TABLE_VIEW_TILT=-18;
/** 扩展可用边界不移动原支撑平面，所有落地高度共用此原点。 */
export const TABLE_FLOOR_ORIGIN_Y=184;
export function tableRotation(angle:number,tilt:number):readonly [number,number,number,number]{
 const r=Math.PI/360,a=TABLE_VIEW_TILT*r,b=angle*r,c=tilt*r;
 const x=Math.sin(a)*Math.cos(b),y=-Math.sin(a)*Math.sin(b),z=Math.cos(a)*Math.sin(b),w=Math.cos(a)*Math.cos(b);
 return [x*Math.cos(c)+w*Math.sin(c),y*Math.cos(c)+z*Math.sin(c),z*Math.cos(c)-y*Math.sin(c),w*Math.cos(c)-x*Math.sin(c)];
}
/** 中文注释：旧angle/tilt仍供残局生成使用，须与实际四元数同步；完整命中仍使用原四元数。 */
export function tableAngles(rotation:readonly [number,number,number,number]):{angle:number;tilt:number}{
 const [x,y,z,w]=rotation,t=TABLE_VIEW_TILT*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
 const axisX:V=[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)];
 const axisY:V=[2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)];
 const axisZ:V=[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)];
 return{angle:Math.atan2(c*axisX[1]+s*axisX[2],axisX[0])*180/Math.PI,tilt:Math.atan2(-s*axisY[1]+c*axisY[2],-s*axisZ[1]+c*axisZ[2])*180/Math.PI};
}
/** 中文注释：手写静力平衡近似。无支撑的斜牌落平，侧立牌承重时倒扣，
 * 悬臂单点支撑将重心移回承托面。有限轮次+空间网格，不接入引擎刚体。
 * 隐藏牌只侧立/倒扣，不因姿态修正泄露牌面。 */
export function gravityRestPlan(input:readonly ContactTile[],workspace?:ContactWorkspace):SupportPlan {
 const area=PILE_PLAY_AREA;
 let current=input.map(t=>{const a=((t.pose.tilt%360)+360)%360,tilt=a>50&&a<130?90:a>230&&a<310?-90:Math.cos(a*Math.PI/180)<0?180:0;
  return {...t,pose:containPilePose({...t.pose,rotation:tableRotation(t.pose.angle,tilt),tilt},t.count,area)};
 });
 let plan=supportPlan(current,false,workspace,TABLE_VIEW_TILT);
 const topple=new Set<string>();
 const byId=new Map(plan.tiles.map(t=>[t.id,t]));
 for(const c of plan.contacts){const lower=byId.get(c.lower)!,upper=byId.get(c.upper)!;
  if(Math.abs(Math.abs(lower.pose.tilt)-90)<1&&Math.abs(upper.pose.depth-lower.pose.depth-c.gap)<.2)topple.add(lower.id);
 }
 if(topple.size){current=current.map(t=>topple.has(t.id)?{...t,pose:containPilePose({...t.pose,tilt:180,rotation:tableRotation(t.pose.angle,180)},t.count,area)}:t);plan=supportPlan(current,false,workspace,TABLE_VIEW_TILT);}
 // 中文注释：只处理实际承重接触，不让邻牌受到无缘由的上抛冲量。
 for(let pass=0;pass<3;pass++){
  const map=new Map(plan.tiles.map(t=>[t.id,t])),supports=new Map<string,ContactTile[]>();
  for(const c of plan.contacts){const lower=map.get(c.lower)!,upper=map.get(c.upper)!;
   if(Math.abs(upper.pose.depth-lower.pose.depth-c.gap)<.2){const list=supports.get(c.upper)??[];list.push(lower);supports.set(c.upper,list);}
  }
  let shifted=false;
  current=plan.tiles.map(t=>{
   const under=supports.get(t.id);if(!under?.length||Math.abs(Math.abs(t.pose.tilt)-90)<1)return t;
   const contains=under.some(b=>{const a=b.pose.angle*Math.PI/180,dx=t.pose.x-b.pose.x,dy=b.pose.y-t.pose.y,box=tileBox(b);return Math.abs(dx*Math.cos(a)+dy*Math.sin(a))<box.half[0]*.85&&Math.abs(-dx*Math.sin(a)+dy*Math.cos(a))<box.radius[1]*.85;});
   if(contains)return t;
   const x=under.reduce((n,b)=>n+b.pose.x,0)/under.length,y=under.reduce((n,b)=>n+b.pose.y,0)/under.length,dx=x-t.pose.x,dy=y-t.pose.y,d=Math.hypot(dx,dy);if(d<1)return t;
   const scale=Math.min(1,t.pose.width*.22/d);shifted=true;
   return {...t,pose:containPilePose({...t.pose,x:t.pose.x+dx*scale,y:t.pose.y+dy*scale},t.count,area)};
  });
  if(!shifted)break;plan=supportPlan(current,false,workspace,TABLE_VIEW_TILT);
 }
 return plan;
}

/** 中文注释：验证真实引擎落点只判实体相交，不把“能按固定Z顺序堆起来”误当成合法性。
 * 倾斜/侧立实体可能中心较高但相交区间在下方；排序堆叠会错误抬升无碰撞的真实姿态。 */
export function hasTileIntersections(input:readonly ContactTile[],tolerance=.001):boolean{
 const boxes=input.map(tileBox).sort((a,b)=>(a.tile.pose.x-a.radius[0])-(b.tile.pose.x-b.radius[0]));
 for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
  const a=boxes[i],b=boxes[j];if(b.tile.pose.x-b.radius[0]>=a.tile.pose.x+a.radius[0])break;
  if(Math.abs(a.tile.pose.y-b.tile.pose.y)>=a.radius[1]+b.radius[1]||Math.abs(a.tile.pose.depth-b.tile.pose.depth)>=a.radius[2]+b.radius[2])continue;
  if(boxIntersection(a,b,tolerance))return true;
 }return false;
}

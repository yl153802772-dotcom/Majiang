import {containPilePose} from '../../Domain/MahjongGeometry';
import type {MahjongPilePose} from '../../Domain/MahjongGeometry';
import {supportPlan,gravityRestPlan,contactWorkspace,tableRotation,TABLE_VIEW_TILT} from '../../Domain/MahjongContacts';
import type {BlockID} from '../../Domain/BlockTypes';
import {PerimeterMahjongDeal} from './MahjongEntrance';
import type {MahjongDealPattern,MahjongDealCue} from './MahjongEntrance';
export const STONE_AREA=Object.freeze({left:28,right:622,top:184,bottom:978});
export interface RigidTile {preserveLayout?:boolean;id:BlockID;count:1|2;pose:MahjongPilePose;apply:(pose:MahjongPilePose,visible?:boolean)=>void;}
interface Body {rank:number;tile:RigidTile;target:MahjongPilePose;pose:MahjongPilePose;home:MahjongPilePose;cue:MahjongDealCue;released:boolean;velocity:number;age:number;sleep:boolean;impacts:number;rock:number;}
/** 中文注释：手写受限碰撞/支撑；开场沿外圈逐张发牌，不启用全场引擎刚体。 */
export class MahjongRigidTable {
 private workspace=contactWorkspace();
 private bodies=new Map<BlockID,Body>();
 private moving=false;private paused=false;private elapsed=0;private clock=0;private accumulator=0;
 private opening=false;private candidateCount=0;private impacts=0;private steps=0;
 constructor(_parent:unknown,_projector:unknown,private readonly pattern:MahjongDealPattern=new PerimeterMahjongDeal()){}
 get running(){return this.moving;}
 isRevealed(id:BlockID):boolean{return this.bodies.get(id)?.released??false;}
 get stats(){const all=Array.from(this.bodies.values());return{bodies:all.length,active:all.filter(b=>b.released&&!b.sleep).length,pending:all.filter(b=>!b.released).length,candidates:this.candidateCount,impacts:this.impacts,steps:this.steps,opening:this.opening};}
 start(tiles:readonly RigidTile[],opening=true){
  this.clear();this.paused=false;this.opening=opening;
  const contained=tiles.map(t=>({id:t.id,count:t.count,pose:containPilePose(t.pose,t.count,STONE_AREA)}));
  const stable=gravityRestPlan(contained,this.workspace),ranks=new Map(stable.tiles.map((t,i)=>[t.id,i]));
  const originals=new Map(tiles.map(t=>[t.id,t])),poses=new Map(stable.tiles.map(t=>[t.id,t.pose]));
  const planned=this.pattern.plan(contained.map(t=>({id:t.id,x:t.pose.x,y:t.pose.y})));
  // 中文注释：胡牌残局重组只做短落稳，不重复整局开场，也不把长动画插进连续操作。
  const cues=opening?planned:planned.map(c=>({...c,delay:0,spin:0,slideX:0,slideY:0}));
  if(cues.length!==tiles.length||new Set(cues.map(c=>c.id)).size!==tiles.length||cues.some(c=>!originals.has(c.id)||!Number.isFinite(c.delay)||c.delay<0||c.delay>3||![c.spin,c.slideX,c.slideY].every(Number.isFinite)||Math.abs(c.spin)>90||Math.hypot(c.slideX,c.slideY)>200))throw Error('Invalid mahjong deal plan');
  for(const [rank,cue]of cues.entries()){
   const tile=originals.get(cue.id)!,target=poses.get(cue.id)!;
   const body:Body={rank:ranks.get(cue.id)!,tile,target,home:target,pose:target,cue,released:false,velocity:0,age:0,sleep:false,impacts:0,rock:0};
   this.bodies.set(tile.id,body);tile.apply(target,false);
  }
  this.begin();
 }
 private begin(){this.moving=true;this.elapsed=0;this.clock=0;this.accumulator=0;}
 /** 新牌落下时，仅已发出的牌参与支撑，不能被尚未出现的牌托在半空。 */
 private replan(relax=false){
  const active=Array.from(this.bodies.values()).filter(b=>b.released);
  const input=active.map(b=>({id:b.tile.id,count:b.tile.count,pose:b.target,order:b.rank}));
  const plan=relax?gravityRestPlan(input,this.workspace):supportPlan(input,false,this.workspace,TABLE_VIEW_TILT);
  this.candidateCount=plan.candidates;
  for(const t of plan.tiles){const b=this.bodies.get(t.id)!;
   if(Math.abs(t.pose.depth-b.home.depth)>.1||Math.hypot(t.pose.x-b.home.x,t.pose.y-b.home.y)>.1||t.pose.tilt!==b.home.tilt){b.sleep=false;b.velocity=Math.min(0,b.velocity);}
   b.home=t.pose;
  }
 }
 remove(ids:readonly BlockID[]){
  const removed=ids.map(id=>this.bodies.get(id)).filter((b):b is Body=>!!b);for(const id of ids)this.bodies.delete(id);if(!removed.length)return;
  this.opening=false;
  // 中文注释：退场后以实际落点为新的支撑初值，不向初始发牌位置回拉。
  for(const b of this.bodies.values())b.target=b.home;
  this.replan(true);
  for(const b of this.bodies.values()){
   const near=removed.some(s=>Math.hypot(b.home.x-s.home.x,b.home.y-s.home.y)<140);
   if(!b.sleep||near){b.sleep=false;b.age=0;b.impacts=0;b.velocity=Math.min(0,b.velocity);b.rock=near?.65:0;}
  }
  this.begin();
 }
 update(dt:number):boolean{
  if(!this.moving||this.paused||!Number.isFinite(dt)||dt<=0)return false;
  this.elapsed+=Math.min(dt,.1);this.accumulator+=Math.min(dt,2/60);
  let steps=0;while(this.accumulator+1e-9>=1/60&&steps++<2){this.accumulator-=1/60;this.clock+=1/60;this.steps++;this.step(1/60);}
  const all=Array.from(this.bodies.values());
  if(this.elapsed>=(this.opening?3.6:1.65)||all.every(b=>b.released&&b.sleep)){this.finish();return true;}return false;
 }
 private step(dt:number){
  const fresh=Array.from(this.bodies.values()).filter(b=>!b.released&&b.cue.delay<=this.clock+1e-9);
  if(fresh.length){
   for(const b of fresh)b.released=true;
   this.replan();
   for(const b of fresh){const tilt=b.tile.pose.tilt;
    b.pose=containPilePose({...b.home,x:b.home.x+b.cue.slideX,y:b.home.y+b.cue.slideY,depth:b.home.depth+(this.opening?90:12),tilt,angle:b.home.angle+b.cue.spin,rotation:tableRotation(b.home.angle+b.cue.spin,tilt)},b.tile.count,STONE_AREA);
    b.velocity=-70;b.rock=b.cue.spin*.12;
   }
  }
  const active=Array.from(this.bodies.values()).filter(b=>b.released);
  const proposed=active.map(b=>{
   if(b.sleep)return{id:b.tile.id,count:b.tile.count,pose:b.pose,order:b.rank};
   b.age+=dt;b.velocity-=2100*dt;
   const depth=Math.max(b.home.depth,b.pose.depth+b.velocity*dt),lift=Math.max(0,depth-b.home.depth);
   const rocking=b.rock*Math.sin(b.age*21)*Math.exp(-b.age*10);
   const move=(from:number,to:number,speed:number)=>from+Math.sign(to-from)*Math.min(Math.abs(to-from),speed*dt);
   // 中文注释：亚像素角度量化，静止支撑的OBB轴保持缓存命中，避免324张每帧重建成千SAT平面。
   const angle=b.home.angle+Math.round((move(b.pose.angle,b.home.angle+rocking,220)-b.home.angle)*4)/4;
   const tilt=b.home.tilt+Math.round((move(b.pose.tilt,b.home.tilt,300)-b.home.tilt)*2)/2;
   const pose=containPilePose({...b.home,depth,x:move(b.pose.x,b.home.x,240),y:move(b.pose.y,b.home.y-Math.min(22,lift*.24),300),tilt,angle,rotation:tableRotation(angle,tilt)},b.tile.count,STONE_AREA);
   return{id:b.tile.id,count:b.tile.count,pose,order:b.rank};
  });
  const byId=new Map(proposed.map(p=>[p.id,p]));
  const corrected=supportPlan(proposed,true,this.workspace,TABLE_VIEW_TILT);this.candidateCount=corrected.candidates;
  for(const t of corrected.tiles){const b=this.bodies.get(t.id)!,before=b.pose.depth;b.pose=t.pose;
   const contact=t.pose.depth>byId.get(t.id)!.pose.depth+.001||Math.abs(t.pose.depth-b.home.depth)<.01;
   if(b.sleep&&Math.abs(before-t.pose.depth)>.01)b.sleep=false;
   if(!b.sleep&&contact&&b.velocity<0){if(b.impacts<2){const first=b.impacts===0;b.velocity=b.impacts++===0?-b.velocity*.10/Math.sqrt(b.tile.count):0;this.impacts++;
     if(first)for(const c of corrected.contacts){if(c.upper!==t.id)continue;const lower=this.bodies.get(c.lower);if(!lower||Math.abs(t.pose.depth-lower.pose.depth-c.gap)>.3)continue;lower.sleep=false;lower.age=0;lower.velocity=Math.min(0,lower.velocity);lower.rock=(t.pose.x>=lower.pose.x?1:-1)*Math.min(1.4,.8*b.tile.count/lower.tile.count);}}else b.velocity=0;}
   if(b.age>.38&&Math.abs(b.pose.tilt-b.home.tilt)<.01&&Math.abs(b.pose.angle-b.home.angle)<.05&&Math.hypot(b.pose.x-b.home.x,b.pose.y-b.home.y)<.1&&Math.abs(b.pose.depth-b.home.depth)<.02&&Math.abs(b.velocity)<3){b.sleep=true;b.velocity=0;}
   b.tile.apply(b.pose,true);
  }
 }
 private finish(){
  for(const b of this.bodies.values())b.released=true;
  this.replan();
  for(const b of this.bodies.values()){b.pose=b.home;b.target=b.home;b.sleep=true;b.velocity=0;b.tile.apply(b.pose,true);}
  this.moving=false;this.opening=false;this.accumulator=0;
 }
 poses():readonly {id:BlockID;pose:MahjongPilePose}[]{return Array.from(this.bodies,([id,b])=>({id,pose:{...b.pose}}));}
 pause(){this.paused=true;}
 resume(){this.paused=false;}
 clear(){this.workspace=contactWorkspace();this.bodies.clear();this.moving=false;this.opening=false;this.accumulator=0;this.clock=0;this.impacts=0;this.steps=0;}
 dispose(){this.clear();}
}

import type { MahjongMotion } from './MahjongEntrance';
import { REST_MOTION } from './MahjongEntrance';
export interface NeighbourTarget { readonly id:string;readonly x:number;readonly y:number;readonly depth:number;readonly apply:(motion:MahjongMotion)=>void; }
interface Body { target:NeighbourTarget; h:number;v:number;age:number;side:number;impacts:number; }
/** 取牌冲量带动近邻：有重力、支撑碰撞和阻尼，固定步进；落定回到权威摆位。 */
export class MahjongNeighbourMotion {
 private bodies:Body[]=[];private accumulator=0;private elapsed=0;
 get running(){return this.bodies.length>0;}
 get active(){return this.bodies.length;}
 start(removed:readonly NeighbourTarget[],remaining:readonly NeighbourTarget[]):void{
  this.finish();
  const candidates=remaining.map(target=>{
   let distance=Infinity,side=1;
   for(const source of removed){const d=Math.hypot(source.x-target.x,source.y-target.y);if(d<distance){distance=d;side=target.x<source.x?-1:1;}}
   return{target,distance,side};
  }).filter(t=>t.distance<155).sort((a,b)=>a.distance-b.distance||a.target.id.localeCompare(b.target.id)).slice(0,12);
  this.bodies=candidates.map(t=>({target:t.target,h:0,v:95*(1-t.distance/220),age:0,side:t.side,impacts:0}));
 }
 update(dt:number):void{
  if(!Number.isFinite(dt)||dt<=0)return;
  this.elapsed+=Math.min(dt,.25);if(this.elapsed>=.65){this.finish();return;}
  this.accumulator+=Math.min(dt,2/60);let steps=0;
  while(this.accumulator>=1/60&&steps++<2){this.accumulator-=1/60;
   for(let i=this.bodies.length-1;i>=0;i--){const b=this.bodies[i];b.age+=1/60;b.v-=650/60;b.h+=b.v/60;
    if(b.h<0){b.h=0;b.v=-b.v*.18;b.impacts++;}
    if(b.age>=.55||b.impacts>=2){b.target.apply(REST_MOTION);this.bodies.splice(i,1);continue;}
    const fall=Math.exp(-b.age*8);
    b.target.apply({visible:true,x:b.side*Math.sin(b.age*16)*3*fall,y:0,height:b.h,angle:b.side*Math.sin(b.age*17)*4*fall,lean:Math.sin(b.age*18)*6*fall});
   }
  }
 }
 finish():void{for(const b of this.bodies)b.target.apply(REST_MOTION);this.bodies=[];this.accumulator=0;this.elapsed=0;}
 dispose():void{this.finish();}
}

/** 直接运行实际EngineMahjongTable的洗牌调度。静态引擎端口替身不代表微信/Bullet验收。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module,{createRequire}from'node:module';
import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
class Vec3{constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z});}set(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;return this;}clone(){return new Vec3(this.x,this.y,this.z);}}
class Quat{constructor(x=0,y=0,z=0,w=1){Object.assign(this,{x,y,z,w});}set(x=0,y=0,z=0,w=1){this.x=x;this.y=y;this.z=z;this.w=w;return this;}}
class Node{constructor(name=''){this.name=name;this.children=[];this.components=[];this.isValid=true;this.hasChangedFlags=0;}addChild(n){this.children.push(n);n.scene=this.scene??this;}setWorldPosition(v){this.worldPosition=v;}setWorldRotation(q){this.worldRotation=q;}addComponent(C){const c=new C();c.node=this;this.components.push(c);return c;}getComponentsInChildren(C){return this.components.filter(c=>c instanceof C).concat(this.children.flatMap(n=>n.getComponentsInChildren(C)));}destroy(){this.isValid=false;}}
class RigidBody{setMask(){}setLinearVelocity(){}setAngularVelocity(){}clearState(){}}
class BoxCollider{on(){}off(){}}
class PhysicsMaterial{destroy(){this.isValid=false;}}
const system={gravity:new Vec3(),autoSimulation:true,fixedTimeStep:1/60,maxSubSteps:2,physicsWorld:{},syncSceneToPhysics(){},step(){throw Error('洗牌不得启动动态物理步进');}};
const cc={Node,Vec3,Quat,RigidBody,BoxCollider,PhysicsMaterial,ERigidBodyType:{DYNAMIC:1,STATIC:2},PhysicsSystem:{instance:system,PHYSICS_BUILTIN:false},isValid:o=>!!o&&o.isValid!==false};
const load=Module._load;Module._load=function(name,...args){return name==='cc'?cc:load.call(this,name,...args);};
const{PerimeterMahjongDeal}=require('../assets/Game/Presentation/Table3D/MahjongEntrance.ts');
const{EngineMahjongTable}=require('../assets/Game/Presentation/Table3D/EngineMahjongTable.ts');Module._load=load;
const projector={designToWorldScale:v=>v/100,designToWorld:(x,y,z=0)=>({x:x/100,y:y/100,z}),worldToDesign:({x,y})=>({x:x*100,y:y*100})};
const parent=new Node();parent.scene=new Node('Scene');
let cases=0,maxMs=0;
for(const count of [1,10,28,48,72,120,216])for(const fps of [60,30,10,1]){
 const visible=new Map(),goals=new Map();
 const tiles=Array.from({length:count},(_,i)=>{const pose={x:80+i%8*70,y:220+Math.floor(i/8)%9*75,depth:Math.floor(i/72)*25,angle:0,tilt:0,width:64};goals.set(String(i),pose);return{id:String(i),count:i%2?2:1,pose,apply:(p,v)=>visible.set(String(i),{pose:p,visible:v})};});
 const table=new EngineMahjongTable(parent,projector),start=performance.now();table.start(tiles,true,true);
 assert.equal(visible.size,count);assert.ok(Array.from(visible.values()).every(v=>!v.visible));
 table.pause();assert.equal(table.update(5),false);assert.equal(table.stats.simSeconds,0);table.resume();
 let elapsed=0,frames=0;
 while(table.running&&frames++<1000){elapsed+=1/fps;table.update(1/fps);assert.equal(table.stats.active,0);assert.equal(table.stats.peak,0);}
 const cues=new PerimeterMahjongDeal().plan(tiles.map(t=>({id:t.id,x:t.pose.x,y:t.pose.y}))),end=cues[cues.length-1].delay+.65;
 assert.ok(!table.running);assert.ok(elapsed>=end-1e-9&&elapsed<=end+1/fps+1e-9);
assert.equal(table.stats.pending,0);assert.equal(table.stats.bodies,count);
 for(const[id,goal]of goals){assert.equal(visible.get(id).visible,true);assert.deepEqual(visible.get(id).pose,goal);}
 assert.deepEqual(new Map(table.poses().map(t=>[t.id,t.pose])),goals);
 const originalRoot=table.root,nodes=new Map(Array.from(table.bodies,([id,b])=>[id,b.node]));
 table.start(tiles,true,true);
 assert.equal(table.root,originalRoot);assert.equal(visible.get(tiles[0].id).visible,false);
 table.update(.1);assert.ok(Array.from(visible.values()).some(v=>!v.visible)||count===1);
 for(let t=0;t<12;t++)table.update(1);
 for(const[id,node]of nodes)assert.equal(table.bodies.get(id).node,node,'洗牌不得重建现有原生碰撞体');
 assert.deepEqual(new Map(table.poses().map(t=>[t.id,t.pose])),goals);
 table.dispose();assert.deepEqual(EngineMahjongTable.counts(),{tables:0,bodies:0});assert.equal(system.autoSimulation,true);
 maxMs=Math.max(maxMs,performance.now()-start);cases++;
}
// 中途退出、重复洗牌均释放上一轮代理；慢帧一次补齐所有到期牌，无串行出生积压。
const table=new EngineMahjongTable(parent,projector),tile={id:'keep',count:2,pose:{x:200,y:300,depth:0,angle:0,tilt:0,width:64},apply(){}};
for(let i=0;i<10;i++){table.start([tile],true,true);table.update(.1);assert.deepEqual(EngineMahjongTable.counts(),{tables:1,bodies:1});}
table.dispose();assert.equal(table.update(1),false);assert.deepEqual(EngineMahjongTable.counts(),{tables:0,bodies:0});
console.log(JSON.stringify({cases,cards:'1–216 blocks (including joined tiles)',fps:[60,30,10,1],cadence:"Dec9 progressive reveal + .65s per tile",maxTestExecutionMs:Math.round(maxMs),reuse:'same native nodes and final poses',paused:'no progression',cleanup:'passed',engine:'static port substitute, not Bullet or WeChat'}));

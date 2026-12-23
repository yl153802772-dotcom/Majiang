import {BoxCollider,ERigidBodyType,isValid,Node,PhysicsMaterial,PhysicsSystem,Quat,RigidBody,Vec3} from 'cc';
import type {ICollisionEvent} from 'cc';
import type {BlockID} from '../../Domain/BlockTypes';
import {containPilePose,PILE_PLAY_AREA} from '../../Domain/MahjongGeometry';
import type {MahjongPilePose} from '../../Domain/MahjongGeometry';
import {boxesIntersect,supportPlan,tableAngles,tableRotation,tileBox,tileBoxWithSkin,verticalContactWindow,TABLE_VIEW_TILT,TABLE_COLLIDER_SKIN,TABLE_FLOOR_ORIGIN_Y} from '../../Domain/MahjongContacts';
import {PerimeterMahjongDeal} from './MahjongEntrance';
import type {MahjongDealCue} from './MahjongEntrance';
import type {RigidTile} from './MahjongRigidTable';
type EngineTile=RigidTile&{readonly concealed?:'back'|'edge'};
import type {TableProjector} from '../TableProjector';
import {SHUFFLE_PRESENTATION} from '../../Config/PresentationConfig';

// 中文注释：物理代理采用10倍单位，降低Bullet固定接触余量相对牌面的误差；渲染/规则仍原单位。
// SUBSTEPS 限制为 2，防止 iOS 卡顿帧触发 8 次连续 WASM 子步造成 CPU 恶性循环。
const UNIT=10,LIMIT=32,STEP=1/60,SUBSTEPS=2,GROUP=1<<12,MAX_TAP_CHAIN_WAKES=12;
const QUICK_DEAL_MIN_TILES=72;
const AREA=PILE_PLAY_AREA;
const RADIUS={1:Math.hypot(.5,19/28,6/28),2:Math.hypot(1.015,19/28,6/28)};
interface Body {tile:EngineTile;node:Node;rigid:RigidBody;collider:BoxCollider;pose:MahjongPilePose;delay:number;age:number;still:number;frozen:boolean;moved:boolean;impactSpeed:number;verified?:boolean;}
/** 原生刚体发牌/休眠；仅已证明洗牌使用受控落位，防止表现推翻规则证明。 */
export class EngineMahjongTable {
 private static live={tables:0,bodies:0};
 static counts(){return {...this.live};}
 private readonly system:PhysicsSystem;
 private readonly before:{gravity:Vec3;auto:boolean;step:number;max:number;};
 private readonly material:PhysicsMaterial;
 private root:Node|null=null;
 private bodies=new Map<BlockID,Body>();
 private pending:EngineTile[]=[];
 private wakeQueue:BlockID[]=[];
 private cues=new Map<BlockID,MahjongDealCue>();
 private revealed=new Set<BlockID>();
 private readonly dealWoken=new Set<BlockID>();
 private quickDeal=false;
 private verifiedDeal=false;
 private verifiedDuration=0;
 private limitDealWakes=false;
 private clock=0;private accumulator=0;private moving=false;private paused=false;private opening=false;private preserveLayout=false;private disposed=false;
 private steps=0;private peak=0;private timedFreezes=0;private impacts=0;private activeCount=0;private tapWakes=0;
 private readonly pattern=new PerimeterMahjongDeal();
 private lastBirth=-Infinity;
 private readonly normal=new Vec3(0,-Math.sin(TABLE_VIEW_TILT*Math.PI/180),Math.cos(TABLE_VIEW_TILT*Math.PI/180));
 private readonly velocity=new Vec3();private readonly spin=new Vec3();
 private readonly tmpPos=new Vec3();private readonly tmpRot=new Quat();private readonly tmpSize=new Vec3();
 private readonly tmpVel=new Vec3();private readonly tmpAng=new Vec3();private readonly tmpFactor=new Vec3();
 private readonly onContact=(event:ICollisionEvent)=>{
  if(this.disposed||!event.selfCollider.node||!event.otherCollider.node)return;
  const moving=this.bodies.get(event.selfCollider.node.name.slice(5)),other=this.bodies.get(event.otherCollider.node.name.slice(5));
  if(moving?.collider!==event.selfCollider||other?.collider!==event.otherCollider)return;
  if(moving && other && moving.impactSpeed > .35) this.impacts++;
  if(this.verifiedDeal)return; // 洗牌的已验证承托层不被动画撞击重新洗散。
  // 中文注释：只由真实撞入唤醒停放牌，忽略静置接触噪声；事件回调不修改物理世界。
  if(!moving||moving.frozen||moving.impactSpeed<=.35||!other?.frozen||this.wakeQueue.includes(other.tile.id))return;
  // 中文注释：集中发牌每块只做一次撞击反馈；末批到齐后收住连锁唤醒，活动牌仍由引擎自然落稳。
  if(this.opening&&this.limitDealWakes){
   if(this.quickDeal&&(!this.pending.length||moving.impactSpeed<.65||this.dealWoken.has(moving.tile.id)))return;
   if(this.dealWoken.has(other.tile.id)||this.wakeQueue.length>=3)return;
   this.dealWoken.add(other.tile.id);
  } else if(!this.opening) {
   // 局内抽牌后的连锁撞击保留 1-2 层真实塌落，但限制极端多米诺无限扩散。
   if(this.tapWakes>=MAX_TAP_CHAIN_WAKES||this.wakeQueue.length>=8)return;
   this.tapWakes++;
  }
  this.wakeQueue.push(other.tile.id);
 };
 constructor(private readonly parent:Node,private readonly projector:TableProjector){
  if(EngineMahjongTable.live.tables)throw Error('Engine mahjong table already owned');
  this.system=PhysicsSystem.instance;if(PhysicsSystem.PHYSICS_BUILTIN||!this.system?.physicsWorld)throw Error('Engine 3D rigid-body backend unavailable');
  this.before={gravity:this.system.gravity.clone(),auto:this.system.autoSimulation,step:this.system.fixedTimeStep,max:this.system.maxSubSteps};
  this.material=new PhysicsMaterial();this.material.friction=.88;this.material.restitution=.015;this.material.rollingFriction=.18;this.material.spinningFriction=.18;
  // 中文注释：接管仅当前牌桌寿命内的步进；退出必须恢复，暂停不积累/追赶。强重力+高摩擦复刻竞品厚重砸落即稳观感。
  this.system.autoSimulation=false;this.system.fixedTimeStep=STEP/2;this.system.maxSubSteps=SUBSTEPS*2;
  this.system.gravity=new Vec3(-this.normal.x*40*UNIT,-this.normal.y*40*UNIT,-this.normal.z*40*UNIT);
  EngineMahjongTable.live.tables++;
 }
 get running(){return this.moving;}
 get stats(){return{backend:PhysicsSystem.PHYSICS_BULLET?'Cocos Ammo/Bullet':'Cocos RigidBody',bodies:this.bodies.size,active:this.dynamicCount(),pending:this.pending.length+this.wakeQueue.length,simSeconds:this.clock,peak:this.peak,steps:this.steps,impacts:this.impacts,opening:this.opening,timedFreezes:this.timedFreezes};}
 isRevealed(id:BlockID){return this.revealed.has(id);}
 start(tiles:readonly EngineTile[],opening=true,verified=false){
  if(this.disposed)throw Error('Engine table disposed');
  // 洗牌不增减/拆分桌牌，复用已存在的碰撞体，避免大桌一次销毁/重建数百个原生对象。
  const reuse=verified&&!!this.root&&isValid(this.root,true)&&tiles.every(t=>{
   const b=this.bodies.get(t.id);return b?.tile.count===t.count&&isValid(b.node,true);
  });
  if(!reuse)this.clear();
  else{
   const ids=new Set(tiles.map(t=>t.id));for(const id of Array.from(this.bodies.keys()))if(!ids.has(id))this.drop(id);
   this.pending=[];this.wakeQueue=[];this.cues.clear();this.revealed.clear();this.dealWoken.clear();
   this.accumulator=0;this.steps=0;this.peak=0;this.impacts=0;this.timedFreezes=0;
  }
  this.opening=opening;this.verifiedDeal=verified;this.preserveLayout=!opening||verified;this.paused=false;
  if(reuse)for(const tile of tiles){const b=this.bodies.get(tile.id)!;b.tile=tile;this.freeze(b);}
  // 中文注释：72张及以上即启用快速收尾与有限唤醒；所有开局发牌均限制底层连锁撞散，复刻竞品稳固底盘叠层感。
  this.quickDeal=opening&&tiles.reduce((sum,tile)=>sum+tile.count,0)>=QUICK_DEAL_MIN_TILES;
  this.limitDealWakes=opening;
  if(!reuse){this.root=new Node('EngineMahjongPhysics');this.parent.scene.addChild(this.root);this.buildFloor();}
  const pattern=this.pattern;this.lastBirth=-Infinity;
  const cues=pattern.plan(tiles.map(t=>({id:t.id,x:t.pose.x,y:t.pose.y,depth:t.pose.depth}))),byId=new Map(tiles.map(t=>[t.id,t]));
  // 中文注释：洗牌保留已验证的层序（底层先落、上层后落），同层内按自上而下、由左向右瀑布流波次倾泻，复刻开局洗牌动效。
  if(verified){
   const cueById=new Map(cues.map(c=>[c.id,c]));
   const cueRank=new Map(cues.map((c,index)=>[c.id,index]));
   this.pending=tiles.slice().sort((a,b)=>{
    const layerA=Math.round(a.pose.depth/26),layerB=Math.round(b.pose.depth/26);
    if(layerA!==layerB)return layerA-layerB;
    return (cueRank.get(a.id)??0)-(cueRank.get(b.id)??0)||a.id.localeCompare(b.id);
   });
   const delays=cues.map(cue=>cue.delay).sort((a,b)=>a-b);
   this.verifiedDuration=(delays[delays.length-1]??0)+SHUFFLE_PRESENTATION.settleSeconds;
   this.cues=new Map(this.pending.map((tile,index)=>{
    const base=cueById.get(tile.id);
    return[tile.id,{
     id:tile.id,
     delay:delays[index],
     spin:base?.spin??0,
     slideX:base?.slideX??0,
     slideY:base?.slideY??0,
    }];
   }));
  }else{this.pending=opening?cues.map(c=>byId.get(c.id)!):this.rebuildBirths(tiles);this.cues=new Map(opening?cues.map(c=>[c.id,c]):[]);}
  for(const tile of tiles)tile.apply(tile.pose,false);this.clock=0;this.moving=tiles.length>0;
 }
 private rebuildBirths(tiles:readonly EngineTile[]):EngineTile[]{
  const ordered=tiles.slice().sort((a,b)=>a.pose.depth-b.pose.depth||a.id.localeCompare(b.id));
  // 中文注释：规则重排先算不相交出生摆位，避免把整桌牌再次从旧逻辑层高砸下。
  // 这里只决定出生位置；出生后的接触/让位/短落稳仍由引擎求解，不是手写运动回退。
  const safe=supportPlan(ordered.map((t,order)=>({id:t.id,count:t.count,order,pose:{...t.pose,width:t.pose.width+12,rotation:tableRotation(t.pose.angle,t.concealed==='edge'?90:t.concealed==='back'?180:0)}})),false,undefined,TABLE_VIEW_TILT);
  const poses=new Map(safe.tiles.map(t=>[t.id,t.pose]));
  return ordered.map(t=>({...t,pose:{...poses.get(t.id)!,width:t.pose.width,depth:poses.get(t.id)!.depth+12}}));
 }
 private floorDepth(y:number){return -(y-TABLE_FLOOR_ORIGIN_Y)*Math.tan(TABLE_VIEW_TILT*Math.PI/180)/100;}
 private staticBox(name:string,x:number,y:number,z:number,size:Vec3,rotation=new Quat()){
  const n=new Node(name);n.active=false;this.root!.addChild(n);n.setWorldPosition(new Vec3(x*UNIT,y*UNIT,z*UNIT));n.setWorldRotation(rotation);
  const body=n.addComponent(RigidBody);body.type=ERigidBodyType.STATIC;body.group=GROUP;
  const collider=n.addComponent(BoxCollider);collider.size=new Vec3(size.x*UNIT,size.y*UNIT,size.z*UNIT);collider.sharedMaterial=this.material;n.active=true;body.setMask(GROUP);return n;
 }
 private buildFloor(){
  const p=this.projector.designToWorld(325,581,this.floorDepth(581)),q=new Quat(...tableRotation(0,0));
  // 中文注释：加厚隐藏碰撞边界，桌面与内侧可用范围保持原位置。
  this.staticBox('Floor',p.x-this.normal.x*.60,p.y-this.normal.y*.60,p.z-this.normal.z*.60,new Vec3(12,15,1.2),q);
  const left=this.projector.designToWorld(AREA.left,581),right=this.projector.designToWorld(AREA.right,581),top=this.projector.designToWorld(325,AREA.top),bottom=this.projector.designToWorld(325,AREA.bottom);
  this.staticBox('Left',left.x-.24,p.y,19,new Vec3(.48,15,46));this.staticBox('Right',right.x+.24,p.y,19,new Vec3(.48,15,46));
  const a=this.projector.designToWorld(AREA.rail.left,AREA.rail.top),b=this.projector.designToWorld(AREA.right,AREA.rail.bottom);
  this.staticBox('ToolRail',(a.x+b.x)/2,(a.y+b.y)/2,19,new Vec3(b.x-a.x,a.y-b.y,46));
  this.staticBox('Top',p.x,top.y+.24,19,new Vec3(12,.48,46));this.staticBox('Bottom',p.x,bottom.y-.24,19,new Vec3(12,.48,46));
 }
 private dynamicCount(){return this.activeCount;}
 private spawn(tile:EngineTile, atRest=false){
  const goal=tile.pose,cue=atRest?undefined:this.cues.get(tile.id);
  // 中文注释：复刻竞品高落差垂直俯冲发牌：高位出生展现立体透视与厚边体积感，强重力高速砸落即稳。
  const rim=this.quickDeal&&(goal.x<160||goal.x>510||goal.y<260||goal.y>850);
  const angle=rim?goal.angle+(cue?.spin??0)*.12:goal.angle*.85+(cue?.spin??0)*.28;
  // 中文注释：侧牌略偏离竖直，减少落在窄边后长时间慢慢倾倒的尾帧。
  const edgeTilt=cue&&this.quickDeal ? 75 : 90;
  const concealedTilt=tile.concealed==='edge'?edgeTilt:tile.concealed==='back'?180:0;
  const tilt=tile.concealed?concealedTilt+(cue?.spin??0)*.12:-14+(cue?.spin??0)*.22;
  const pose=cue&&!this.verifiedDeal?{...containPilePose({...goal,width:goal.width+12,x:goal.x+cue.slideX*.35,y:goal.y+cue.slideY*.35,angle,tilt,rotation:tableRotation(angle,tilt)},tile.count,AREA),width:goal.width}:goal;
  const w=this.projector.designToWorldScale(pose.width);
  const p=this.projector.designToWorld(pose.x,pose.y,this.floorDepth(pose.y));
  // 中文注释：只在出生时给高位、轻俯冲倾角与初速度；落点、微倾与压稳全部由引擎求解。
  const peers: Body[] = [];
  if (!atRest) {
   const baseReach = RADIUS[tile.count] * (pose.width + 12);
   for (const b of this.bodies.values()) {
    const r = baseReach + RADIUS[b.tile.count] * (b.pose.width + 12);
    const dx = b.pose.x - pose.x, dy = b.pose.y - pose.y;
    if (dx * dx + dy * dy < r * r) peers.push(b);
   }
  }
  // 中文注释：重组把普通牌放平、暗牌保持侧立/倒扣，不继承上轮被挤出的斜撑姿态。
  const rotTuple=this.preserveLayout&&!atRest?tableRotation(pose.angle,concealedTilt):(pose.rotation??tableRotation(pose.angle,pose.tilt));
  this.tmpRot.set(rotTuple[0],rotTuple[1],rotTuple[2],rotTuple[3]);
  const q=this.tmpRot;
  let z=(pose.depth+(this.verifiedDeal&&!atRest?14:0))/100,clear=atRest;
  if(cue&&!this.verifiedDeal){
   const birth=tileBox({id:tile.id,count:tile.count,pose:{...pose,width:pose.width+12,rotation:[q.x,q.y,q.z,q.w]}});
   const normalRadius=birth.half.reduce((r,h,i)=>r+h*Math.abs(birth.axes[i][1]*this.normal.y+birth.axes[i][2]*this.normal.z),0);
   let top=p.z+normalRadius/(100*this.normal.z);
   // 中文注释：飞行牌仅是出生占位，不能当承托，否则会逐张抬高后来牌。
   for(const b of peers)if(b.frozen){const w=verticalContactWindow(tileBox({id:b.tile.id,count:b.tile.count,pose:{...b.pose,width:b.pose.width+12}}),birth);if(w)top=Math.max(top,(b.pose.depth+w[1])/100);}
   z=top+.88+Math.abs(cue.spin)*.012;
  }
  for(let attempt=0;!clear&&attempt<9;attempt++,z+=.15){const spawn={...pose,width:pose.width+12,depth:z*100,rotation:[q.x,q.y,q.z,q.w] as const};if(!peers.some(b=>boxesIntersect({id:tile.id,count:tile.count,pose:spawn},{id:b.tile.id,count:b.tile.count,pose:{...b.pose,width:b.pose.width+12}}))){clear=true;break;}}
  if(!clear)return false; // 中文注释：出生点被占用就等下一物理帧，不叠体、不把新牌逐张抬到天上。
  const n=new Node('Body-'+tile.id);n.active=false;this.root!.addChild(n);this.tmpPos.set(p.x*UNIT,p.y*UNIT,z*UNIT);n.setWorldPosition(this.tmpPos);n.setWorldRotation(q);
  const rigid=n.addComponent(RigidBody);rigid.type=ERigidBodyType.DYNAMIC;rigid.mass=.16*tile.count;rigid.group=GROUP;rigid.allowSleep=true;
  rigid.linearDamping=cue ? .36 : .28;
  rigid.angularDamping=cue ? .88 : .78;
  // 中文注释：保守碰撞壳抵消求解器接触穿透；不放宽规则的实体相交校验。
  const skin=this.projector.designToWorldScale(TABLE_COLLIDER_SKIN);
  const collider=n.addComponent(BoxCollider);this.tmpSize.set((w*(tile.count===2?2.03:1)+skin)*UNIT,(w*38/28+skin)*UNIT,(w*12/28+skin)*UNIT);collider.size=this.tmpSize;collider.sharedMaterial=this.material;
  // 中文注释：形状/尺寸配置好后再激活，避免按默认小盒计算大牌的惯性张量。
  n.active=true;rigid.mass=.16*tile.count;rigid.sleepThreshold=.22;rigid.setMask(GROUP);rigid.useCCD=false;
  this.tmpVel.set(cue?Math.max(-.35,Math.min(.35,(goal.x-pose.x)/24))*UNIT:0,(cue?Math.max(-.35,Math.min(.35,(pose.y-goal.y)/24))*UNIT:0)-this.normal.y*2.60*UNIT,-this.normal.z*2.60*UNIT);
  rigid.setLinearVelocity(this.tmpVel);
  // 中文注释：规则重组是有序摆牌，不是再次洗牌；只固定朝向，接触时仍允许自由让位。
  // 新局完全自由；同局重组按已证明的层序发牌，不继承斜撑，也不把水平接触锁死。
  if(this.preserveLayout){this.tmpFactor.set(this.verifiedDeal?0:1,this.verifiedDeal?0:1,1);rigid.linearFactor=this.tmpFactor;this.tmpFactor.set(0,0,0);rigid.angularFactor=this.tmpFactor;}
  if(cue)this.tmpAng.set(.32,0,-cue.spin*.032);else this.tmpAng.set(0,0,0);
  rigid.setAngularVelocity(this.tmpAng);
  const body: Body = {tile,node:n,rigid,collider,pose:atRest?pose:{...pose,depth:z*100,rotation:[q.x,q.y,q.z,q.w]},delay:0,age:0,still:0,frozen:false,moved:true,impactSpeed:.4,verified:this.verifiedDeal};
  this.activeCount++;
  if(atRest)this.freeze(body);
  this.bodies.set(tile.id,body);collider.on('onCollisionEnter',this.onContact,this);this.revealed.add(tile.id);EngineMahjongTable.live.bodies++;return true;
 }
 /** 翻面使用安全落位；整槽移出从表层短落下，仅碰撞到的邻牌响应。 */
 applyToolLayout(tiles: readonly EngineTile[], drop = false): void {
  this.remove(tiles.map(tile => tile.id), false);
  for (const tile of tiles) {
   const returned = drop ? { ...tile, pose: { ...tile.pose, depth: tile.pose.depth + 24 } } : tile;
   this.spawn(returned, true);
   returned.apply(returned.pose, true);
   if (drop && !this.wakeQueue.includes(tile.id)) this.wakeQueue.push(tile.id);
  }
  if (drop) { this.opening = false; this.moving = true; }
  this.system.syncSceneToPhysics();
 }
 update(dt:number):boolean{
  if(!this.moving||this.paused||this.disposed||!Number.isFinite(dt)||dt<=0)return false;
  if(this.verifiedDeal)return this.updateVerifiedDeal(dt);
  // 与第一版相同，逐张发牌按真实时间；发齐后仅加快落稳阶段。
  const dealSpeed=this.quickDeal&&this.opening&&!this.pending.length ? 2 : 1;
  this.accumulator+=Math.min(dt*dealSpeed,SUBSTEPS*STEP);let sub=0;
  while(this.accumulator+1e-9>=STEP&&sub++<SUBSTEPS){this.accumulator-=STEP;this.clock+=STEP;this.steps++;
   // 中文注释：局部原生刚体硬上限24；其余严格无穿插且低速后停放，真实撞击/抽牌排队唤醒。
   const wakeLimit=this.opening&&this.pending.length?LIMIT-4:LIMIT;
   while(this.wakeQueue.length&&this.activeCount<wakeLimit){
    const b=this.bodies.get(this.wakeQueue.shift()!);if(!b?.frozen)continue;
    if(this.quickDeal&&!this.opening){b.rigid.linearDamping=.35;b.rigid.angularDamping=.72;}
    if(b.verified){this.tmpFactor.set(1,1,1);b.rigid.linearFactor=this.tmpFactor;b.rigid.angularFactor=this.tmpFactor;b.verified=false;}
    b.rigid.type=ERigidBodyType.DYNAMIC;b.rigid.wakeUp();b.frozen=false;b.moved=false;b.age=0;b.still=0;this.activeCount++;
   }
   let available=true;
   while(this.pending.length&&this.activeCount<LIMIT&&available&&(!this.opening||this.clock-this.lastBirth>=STEP-1e-9)){
    available=false;
    // 中文注释：出生点暂被占用时允许附近小批次先发，避免一张牌卡住整条发牌队列。
    for(let i=0;i<Math.min(this.preserveLayout?1:12,this.pending.length);i++){
     const tile=this.pending[i];if((this.cues.get(tile.id)?.delay??0)>this.clock)break;
     if(this.spawn(tile)){this.pending.splice(i,1);this.lastBirth=this.clock;available=true;break;}
    }
   }
   this.peak=Math.max(this.peak,this.activeCount);
   // 中文注释：一次调度两个120Hz引擎子步，减少高层长联牌的接触穿透；只在牌堆运动时计算。
   this.system.syncSceneToPhysics();this.system.step(STEP/2,STEP,2);this.system.emitEvents();
   for(const b of this.bodies.values()){
    if(!isValid(b.node,true))continue;
    if(b.frozen&&!b.node.hasChangedFlags)continue;
    const pos=b.node.worldPosition,q=b.node.worldRotation,xy=this.projector.worldToDesign({x:pos.x/UNIT,y:pos.y/UNIT,z:pos.z/UNIT});
    const rotation=[q.x,q.y,q.z,q.w] as const;
    b.pose={...b.pose,...tableAngles(rotation),x:xy.x,y:xy.y,depth:pos.z/UNIT*100,rotation};b.tile.apply(b.pose,true);
    // 中文注释：独占代理的变换来自物理回写。消费标记，避免同帧下个子步误当外部瞬移并唤醒。
    b.node.hasChangedFlags=0;
   }
   for(const b of this.bodies.values()){
    if(b.frozen||!isValid(b.node,true))continue;
    b.age+=STEP;b.rigid.getLinearVelocity(this.velocity);b.rigid.getAngularVelocity(this.spin);
    // 已验证洗牌是有确定落点的受控发牌；抵达目标或短落地段结束便收束，
    // 不让Bullet接触余量把已证明牌堆悬在目标上方并无限等待休眠。
    if(this.verifiedDeal&&(b.pose.depth<=b.tile.pose.depth+.2||b.age>=.65)){this.freeze(b);continue;}
    const linSpeed=this.velocity.length()/UNIT,angSpeed=this.spin.length();
    b.impactSpeed=Math.max(linSpeed,angSpeed*.5);
    if(!b.moved&&b.impactSpeed>.08)b.moved=true;
    // 抽牌唤醒后若前 3 步（约 50ms）始终零位移/零角速度，说明本身承托稳固，立刻重睡免跑 0.18s + O(N) 扫描。
    if(!this.opening&&!b.moved&&b.age>=STEP*3){this.freeze(b);continue;}
    const calm=linSpeed<.18&&angSpeed<.35;
    // 中文注释：接触微抖用迟滞衰减，不能每一个噪声帧都清零而导致高牌堆永不休眠。
    b.still=calm?Math.min(.25,b.still+STEP):Math.max(0,b.still-STEP*2);
    const stillTime=this.opening ? (this.quickDeal ? .10 : .13) : .16;
    if((b.rigid.isSleeping||calm&&b.still>stillTime)&&!this.visualOverlap(b)){this.freeze(b);}
    else if(b.rigid.isSleeping&&this.visualOverlap(b)){b.rigid.wakeUp();b.still=0;}
   }
   this.peak=Math.max(this.peak,this.activeCount);
  }
  if(!this.pending.length&&!this.wakeQueue.length&&this.activeCount===0){this.moving=false;this.opening=false;this.verifiedDeal=false;return true;}return false;
 }
 /** 证书已验证每个最终承托位。洗牌复用静态代理，执行与开局一致的高速倾泻落牌＋微弹收尾动画，
  * 不占动态刚体预算、不破坏已证明承托布局，收尾后精确对齐目标 pose。 */
 private updateVerifiedDeal(dt:number):boolean{
  this.clock+=dt;
  while(this.pending.length){
   const tile=this.pending[0],cue=this.cues.get(tile.id)!;
   if(cue.delay>this.clock+1e-9)break;
   this.pending.shift();
   if(!this.bodies.has(tile.id))this.spawn(tile,true);
   else this.revealed.add(tile.id);
   this.bodies.get(tile.id)!.delay=cue.delay;
  }
  const finished=this.clock+1e-9>=this.verifiedDuration;
  const settle=SHUFFLE_PRESENTATION.settleSeconds;
  for(const b of this.bodies.values()){
   if(!this.revealed.has(b.tile.id))continue;
   const progress=finished?1:Math.min(1,Math.max(0,(this.clock-b.delay)/settle));
   if(progress>=1){
    b.pose={...b.tile.pose};
    b.tile.apply(b.pose,true);
    continue;
   }
   const goal=b.tile.pose,cue=this.cues.get(b.tile.id);
   const slideX=cue?.slideX??0,slideY=cue?.slideY??0,spin=cue?.spin??0;
   const dropRatio=0.34,settleEnd=0.72;
   let x=goal.x,y=goal.y,depth=goal.depth,angle=goal.angle,tilt=goal.tilt;
   if(progress<dropRatio){
    // 第一段：高位强重力三次方加速俯冲砸落 + 紧致垂直归位 + 轻微前倾入场角
    const u=progress/dropRatio,inv=1-u;
    depth=goal.depth+132*(1-u*u*u);
    x=goal.x+slideX*0.55*inv*inv;
    y=goal.y+slideY*0.55*inv*inv;
    angle=goal.angle+spin*0.55*inv;
    tilt=goal.tilt+(-15+spin*0.20)*inv;
   }else if(progress<settleEnd){
    // 第二段：瓷玉厚重触桌一拍微弹 + 迅速阻尼压稳
    const v=(progress-dropRatio)/(settleEnd-dropRatio),damp=1-v;
    depth=goal.depth+Math.sin(v*Math.PI)*damp*damp*4.5;
    tilt=goal.tilt+Math.sin(v*Math.PI*2)*damp*damp*2.2;
   }
   b.pose={...goal,x,y,depth,angle,tilt,rotation:tableRotation(angle,tilt)};
   b.tile.apply(b.pose,true);
  }
  this.system.syncSceneToPhysics();
  if(finished){this.moving=false;this.opening=false;this.verifiedDeal=false;return true;}
  return false;
 }
 private visualOverlap(a:Body){
  for(const b of this.bodies.values()){
   if(a===b)continue;
   // 中文注释：包围球覆盖任意翻滚方向；不能用固定牌高漏掉已转成纵向的联牌。
   const reach=RADIUS[a.tile.count]*a.pose.width+RADIUS[b.tile.count]*b.pose.width;
   if(Math.abs(a.pose.x-b.pose.x)>reach||Math.abs(a.pose.y-b.pose.y)>reach||Math.abs(a.pose.depth-b.pose.depth)>reach)continue;
   if(boxesIntersect({id:a.tile.id,count:a.tile.count,pose:a.pose},{id:b.tile.id,count:b.tile.count,pose:b.pose}))return true;
  }return false;
 }
 private freeze(b:Body){
  b.rigid.clearState();b.rigid.type=ERigidBodyType.STATIC;b.impactSpeed=0;
  if(!b.frozen){b.frozen=true;this.activeCount=Math.max(0,this.activeCount-1);}
  if(this.verifiedDeal){
   // 只在本次洗牌落地收束时使用预计算支撑位；普通开局、选牌塌落、胡牌不走此分支。
   const goal=b.tile.pose,p=this.projector.designToWorld(goal.x,goal.y,goal.depth/100);
   this.tmpPos.set(p.x*UNIT,p.y*UNIT,p.z*UNIT);b.node.setWorldPosition(this.tmpPos);
   const rot=goal.rotation??tableRotation(goal.angle,goal.tilt);this.tmpRot.set(rot[0],rot[1],rot[2],rot[3]);b.node.setWorldRotation(this.tmpRot);
   b.pose={...goal};b.tile.apply(b.pose,true);
  }
 }
 private drop(id:BlockID){const b=this.bodies.get(id);if(!b)return;if(!b.frozen)this.activeCount=Math.max(0,this.activeCount-1);this.disable(b);this.bodies.delete(id);this.revealed.delete(id);EngineMahjongTable.live.bodies--;}
 /** 判断候选冻结牌 b 是否与刚抽走/失稳的牌 s 存在真实 3D 接触或上方承托关系。 */
 private isSupportedOrTouching(s:Body,b:Body):boolean{
  const reach=RADIUS[s.tile.count]*s.pose.width+RADIUS[b.tile.count]*b.pose.width+16;
  if(Math.abs(b.pose.x-s.pose.x)>reach||Math.abs(b.pose.y-s.pose.y)>reach||b.pose.depth<s.pose.depth-28)return false;
  const w=verticalContactWindow(
   tileBoxWithSkin({id:s.tile.id,count:s.tile.count,pose:s.pose},12),
   tileBoxWithSkin({id:b.tile.id,count:b.tile.count,pose:b.pose},12),
  );
  if(!w)return false;
  const dz=b.pose.depth-s.pose.depth;
  return dz>=w[0]-4&&dz<=w[1]+10;
 }
 remove(ids:readonly BlockID[],wakeNeighbours=true){
  const old:Body[]=[];
  for(const id of ids){const b=this.bodies.get(id);if(b)old.push(b);}
  if(!old.length)return;
  for(const id of ids)this.drop(id);
  this.tapWakes=0;
  if(wakeNeighbours){
   // 先用精确 3D 接触/承托筛选，再做向上传递闭包，确保多层叠放的上层牌不悬空，同时不误唤醒旁边平放的无关牌。
   const woken:Body[]=[];
   const seen=new Set<BlockID>();
   const frontier:Body[]=old.slice();
   while(frontier.length){
    const src=frontier.shift()!;
    for(const b of this.bodies.values()){
     if(!b.frozen||seen.has(b.tile.id))continue;
     if(!this.isSupportedOrTouching(src,b))continue;
     seen.add(b.tile.id);
     woken.push(b);
     frontier.push(b);
    }
   }
   woken.sort((a,b)=>a.pose.depth-b.pose.depth);
   const queued=new Set(this.wakeQueue);for(const b of woken)if(!queued.has(b.tile.id)){this.wakeQueue.push(b.tile.id);queued.add(b.tile.id);}
  }
  this.opening=false;this.moving=this.pending.length>0||this.wakeQueue.length>0||this.activeCount>0;
 }
 private disable(b:Body,destroyNode=true){if(isValid(b.collider,true)){b.collider.off('onCollisionEnter',this.onContact,this);b.collider.enabled=false;}if(isValid(b.rigid,true))b.rigid.enabled=false;if(isValid(b.node,true)){b.node.active=false;if(destroyNode)b.node.destroy();}}
 getPose(id:BlockID):MahjongPilePose|undefined{return this.bodies.get(id)?.pose;}
 forEachPose(cb:(id:BlockID,pose:MahjongPilePose)=>void){for(const [id,b] of this.bodies)cb(id,b.pose);}
 poses(){return Array.from(this.bodies,([id,b])=>({id,pose:{...b.pose}}));}
 pause(){this.paused=true;}
 resume(){this.paused=false;this.accumulator=0;}
 clear(){for(const b of this.bodies.values()){this.disable(b,false);EngineMahjongTable.live.bodies--;}this.bodies.clear();this.pending=[];this.wakeQueue=[];this.cues.clear();this.revealed.clear();this.dealWoken.clear();this.impacts=0;this.activeCount=0;this.tapWakes=0;
  if(this.root&&isValid(this.root,true)){this.root.active=false;for(const c of this.root.getComponentsInChildren(BoxCollider))if(isValid(c,true))c.enabled=false;this.root.destroy();}this.root=null;this.moving=false;this.verifiedDeal=false;this.accumulator=0;this.steps=0;this.peak=0;this.timedFreezes=0;
 }
 dispose(){if(this.disposed)return;this.disposed=true;this.clear();this.system.gravity=this.before.gravity;this.system.autoSimulation=this.before.auto;this.system.fixedTimeStep=this.before.step;this.system.maxSubSteps=this.before.max;if(isValid(this.material,true))this.material.destroy();EngineMahjongTable.live.tables--;}
}

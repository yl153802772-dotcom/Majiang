import type {Card,Rank} from '../Domain/CardTypes';
import {GENERATION_DECK_TILES,cardKey} from '../Domain/CardTypes';
import {buildClosedTilePool,closedBlockKind} from './ClosedTilePool';
import type {TileUnit} from './ClosedTilePool';
import {closedClearingUnits} from '../Domain/ClosedClearing';
import type {BlockDefinition} from '../Domain/BlockTypes';
import type {LevelDefinition,Placement} from '../Domain/LevelDefinition';
import {MahjongGeometry,containPilePose,PILE_PLAY_AREA} from '../Domain/MahjongGeometry';
import type {RawTilePose} from '../Domain/MahjongGeometry';
import {findGroupClearingRoute,completeCommittedClearingRoute,findCommittedClearingRoute} from '../Domain/EndgamePlanner';
import type {RulesPosition} from '../Domain/GameState';
import {chooseDifficulty,LEVEL_POLICY,TUTORIAL_PROFILE} from './DifficultyProfiles';
import type {DifficultyProfile} from './DifficultyProfiles';
export interface GeneratedLevel {readonly level:LevelDefinition;readonly route:readonly string[];readonly profile:DifficultyProfile;}
const DAILY_ALLOWED_TILES: readonly number[] = [72, 132, 190];
/** 中文注释：显式种子驱动，不读取墙钟/随机全局；同参数必得同关。 */
export function generateLevel(levelNumber:number,seed:number,profile=chooseDifficulty(levelNumber),challenge?:'daily'):GeneratedLevel{
 if(challenge==='daily'&&(levelNumber!==2||!DAILY_ALLOWED_TILES.includes(profile.tiles)))throw Error('Invalid daily generation policy');
 const tutorial=levelNumber===1;
 const dense=profile.tiles>=108;
 if(tutorial)profile={...TUTORIAL_PROFILE};
 // 共用生成器保留挑战模式与旧版大桌回放能力，普通关上限由选档入口控制。
 if(!Number.isInteger(seed)||!Number.isSafeInteger(levelNumber)||levelNumber<1||(!tutorial&&((challenge==='daily'?!DAILY_ALLOWED_TILES.includes(profile.tiles):profile.tiles!==LEVEL_POLICY.maxTiles&&profile.tiles%12!==0)||profile.tiles<48))||profile.tiles>324)throw Error('Invalid generation input');
 let state=seed>>>0;const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const shuffle=<T>(a:T[]):T[]=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 const deckCount=Math.ceil(profile.tiles/GENERATION_DECK_TILES) as 1|2|3;
 // 首关四副12张＋同面双块两块4张；双块作将后按真实杠收尾。
 const c=(suit:Card['suit'],rank:Rank):Card=>({suit,rank});
 const units:readonly TileUnit[]=tutorial ? [
  [[c('wan',1)],[c('wan',2),c('wan',3)]], [[c('tong',4)],[c('tong',5),c('tong',6)]],
  [[c('tiao',3)],[c('tiao',3),c('tiao',3)]], [[c('wan',7)],[c('wan',7),c('wan',7)]],
  [[c('tong',8),c('tong',8)],[c('tong',8),c('tong',8)]],
 ] : buildClosedTilePool(profile.tiles,deckCount*4,profile.gapRatio,next);
 const selected=units.map(unit=>unit[0].concat(unit[1]));
 const blocks:BlockDefinition[]=[],groups:Array<{id:string;blockIds:readonly [string,string]}>=[],raw:RawTilePose[]=[];
 const concealed:Record<string,'back'|'edge'>={};
 const serial=(p:string,n:number)=>p+String(n+1).padStart(2,'0');

 selected.forEach((cards,i)=>{
  const group=serial('G',i),one=serial('B',i*2),two=serial('B',i*2+1),unit=units[i];
  for(const [id,faces] of [[one,unit[0]],[two,unit[1]]] as const){
   if(faces.length===1)blocks.push({id,groupId:group,kind:'single',cards:[faces[0]]});
   else blocks.push({id,groupId:group,kind:closedBlockKind(faces) as 'identicalPair'|'sequencePair'|'gapPair',cards:[faces[0],faces[1]]});
  }
  groups.push({id:group,blockIds:[one,two]});
  const layer=Math.floor(i/12),slot=i%12,row=Math.floor(slot/2),col=slot%2;
  const jitter=()=> (next()-.5)*(28+24*profile.scatter);
  const y=245+row*124+(col?16:-8)+jitter(),depth=layer*105+slot*5+72;
  for(const [id,count,x]of [[one,unit[0].length as 1|2,94+col*290],[two,unit[1].length as 1|2,226+col*290]] as const){
   const pose:RawTilePose={id,count,x:x+jitter(),y:y+jitter(),width:86,angle:(next()-.5)*2*(dense?Math.min(18,profile.angle):profile.angle),tilt:-30-next()*12,depth,joined:count===2};raw.push(pose);

  }
 });
 // 同层对所有尺寸的块一起分配落点，不再把联牌固定在单牌旁。
 // 牌面、组、数量先确定；只交换空间槽位。局部代价抑制同面扎堆，独立联牌内部的对子不受罚。
 const byBlock=new Map(blocks.map(b=>[b.id,b]));
 const spread=(poses:RawTilePose[]):RawTilePose[]=>{
  if(tutorial)return poses.map((p,i)=>({...p,x:i%2?445:230,y:295+Math.floor(i/2)*130,angle:(next()-.5)*12,tilt:-32,depth:120-Math.floor(i/2)*16}));
  const assigned:RawTilePose[]=[];
  for(let start=0;start<poses.length;start+=24){
   const layer=poses.slice(start,start+24),count=layer.length;
   // 尾层也均匀铺满石台；列行交错，不把最后几张挤到左上角。
   const slots=shuffle(Array.from({length:24},(_,i)=>i)).slice(0,count).map(slot=>({
    // 密集牌堆对相邻层使用交错偏移，避免所有牌沿固定列排齐；保留原牌池与随机序列。
    x:(dense?[66,242,425,slot<4||slot>=20?651:573][slot%4]:100+slot%4*146)+(next()-.5)*(dense?94:14+18*profile.scatter),
    y:(dense?188:255)+Math.floor(slot/4)*(dense?148:125)+(dense?((slot%4+start/24)%2?12:-12):0)+(next()-.5)*(dense?82:18+18*profile.scatter),
   }));
   const order=shuffle(layer.slice());
   for(const p of order){
    const def=byBlock.get(p.id)!,keys=new Set(def.cards.map(cardKey));
    let best=0,cost=Infinity;
    slots.forEach((slot,i)=>{
     let penalty=next()*.3;
     for(const old of assigned){
      const distance=Math.hypot(slot.x-old.x,slot.y-old.y),other=byBlock.get(old.id)!;
      if(distance>240)continue;
      const same=other.cards.some(card=>keys.has(cardKey(card)));
      // 跨层也计区域堆积，但同层相邻重复受到更强惩罚。
      const weight=Math.abs((p.depth??0)-(old.depth??0))<110?1:.35;
      // 所有牌都参与密度惩罚，避免只分散同面牌却仍把不同牌压在中心。
      if(dense)penalty+=weight*Math.max(0,1-distance/140)*3;
      if(same)penalty+=weight*Math.max(0,1-distance/240)*7;
      if(other.groupId===def.groupId){
       const preferred=140+220*profile.scatter;
       penalty+=Math.max(0,1-distance/preferred)*(1+profile.scatter*4);
      }
     }
     if(penalty<cost){cost=penalty;best=i;}
    });
    const slot=slots.splice(best,1)[0];
    // 外圈不沿固定列直立排齐；使用独立散列，不改变牌池/暗牌随机序列。
    const rim=dense&&(slot.x<160||slot.x>510||slot.y<260||slot.y>850);
    const hash=Math.imul((seed>>>0)^Number(p.id.slice(1)),2246822519)>>>0;
    assigned.push({...p,...slot,...(rim?{angle:(hash&1?1:-1)*(6+(hash>>>4)%29)}:{})});
   }
  }
  const byId=new Map(assigned.map(p=>[p.id,p]));
  return poses.map(p=>byId.get(p.id)!);
 };
 const distributed=spread(raw);
 raw.splice(0,raw.length,...distributed);
 const hidden=shuffle(raw.map((_,i)=>i));
 const backSingle=hidden.findIndex(index=>raw[index].count===1);
 if(backSingle>=0)[hidden[0],hidden[backSingle]]=[hidden[backSingle],hidden[0]];
 // 常规关至少保留一个翻面目标；教学关全部明牌。
 const backs=tutorial?0:Math.max(backSingle>=0?1:0,Math.round(raw.length*profile.backRatio));
 const edges=Math.round(raw.length*profile.edgeRatio);
 hidden.forEach((index,i)=>{if(i>=backs+edges)return;const p=raw[index],pose=i<backs?'back':'edge';concealed[p.id]=pose;raw[index]={...p,tilt:pose==='back'?151:75};});
 // 各层独立靠边或内收，外圈的留白偏向零，不额外消耗牌池随机数。
 const geometry=new MahjongGeometry(raw.map((p,i)=>{
  const hash=(Math.imul((seed>>>0)^(i+1),2654435761)>>>0);
  const gap=(bits:number)=>Math.floor(26*((bits&255)/255)**3);
  const area=dense?{...PILE_PLAY_AREA,left:PILE_PLAY_AREA.left+gap(hash),right:PILE_PLAY_AREA.right-gap(hash>>>8),
   top:PILE_PLAY_AREA.top+gap(hash>>>16),bottom:PILE_PLAY_AREA.bottom-gap(hash>>>24)}:PILE_PLAY_AREA;
  return{...p,...containPilePose({...p,depth:p.depth??0},p.count,area)};
 }),PILE_PLAY_AREA);
 const placements:Placement[]=blocks.map((b,i)=>({blockId:b.id,x:360,y:480,layer:Math.floor(i/24)+1,blockedBy:[],coveredBy:[],pile:geometry.getPose(b.id)}));
 if(!closedClearingUnits(blocks))throw Error('Generated pool violates closed clearing structure');
 const level:LevelDefinition={id:'level-'+levelNumber,contentVersion:LEVEL_POLICY.version+'-closed-units-v1-'+(seed>>>0)+'-p'+[profile.tier,profile.tiles,profile.gapRatio,profile.backRatio,profile.edgeRatio,profile.scatter,profile.angle].join('_')+(dense?'-wide-pile-v5':''),ensureSolvableAfterWin:true,closedUnits:true,
  generation:{...(challenge?{challenge}:{}),tutorial,levelNumber,seed,difficulty:profile.tier,tileCount:profile.tiles,deckCount,profile:{...profile}},concealedBlocks:concealed,blocks,groups,placements};
 const byId=new Map(placements.map(p=>[p.blockId,p]));
 const initial:RulesPosition={closedUnits:true,phase:'Collecting',blocks:blocks.map(definition=>({definition,placement:byId.get(definition.id)!,location:'board',enterOrder:null})),
  groups:groups.map(definition=>({definition,integrity:'intact',everBroken:false})),bufferIds:[],melds:[],logicalLocks:[],bufferCapacity:6,
  inventory:{blockIds:blocks.map(b=>b.id),groupIds:groups.map(g=>g.id),totalTiles:profile.tiles,maxCopies:deckCount*4}};
 const preferred=findGroupClearingRoute(initial);
 // 发牌证书必须按正式胡牌安全策略重放；旧搜索的大招可能多清牌，不能直接拿其点击前缀作证书。
 const route=(preferred&&completeCommittedClearingRoute(initial,preferred))
  ?? findCommittedClearingRoute(initial,{remaining:512,visited:0});
 if(!route)throw Error('Generated layout has no verified route; seed='+seed+' tiles='+profile.tiles);
 return{level,route,profile};
}

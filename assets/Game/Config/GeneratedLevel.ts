import type {Card,Rank} from '../Domain/CardTypes';
import {SUITS,cardKey} from '../Domain/CardTypes';
import type {BlockDefinition} from '../Domain/BlockTypes';
import type {LevelDefinition,Placement} from '../Domain/LevelDefinition';
import {MahjongGeometry,containPilePose} from '../Domain/MahjongGeometry';
import type {RawTilePose} from '../Domain/MahjongGeometry';
import {findGroupClearingRoute,completeCommittedClearingRoute,findCommittedClearingRoute} from '../Domain/EndgamePlanner';
import type {RulesPosition} from '../Domain/GameState';
import {chooseDifficulty,LEVEL_POLICY,TUTORIAL_PROFILE} from './DifficultyProfiles';
import type {DifficultyProfile} from './DifficultyProfiles';
export interface GeneratedLevel {readonly level:LevelDefinition;readonly route:readonly string[];readonly profile:DifficultyProfile;}
/** 中文注释：显式种子驱动，不读取墙钟/随机全局；同参数必得同关。 */
export function generateLevel(levelNumber:number,seed:number,profile=chooseDifficulty(levelNumber)):GeneratedLevel{
 const tutorial=levelNumber===1;
 if(tutorial)profile={...TUTORIAL_PROFILE};
 if(!Number.isInteger(seed)||!Number.isSafeInteger(levelNumber)||levelNumber<1||(!tutorial&&(profile.tiles%12||profile.tiles<48))||profile.tiles>LEVEL_POLICY.maxTiles)throw Error('Invalid generation input');
 let state=seed>>>0;const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const shuffle=<T>(a:T[]):T[]=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 const deckCount=Math.ceil(profile.tiles/108) as 1|2|3;
 const chunks:Array<Array<readonly Card[]>>=[];
 // 每个12张小包保持三种牌各4张；吃、碰、杠都能自然生成，不靠运行时改牌制造杠。
 for(let deck=0;deck<deckCount;deck++){
  const modes=shuffle(['kong','pung','pung','pung','chi','chi','chi','chi','chi']);let index=0;
  for(const suit of SUITS)for(const start of [1,4,7]){
   const c=[0,1,2].map(i=>({suit,rank:(start+i) as Rank})),mode=modes[index++],chunk:Array<readonly Card[]>=[];
   if(mode==='kong')for(const card of c)chunk.push([card,card,card,card]);
   else{if(mode==='pung')for(const card of c)chunk.push([card,card,card]);else for(let i=0;i<3;i++)chunk.push([c[0],c[1],c[2]]);chunk.push([c[0],c[1],c[2]]);}
   chunks.push(chunk);
  }
 }

 const chosen=shuffle(chunks).slice(0,profile.tiles/12);
 // 教学关保留吃/碰/杠机会；只交换完整等库存包，不改变每种牌四张的库存约束。
 if(levelNumber<=3&&!tutorial){
  for(const kind of ['kong','pung']){
   const matches=(chunk:typeof chosen[number])=>kind==='kong'?chunk[0].length===4:chunk[0][0].rank===chunk[0][1].rank&&chunk[0].length===3;
   if(!chosen.some(matches)){const candidate=chunks.find(c=>matches(c)&&!chosen.includes(c));if(candidate){const replace=chosen.findIndex(c=>c[0].length===3&&c[0][0].rank!==c[0][1].rank);if(replace>=0)chosen[replace]=candidate;}}
  }
 }
 // 中文注释：教学只用14张完成一次真实胡牌，不靠自动清牌或特殊胜负规则。
 const c=(suit:Card['suit'],rank:Rank):Card=>({suit,rank});
 const selected: Array<readonly Card[]> = tutorial ? [
  [c('wan',1),c('wan',2),c('wan',3)], [c('tong',4),c('tong',5),c('tong',6)],
  [c('tiao',3),c('tiao',3),c('tiao',3)], [c('wan',7),c('wan',7),c('wan',7)],
  [c('tong',8),c('tong',8)],
 ] : shuffle(chosen.flat());
 const sequenceIndices=shuffle(selected.map((c,i)=>c.length===3&&c[0].rank!==c[1].rank?i:-1).filter(i=>i>=0));
 const gaps=new Set(sequenceIndices.slice(0,Math.min(sequenceIndices.length,Math.round(selected.reduce((n,c)=>n+(c.length===4?2:1),0)*profile.gapRatio))));
 const blocks:BlockDefinition[]=[],groups:Array<{id:string;blockIds:readonly [string,string]}>=[],raw:RawTilePose[]=[];
 const concealed:Record<string,'back'|'edge'>={};
 const serial=(p:string,n:number)=>p+String(n+1).padStart(2,'0');

 selected.forEach((cards,i)=>{
  const group=serial('G',i),one=serial('B',i*2),two=serial('B',i*2+1),same=cards[0].rank===cards[1].rank,gap=gaps.has(i);
  const kong=cards.length===4;
  const pair=cards.length===2;
  if(pair)blocks.push({id:one,groupId:group,kind:'single',cards:[cards[0]]},{id:two,groupId:group,kind:'single',cards:[cards[1]]});
  else if(kong)blocks.push({id:one,groupId:group,kind:'identicalPair',cards:[cards[0],cards[1]]},{id:two,groupId:group,kind:'identicalPair',cards:[cards[2],cards[3]]});
  else blocks.push({id:one,groupId:group,kind:'single',cards:[cards[gap?1:0]]},{id:two,groupId:group,kind:same?'identicalPair':gap?'gapPair':'sequencePair',cards:[cards[gap?0:1],cards[2]]});
  groups.push({id:group,blockIds:[one,two]});
  const layer=Math.floor(i/12),slot=i%12,row=Math.floor(slot/2),col=slot%2;
  const jitter=()=> (next()-.5)*(28+24*profile.scatter);
  const y=245+row*124+(col?16:-8)+jitter(),depth=layer*105+slot*5+72;
  for(const [id,count,x]of [[one,kong?2:1,94+col*290],[two,pair?1:2,226+col*290]] as const){
   const pose:RawTilePose={id,count,x:x+jitter(),y:y+jitter(),width:86,angle:(next()-.5)*2*profile.angle,tilt:-30-next()*12,depth,joined:count===2};raw.push(pose);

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
    x:100+(slot%4)*146+(next()-.5)*(14+18*profile.scatter),
    y:255+Math.floor(slot/4)*125+(next()-.5)*(18+18*profile.scatter),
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
      if(same)penalty+=weight*Math.max(0,1-distance/240)*7;
      if(other.groupId===def.groupId){
       const preferred=140+220*profile.scatter;
       penalty+=Math.max(0,1-distance/preferred)*(1+profile.scatter*4);
      }
     }
     if(penalty<cost){cost=penalty;best=i;}
    });
    assigned.push({...p,...slots.splice(best,1)[0]});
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
 const geometry=new MahjongGeometry(raw.map(p=>({...p,...containPilePose({...p,depth:p.depth??0},p.count,{left:28,right:622,top:184,bottom:978})})),{left:28,right:622,top:184,bottom:978});
 const placements:Placement[]=blocks.map((b,i)=>({blockId:b.id,x:360,y:480,layer:Math.floor(i/24)+1,blockedBy:[],coveredBy:[],pile:geometry.getPose(b.id)}));
 const level:LevelDefinition={id:'level-'+levelNumber,contentVersion:LEVEL_POLICY.version+'-hu-units-v2-'+(seed>>>0)+'-p'+[profile.tier,profile.tiles,profile.gapRatio,profile.backRatio,profile.edgeRatio,profile.scatter,profile.angle].join('_'),ensureSolvableAfterWin:true,
  generation:{tutorial,levelNumber,seed,difficulty:profile.tier,tileCount:profile.tiles,deckCount,profile:{...profile}},concealedBlocks:concealed,blocks,groups,placements};
 const byId=new Map(placements.map(p=>[p.blockId,p]));
 const initial:RulesPosition={phase:'Collecting',blocks:blocks.map(definition=>({definition,placement:byId.get(definition.id)!,location:'board',enterOrder:null})),
  groups:groups.map(definition=>({definition,integrity:'intact',everBroken:false})),bufferIds:[],melds:[],logicalLocks:[],bufferCapacity:6,
  inventory:{blockIds:blocks.map(b=>b.id),groupIds:groups.map(g=>g.id),totalTiles:profile.tiles,maxCopies:deckCount*4}};
 const preferred=findGroupClearingRoute(initial);
 // 发牌证书必须按正式胡牌安全策略重放；旧搜索的大招可能多清牌，不能直接拿其点击前缀作证书。
 const route=(preferred&&completeCommittedClearingRoute(initial,preferred))
  ?? findCommittedClearingRoute(initial,{remaining:512,visited:0});
 if(!route)throw Error('Generated layout has no verified route; seed='+seed+' tiles='+profile.tiles);
 return{level,route,profile};
}

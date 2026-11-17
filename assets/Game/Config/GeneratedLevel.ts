import type {Card,Rank} from '../Domain/CardTypes';
import {SUITS} from '../Domain/CardTypes';
import type {BlockDefinition} from '../Domain/BlockTypes';
import type {LevelDefinition,Placement} from '../Domain/LevelDefinition';
import {MahjongGeometry,containPilePose} from '../Domain/MahjongGeometry';
import type {RawTilePose} from '../Domain/MahjongGeometry';
import {findGroupClearingRoute} from '../Domain/EndgamePlanner';
import type {RulesPosition} from '../Domain/GameState';
import {chooseDifficulty,LEVEL_POLICY} from './DifficultyProfiles';
import type {DifficultyProfile} from './DifficultyProfiles';
export interface GeneratedLevel {readonly level:LevelDefinition;readonly route:readonly string[];readonly profile:DifficultyProfile;}
/** 中文注释：显式种子驱动，不读取墙钟/随机全局；同参数必得同关。 */
export function generateLevel(levelNumber:number,seed:number,profile=chooseDifficulty(levelNumber)):GeneratedLevel{
 if(!Number.isInteger(seed)||!Number.isSafeInteger(levelNumber)||levelNumber<1||profile.tiles%3||profile.tiles<48||profile.tiles>LEVEL_POLICY.maxTiles)throw Error('Invalid generation input');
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
 if(profile.tiles%12!==0)throw Error('Generation requires complete 12-tile packets');
 const chosen=shuffle(chunks).slice(0,profile.tiles/12);
 // 教学关保留吃/碰/杠机会；只交换完整等库存包，不改变每种牌四张的库存约束。
 if(levelNumber<=3){
  for(const kind of ['kong','pung']){
   const matches=(chunk:typeof chosen[number])=>kind==='kong'?chunk[0].length===4:chunk[0][0].rank===chunk[0][1].rank&&chunk[0].length===3;
   if(!chosen.some(matches)){const candidate=chunks.find(c=>matches(c)&&!chosen.includes(c));if(candidate){const replace=chosen.findIndex(c=>c[0].length===3&&c[0][0].rank!==c[0][1].rank);if(replace>=0)chosen[replace]=candidate;}}
  }
 }
 const selected=shuffle(chosen.flat());
 const sequenceIndices=shuffle(selected.map((c,i)=>c.length===3&&c[0].rank!==c[1].rank?i:-1).filter(i=>i>=0));
 const gaps=new Set(sequenceIndices.slice(0,Math.min(sequenceIndices.length,Math.round(selected.reduce((n,c)=>n+(c.length===4?2:1),0)*profile.gapRatio))));
 const blocks:BlockDefinition[]=[],groups:Array<{id:string;blockIds:readonly [string,string]}>=[],raw:RawTilePose[]=[];
 const concealed:Record<string,'back'|'edge'>={};
 const serial=(p:string,n:number)=>p+String(n+1).padStart(2,'0');
 const singlesByLayer=new Map<number,RawTilePose[]>();
 selected.forEach((cards,i)=>{
  const group=serial('G',i),one=serial('B',i*2),two=serial('B',i*2+1),same=cards[0].rank===cards[1].rank,gap=gaps.has(i);
  const kong=cards.length===4;
  if(kong)blocks.push({id:one,groupId:group,kind:'identicalPair',cards:[cards[0],cards[1]]},{id:two,groupId:group,kind:'identicalPair',cards:[cards[2],cards[3]]});
  else blocks.push({id:one,groupId:group,kind:'single',cards:[cards[gap?1:0]]},{id:two,groupId:group,kind:same?'identicalPair':gap?'gapPair':'sequencePair',cards:[cards[gap?0:1],cards[2]]});
  groups.push({id:group,blockIds:[one,two]});
  const layer=Math.floor(i/12),slot=i%12,row=Math.floor(slot/2),col=slot%2;
  const jitter=()=> (next()-.5)*(28+24*profile.scatter);
  const y=245+row*124+(col?16:-8)+jitter(),depth=layer*105+slot*5+72;
  for(const [id,count,x]of [[one,kong?2:1,94+col*290],[two,2,226+col*290]] as const){
   const pose:RawTilePose={id,count,x:x+jitter(),y:y+jitter(),width:86,angle:(next()-.5)*2*profile.angle,tilt:-30-next()*12,depth,joined:count===2};raw.push(pose);
   if(count===1){const list=singlesByLayer.get(layer)??[];list.push(pose);singlesByLayer.set(layer,list);}
  }
 });
 // 配牌远近也是难度：同层单块交换位置，但保留组层级和实体深度；并非给同组加消除特权。
 for(const list of singlesByLayer.values()){
  const moved=list.filter(()=>next()<profile.scatter),positions=shuffle(moved.map(p=>({x:p.x,y:p.y})));
  moved.forEach((p,i)=>{const idx=raw.indexOf(p);raw[idx]={...p,...positions[i]};});
 }
 const hidden=shuffle(raw.map((_,i)=>i));
 const backSingle=hidden.findIndex(index=>raw[index].count===1);
 if(backSingle>=0)[hidden[0],hidden[backSingle]]=[hidden[backSingle],hidden[0]];
 // 首关和使用旧难度存档的玩家也能遇到翻面道具的目标。
 const backs=Math.max(backSingle>=0?1:0,Math.round(raw.length*profile.backRatio));
 const edges=Math.round(raw.length*profile.edgeRatio);
 hidden.forEach((index,i)=>{if(i>=backs+edges)return;const p=raw[index],pose=i<backs?'back':'edge';concealed[p.id]=pose;raw[index]={...p,tilt:pose==='back'?151:75};});
 const geometry=new MahjongGeometry(raw.map(p=>({...p,...containPilePose({...p,depth:p.depth??0},p.count,{left:28,right:622,top:184,bottom:978})})),{left:28,right:622,top:184,bottom:978});
 const placements:Placement[]=blocks.map((b,i)=>({blockId:b.id,x:360,y:480,layer:Math.floor(i/24)+1,blockedBy:[],coveredBy:[],pile:geometry.getPose(b.id)}));
 const level:LevelDefinition={id:'level-'+levelNumber,contentVersion:LEVEL_POLICY.version+'-'+(seed>>>0)+'-p'+[profile.tier,profile.tiles,profile.gapRatio,profile.backRatio,profile.edgeRatio,profile.scatter,profile.angle].join('_'),ensureSolvableAfterWin:true,
  generation:{levelNumber,seed,difficulty:profile.tier,tileCount:profile.tiles,deckCount,profile:{...profile}},concealedBlocks:concealed,blocks,groups,placements};
 const byId=new Map(placements.map(p=>[p.blockId,p]));
 const initial:RulesPosition={phase:'Collecting',blocks:blocks.map(definition=>({definition,placement:byId.get(definition.id)!,location:'board',enterOrder:null})),
  groups:groups.map(definition=>({definition,integrity:'intact',everBroken:false})),bufferIds:[],melds:[],logicalLocks:[],
  inventory:{blockIds:blocks.map(b=>b.id),groupIds:groups.map(g=>g.id),totalTiles:profile.tiles,maxCopies:deckCount*4}};
 const route=findGroupClearingRoute(initial);
 if(!route)throw Error('Generated layout has no verified route; seed='+seed);
 return{level,route,profile};
}

// 只按已确认成功结算贡献1分。周期取服务端北京时间，永久凭据防止重试和跨周重记。
const {createHash}=require('crypto'),regions=require('./daily-regions.json');
const hash=(...parts)=>createHash('sha256').update(parts.join('|')).digest('hex');
const missing=e=>e.errCode===-501001||e.code===-501001||/document not found|does not exist/i.test(String(e.errMsg||e.message||''));
const read=async ref=>{try{return(await ref.get()).data;}catch(e){if(missing(e))return null;throw e;}};
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const profile=row=>({name:typeof row?.nickname==='string'?Array.from(row.nickname).slice(0,16).join(''):'未设置昵称',avatarUrl:typeof row?.avatarUrl==='string'&&/^https:\/\/(?:[a-z0-9-]+\.)*qlogo\.cn\//i.test(row.avatarUrl)?row.avatarUrl:''});
function dailyWeek(now){
 if(!Number.isFinite(now))throw Error('Invalid server time');
 const day=Math.floor((now+8*3600000)/86400000),monday=day-((day+3)%7),start=monday*86400000-8*3600000;
 return{id:new Date(start+8*3600000).toISOString().slice(0,10),start,end:start+7*86400000};
}
async function awardDailyWin(tx,owner,oldState,state,row,now){
 if(!state.last||state.last.outcome!=='won'||state.last.id===oldState?.last?.id)return;
 if(!regions.some(r=>r.id===state.last.region))throw Error('Invalid winning region');
 const week=dailyWeek(now),region=state.last.region,receiptRef=tx.collection('daily_win_receipts').doc(hash(owner,state.last.id));
 if(await read(receiptRef))throw Error('Daily winning receipt already exists');
 const playerRef=tx.collection('daily_player_weeks').doc(hash(owner,week.id,region)),regionRef=tx.collection('daily_region_weeks').doc(week.id+'-'+region);
 const [oldPlayer,oldRegion]=await Promise.all([read(playerRef),read(regionRef)]);
 if(oldPlayer&&(!natural(oldPlayer.points)||oldPlayer.owner!==owner||oldPlayer.region!==region||oldPlayer.week!==week.id)||oldRegion&&(!natural(oldRegion.points)||oldRegion.region!==region||oldRegion.week!==week.id))throw Error('Invalid contribution record');
 const delta=Number.isSafeInteger(state.last.points)&&state.last.points>=1&&state.last.points<=2?state.last.points:1;
 const points=(oldPlayer?.points??0)+delta,total=(oldRegion?.points??0)+delta;if(!natural(points)||!natural(total))throw Error('Contribution overflow');
 let leader=oldRegion?.leader??null;
 if(!leader||points>leader.points)leader={owner,points,reachedAt:now,ties:1,...profile(row)};
 else if(points===leader.points&&owner!==leader.owner)leader={...leader,ties:leader.ties+1};
 await receiptRef.set({data:{owner,roundId:state.last.id,region,week:week.id,points:delta,settledAt:now}});
 await playerRef.set({data:{owner,region,week:week.id,points,updatedAt:now}});
 await regionRef.set({data:{region,week:week.id,points:total,leader,updatedAt:now}});
}
function dailyBoard(week,records,region,ownPoints,now){
 const map=new Map(records.map(r=>[r.region,r]));
 const ordered=regions.map(r=>{const record=map.get(r.id);if(record&&!natural(record.points))throw Error('Invalid region score');return{region:r.id,name:r.name,points:record?.points??0,leader:record?.leader??null};}).sort((a,b)=>b.points-a.points||a.region.localeCompare(b.region));
 let previous=-1,rank=0;
 const entries=ordered.map((r,i)=>{if(r.points!==previous){previous=r.points;rank=i+1;}const top=r.leader;return{region:r.region,name:r.name,rank:r.points>0?rank:null,points:r.points,leader:top?{...profile({nickname:top.name,avatarUrl:top.avatarUrl}),points:top.points,tied:top.ties>1}:null};});
 const mine=entries.find(r=>r.region===region)??null;
 return{version:1,week:week.id,weekStart:week.start,weekEnd:week.end,serverNow:now,entries,mine:mine?{...mine,contribution:ownPoints}:null};
}
async function loadDailyBoard(db,owner,now){
 const row=await read(db.collection('world_scores').doc(owner));
 if(Math.max(row?.level??0,row?.normalCompleted??0)<3)throw Error('成功通关普通模式3关后解锁每日挑战');
 const week=dailyWeek(now),region=row?.daily?.region??null;
 const [totals,own]=await Promise.all([
  db.collection('daily_region_weeks').where({week:week.id}).limit(100).get(),
  region?read(db.collection('daily_player_weeks').doc(hash(owner,week.id,region))):null,
 ]);
 if(own&&!natural(own.points))throw Error('Invalid player contribution');
 return dailyBoard(week,totals.data,region,own?.points??0,now);
}
module.exports={dailyWeek,awardDailyWin,dailyBoard,loadDailyBoard};

// 娱乐榜：客户端计算分数，云端按微信身份和局号入账；保留旧操作记录入口供升级中的待同步局使用。
const cloud=require('wx-server-sdk');
const {WeeklyCompetition,competitionWeek}=require('./weekly-core');
const {createHash}=require('crypto');
const {randomInt}=require('crypto');
const VERSION='arena-cloud-v1-endless10-magnet1';
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV});const db=cloud.database();
const key=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const missing=e=>e.errCode===-501001||e.code===-501001||/document not found|does not exist/i.test(String(e.errMsg||e.message||''));
async function read(ref){try{const data=(await ref.get()).data??null;if(data&&Object.prototype.hasOwnProperty.call(data,'_openid'))throw Error('Client-authored arena record rejected');return data;}catch(e){if(missing(e))return null;throw e;}}
const attemptRef=(store,id)=>store.collection('arena_attempts').doc(key(id));
// 180 张牌，每组至少 3 张，常规最多 60 组，每组基础分至多 7、连击至多 5；V1.1 起胡牌八型额外加 10~80 分计入 basePoints。
// 按交接文档为高番胡牌与历史版本留足余量，限制单局分项与总分，不限制周累计。
const MAX_BASE=2000,MAX_COMBO=1000,MAX_TOTAL=3000;
function localScore(value,createdAt,now){
 const reject=reason=>{
  console.warn('[arenaWeekly] rejected suspicious score',{reason});
  throw Object.assign(Error(reason),{invalidArenaScore:true});
 };
 if(!value||typeof value!=='object'||Array.isArray(value))reject('擂台成绩格式无效');
 const names=['basePoints','comboPoints','totalPoints','moveCount','elapsedMs'];
 if(names.some(name=>!Number.isSafeInteger(value[name])||value[name]<0))reject('擂台成绩字段无效');
 if(value.basePoints+value.comboPoints!==value.totalPoints)reject('擂台积分合计不一致');
 if(value.basePoints>MAX_BASE||value.comboPoints>MAX_COMBO||value.totalPoints>MAX_TOTAL)reject('擂台单局积分超出上限');
 if(value.moveCount>100000||(value.totalPoints>0&&value.moveCount<1))reject('擂台操作次数异常');
 if(!Number.isSafeInteger(createdAt)||createdAt<0)reject('擂台开局时间无效');
 const realElapsedMs=Math.max(0,now-createdAt);
 if(value.elapsedMs>86400000||value.elapsedMs>realElapsedMs+15000)reject('擂台用时超出实际开局时长');
 return{awardedPoints:value.totalPoints,basePoints:value.basePoints,comboPoints:value.comboPoints,moveCount:value.moveCount,elapsedMs:value.elapsedMs};
}
function groupsOfTen(ids){
 const groups=[];
 for(let i=0;i<ids.length;i+=10)groups.push(ids.slice(i,i+10));
 return groups;
}
async function loadLegacyTargets(periodId,missingIds,targetById){
 const latest=playerId=>db.collection('arena_weekly_thrones').where({periodId,playerId}).orderBy('publishedAt','desc');
 const addLatest=target=>{
  if(!target||Object.prototype.hasOwnProperty.call(target,'_openid'))return;
  const old=targetById.get(target.playerId);
  if(!old||target.publishedAt>old.publishedAt)targetById.set(target.playerId,target);
 };
 await Promise.all(groupsOfTen(missingIds).map(async group=>{
  const {data}=await latest(db.command.in(group)).limit(100).get();
  data.forEach(addLatest);
  // 只有满页时，少数玩家的大量历史记录才可能挤掉同组其他人的记录。
  if(data.length===100){
   await Promise.all(group.filter(id=>!targetById.has(id)).map(async id=>{
    // 单查也过滤非法记录，避免最新一条带 _openid 时遮住合法的旧发布。
    const found=await latest(id).limit(100).get();
    found.data.forEach(addLatest);
   }));
  }
 }));
}
async function owned(id,player){if(typeof id!=='string'||!id||id.length>160)throw Error('Invalid attempt');const a=await read(attemptRef(db,id));if(!a||a.playerId!==player)throw Error('Attempt not found');return a;}
const settle=new WeeklyCompetition({serverNow:()=>Date.now(),transaction:work=>db.runTransaction(async tx=>work({
 receipt:id=>read(tx.collection('arena_settlements').doc(key(id))),
 attempt:id=>read(tx.collection('arena_verified_attempts').doc(key(id))),
 lifetime:async player=>(await read(tx.collection('arena_totals').doc(key(player))))?.points??0,
 weekPoints:async(player,period)=>(await read(tx.collection('arena_weekly_scores').doc(key(player,period))))?.points??0,
 commit:async(receipt,total,weekly)=>{
  await tx.collection('arena_settlements').doc(key(receipt.attemptId)).set({data:receipt});
  await tx.collection('arena_totals').doc(key(receipt.playerId)).set({data:{playerId:receipt.playerId,points:total}});
  await tx.collection('arena_weekly_scores').doc(key(receipt.playerId,receipt.periodId)).set({data:{playerId:receipt.playerId,periodId:receipt.periodId,points:weekly}});
  await tx.collection('arena_verified_attempts').doc(key(receipt.attemptId)).update({data:{status:'settled'}});
 }
}))});
exports.main=async event=>{
 // 初始化仅能创建固定集合，不接受集合名、分数、权限或任何用户数据；供云控制台部署测试使用。
 if(event?.action==='initialize'){
  const names=['arena_attempts','arena_trace_chunks','arena_verified_attempts','arena_settlements','arena_weekly_scores','arena_totals','arena_weekly_thrones'];
  const collections=await Promise.all(names.map(async name=>{try{await db.createCollection(name);return{name,ready:true};}catch(error){if(/already exists|already exist|已存在|collection exist|table exist/i.test(String(error.errMsg||error.message||'')))return{name,ready:true};console.error('[arenaWeekly] provision failed',name,error);return{name,ready:false};}}));
  return{ok:collections.every(c=>c.ready),collections,requiresPermissions:true};
 }
 const player=cloud.getWXContext().OPENID;if(!player)return{ok:false,error:'微信身份不可用'};
 try{
  if(event?.action==='start'){
   const nonce=event.nonce;if(typeof nonce!=='string'||!nonce||nonce.length>160)throw Error('Invalid request nonce');
   const id='ac-'+key(player,nonce),seed=randomInt(0,0x7fffffff),createdAt=Date.now();
   const targetId=event.targetAttemptId;
   if(targetId!==undefined&&(typeof targetId!=='string'||!targetId||targetId.length>160))throw Error('Invalid challenge target');
   const attempt=await db.runTransaction(async tx=>{const ref=attemptRef(tx,id),old=await read(ref);if(old){if(old.playerId!==player||old.challenge?.targetAttemptId!==(targetId||undefined))throw Error('Attempt request changed');return old;}
    let challenge;
    if(targetId){const target=await read(tx.collection('arena_weekly_thrones').doc(key(targetId)));
     if(!target||target.attemptId!==targetId||target.playerId===player||target.periodId!==competitionWeek(createdAt).id||!Number.isSafeInteger(target.score)||target.score<0)throw Error('Challenge target unavailable');
     challenge={targetAttemptId:targetId,targetPlayerId:target.playerId,targetScore:target.score};
    }
    const a={id,playerId:player,seed,createdAt,rulesVersion:VERSION,status:'playing',...(challenge?{challenge}:{})};await ref.set({data:a});return a;});
   return{ok:true,attempt:{id:attempt.id,seed:attempt.seed,rulesVersion:attempt.rulesVersion,createdAt:attempt.createdAt,...(attempt.challenge?{challenge:attempt.challenge}:{})}};
  }
  if(event?.action==='chunk'){
   const a=await owned(event.attemptId,player);if(a.status!=='playing')return{ok:true,submitted:true};
   const {index,payload}=event;if(!Number.isInteger(index)||index<0||index>=128||typeof payload!=='string'||Buffer.byteLength(payload)>120000)throw Error('Invalid trace chunk');
   await db.runTransaction(async tx=>{const ref=tx.collection('arena_trace_chunks').doc(key(a.id,index)),old=await read(ref);if(old){if(old.payload!==payload)throw Error('Trace changed');return;}await ref.set({data:{attemptId:a.id,playerId:player,index,payload}});});return{ok:true};
  }
  if(event?.action==='submit'){
   const a=await owned(event.attemptId,player),old=await read(db.collection('arena_settlements').doc(key(a.id)));if(old)return{ok:true,receipt:await settle.settle(player,a.id)};
   let verified=await read(db.collection('arena_verified_attempts').doc(key(a.id)));
   if(!verified){
    let result;
    if(event.score!==undefined){
     if(event.chunks!==undefined)throw Error('Conflicting score sources');
     result=localScore(event.score,a.createdAt,Date.now());
    }else{
     // 旧客户端已落盘的局继续完成；新客户端只需一次 submit，不加载重放规则。
     const {verify,MAX_COMMANDS}=require('./verify');
     const count=event.chunks;if(!Number.isInteger(count)||count<1||count>128)throw Error('Invalid trace size');
     const commands=[];for(let i=0;i<count;i++){const chunk=await read(db.collection('arena_trace_chunks').doc(key(a.id,i)));if(!chunk||chunk.playerId!==player)throw Error('Trace incomplete');const batch=JSON.parse(chunk.payload);if(!Array.isArray(batch)||commands.length+batch.length>MAX_COMMANDS)throw Error('Invalid trace size');for(const command of batch)commands.push(command);}
     result=verify(a,commands,Date.now());
    }
    await db.runTransaction(async tx=>{const ref=tx.collection('arena_verified_attempts').doc(key(a.id));if(await read(ref))return;await ref.set({data:{id:a.id,playerId:player,status:'verified',...result,...(a.challenge?{challenge:a.challenge}:{})}});await attemptRef(tx,a.id).update({data:{status:'verified'}});});
   }
   return{ok:true,receipt:await settle.settle(player,a.id)};
  }
  if(event?.action==='publish'){
   const a=await owned(event.attemptId,player);
   if(a.challenge)throw Error('Challenge attempt cannot publish a first-host throne');
   const receipt=await read(db.collection('arena_settlements').doc(key(a.id)));
   if(!receipt||receipt.attemptId!==a.id||receipt.playerId!==player)throw Error('Attempt not settled');
   const publication=await db.runTransaction(async tx=>{
    const ref=tx.collection('arena_weekly_thrones').doc(key(a.id));
    const current=await read(ref);
    // 先查已发布记录：上周写入成功但回执丢失时，重试仍须返回原结果。
    if(current){
     if(current.attemptId!==a.id||current.playerId!==player)throw Error('Publication ownership mismatch');
     // 兼容此前已发布但尚无 active 指针的记录；旧请求不得覆盖更新的擂台。
     const activeRef=tx.collection('arena_weekly_thrones').doc(key('active',receipt.periodId,player)),active=await read(activeRef);
     if(!active||active.publishedAt<current.publishedAt)await activeRef.set({data:{kind:'active',attemptId:a.id,playerId:player,periodId:receipt.periodId,score:receipt.points,publishedAt:current.publishedAt}});
     return{attemptId:a.id,periodId:receipt.periodId,score:receipt.points,publishedAt:current.publishedAt,status:'published'};
    }
    if(receipt.periodId!==competitionWeek(Date.now()).id)throw Error('This round belongs to a closed competition week');
    const publishedAt=Date.now();
    await ref.set({data:{attemptId:a.id,playerId:player,periodId:receipt.periodId,score:receipt.points,publishedAt}});
    // 同一玩家本周可多次发擂台；榜单只展示最近一次。旧目标记录仍保留，保证已打开的挑战目标不被改写。
    await tx.collection('arena_weekly_thrones').doc(key('active',receipt.periodId,player)).set({data:{kind:'active',attemptId:a.id,playerId:player,periodId:receipt.periodId,score:receipt.points,publishedAt}});
    return{attemptId:a.id,periodId:receipt.periodId,score:receipt.points,publishedAt,status:'published'};
   });
   return{ok:true,publication};
  }
  if(event?.action==='list'){
   const serverTime=Date.now(),period=competitionWeek(serverTime);
   // ArenaOverlay 按每页 7 人翻页，未指定时保留完整前 50 名。
   const limit=Number.isInteger(event.limit)&&event.limit>=1&&event.limit<=50?event.limit:50;
   const [result,own,total]=await Promise.all([db.collection('arena_weekly_scores').where({periodId:period.id,points:db.command.gt(0)}).orderBy('points','desc').limit(limit).get(),read(db.collection('arena_weekly_scores').doc(key(player,period.id))),read(db.collection('arena_totals').doc(key(player)))]);
   const rows=result.data.filter(r=>!Object.prototype.hasOwnProperty.call(r,'_openid'));
   const ids=Array.from(new Set(rows.map(r=>r.playerId)));
   // CloudBase IN 查询按十人分批，榜单最多50人；每人只有一个 active 文档，避免扫遍历史擂台。
   const groups=groupsOfTen(ids);
   const [profileGroups,targetGroups]=await Promise.all([
    Promise.all(groups.map(group=>db.collection('world_scores').where({_id:db.command.in(group)}).limit(10).get())),
    Promise.all(groups.map(group=>db.collection('arena_weekly_thrones').where({kind:'active',periodId:period.id,playerId:db.command.in(group)}).limit(10).get()))
   ]);
   const profiles=profileGroups.flatMap(group=>group.data);
   const targetById=new Map(targetGroups.flatMap(group=>group.data).filter(t=>!Object.prototype.hasOwnProperty.call(t,'_openid')).map(t=>[t.playerId,t]));
   await loadLegacyTargets(period.id,ids.filter(id=>!targetById.has(id)),targetById);
   const profileById=new Map(profiles.map(p=>[p._id,p]));
   const entries=rows.map(r=>{const profile=profileById.get(r.playerId),target=targetById.get(r.playerId);return{rank:rows.filter(p=>p.points>r.points).length+1,name:profile?.nickname||'玩家'+key(r.playerId).slice(-4),avatarUrl:profile?.avatarUrl||'',score:r.points,self:r.playerId===player,target:target?{attemptId:target.attemptId,score:target.score,publishedAt:target.publishedAt}:null};});
   let rank=entries.find(entry=>entry.self)?.rank;
   if(own?.points>0&&rank===undefined){
    const higher=await db.collection('arena_weekly_scores').where({periodId:period.id,points:db.command.gt(own.points)}).count();
    rank=higher.total+1;
   }
   return{ok:true,serverTime,period,entries,self:own?.points>0?{rank,name:'我',score:own.points,self:true}:null,lifetimePoints:total?.points??0};
  }
  if(event?.action==='settle')return{ok:true,receipt:await settle.settle(player,event.attemptId)};
  if(event?.action==='status'){
   const serverTime=Date.now(),period=competitionWeek(serverTime);
   const [weekly,total]=await Promise.all([read(db.collection('arena_weekly_scores').doc(key(player,period.id))),read(db.collection('arena_totals').doc(key(player)))]);
   return{ok:true,serverTime,period,weeklyPoints:weekly?.points??0,lifetimePoints:total?.points??0};
  }
  return{ok:false,error:'未知操作'};
 }catch(error){
  if(error.invalidArenaScore===true)return{ok:false,error:error.message};
  console.error('[arenaWeekly] settlement failed',error);return{ok:false,error:'擂台结算尚未完成，请联网后重试'};
 }
};

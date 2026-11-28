// 只接收attemptId；读取服务端已验证结果。客户端不得写下列集合。
const cloud=require('wx-server-sdk');
const {WeeklyCompetition,competitionWeek}=require('./weekly-core');
const {createHash}=require('crypto');
const {randomInt}=require('crypto');
const {verify,VERSION,MAX_COMMANDS}=require('./verify');
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV});const db=cloud.database();
const key=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const missing=e=>e.errCode===-501001||e.code===-501001||/document not found|does not exist/i.test(String(e.errMsg||e.message||''));
async function read(ref){try{const data=(await ref.get()).data??null;if(data&&Object.prototype.hasOwnProperty.call(data,'_openid'))throw Error('Client-authored arena record rejected');return data;}catch(e){if(missing(e))return null;throw e;}}
const attemptRef=(store,id)=>store.collection('arena_attempts').doc(key(id));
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
  const names=['arena_attempts','arena_trace_chunks','arena_verified_attempts','arena_settlements','arena_weekly_scores','arena_totals'];
  const collections=await Promise.all(names.map(async name=>{try{await db.createCollection(name);return{name,ready:true};}catch(error){if(/already exists|already exist|已存在|collection exist/i.test(String(error.errMsg||error.message||'')))return{name,ready:true};console.error('[arenaWeekly] provision failed',name,error);return{name,ready:false};}}));
  return{ok:collections.every(c=>c.ready),collections,requiresPermissions:true};
 }
 const player=cloud.getWXContext().OPENID;if(!player)return{ok:false,error:'微信身份不可用'};
 try{
  if(event?.action==='start'){
   const nonce=event.nonce;if(typeof nonce!=='string'||!nonce||nonce.length>160)throw Error('Invalid request nonce');
   const id='ac-'+key(player,nonce),seed=randomInt(0,0x7fffffff),createdAt=Date.now();
   const attempt=await db.runTransaction(async tx=>{const ref=attemptRef(tx,id),old=await read(ref);if(old){if(old.playerId!==player)throw Error('Wrong player');return old;}const a={id,playerId:player,seed,createdAt,rulesVersion:VERSION,status:'playing'};await ref.set({data:a});return a;});
   return{ok:true,attempt:{id:attempt.id,seed:attempt.seed,rulesVersion:attempt.rulesVersion,createdAt:attempt.createdAt}};
  }
  if(event?.action==='chunk'){
   const a=await owned(event.attemptId,player);if(a.status!=='playing')return{ok:true,submitted:true};
   const {index,payload}=event;if(!Number.isInteger(index)||index<0||index>=128||typeof payload!=='string'||Buffer.byteLength(payload)>120000)throw Error('Invalid trace chunk');
   await db.runTransaction(async tx=>{const ref=tx.collection('arena_trace_chunks').doc(key(a.id,index)),old=await read(ref);if(old){if(old.payload!==payload)throw Error('Trace changed');return;}await ref.set({data:{attemptId:a.id,playerId:player,index,payload}});});return{ok:true};
  }
  if(event?.action==='submit'){
   const a=await owned(event.attemptId,player),old=await read(db.collection('arena_settlements').doc(key(a.id)));if(old)return{ok:true,receipt:await settle.settle(player,a.id)};
   const count=event.chunks;if(!Number.isInteger(count)||count<1||count>128)throw Error('Invalid trace size');
   let verified=await read(db.collection('arena_verified_attempts').doc(key(a.id)));
   if(!verified){
    const commands=[];for(let i=0;i<count;i++){const chunk=await read(db.collection('arena_trace_chunks').doc(key(a.id,i)));if(!chunk||chunk.playerId!==player)throw Error('Trace incomplete');const batch=JSON.parse(chunk.payload);if(!Array.isArray(batch)||commands.length+batch.length>MAX_COMMANDS)throw Error('Invalid trace size');for(const command of batch)commands.push(command);}
    const result=verify(a,commands,Date.now());
    await db.runTransaction(async tx=>{const ref=tx.collection('arena_verified_attempts').doc(key(a.id));if(await read(ref))return;await ref.set({data:{id:a.id,playerId:player,status:'verified',...result}});await attemptRef(tx,a.id).update({data:{status:'verified'}});});
   }
   return{ok:true,receipt:await settle.settle(player,a.id)};
  }
  if(event?.action==='list'){
   const serverTime=Date.now(),period=competitionWeek(serverTime);
   const [result,own,total]=await Promise.all([db.collection('arena_weekly_scores').where({periodId:period.id,points:db.command.gt(0)}).orderBy('points','desc').limit(50).get(),read(db.collection('arena_weekly_scores').doc(key(player,period.id))),read(db.collection('arena_totals').doc(key(player)))]);
   const rows=result.data.filter(r=>!Object.prototype.hasOwnProperty.call(r,'_openid'));
   const ids=Array.from(new Set(rows.map(r=>r.playerId)));
   const profiles=ids.length?(await db.collection('world_scores').where({_id:db.command.in(ids)}).limit(50).get()).data:[];
   const profileById=new Map(profiles.map(p=>[p._id,p]));
   const entries=rows.map(r=>{const profile=profileById.get(r.playerId);return{rank:rows.filter(p=>p.points>r.points).length+1,name:profile?.nickname||'玩家'+key(r.playerId).slice(-4),avatarUrl:profile?.avatarUrl||'',score:r.points,self:r.playerId===player};});
   let rank=0;if(own?.points>0){const higher=await db.collection('arena_weekly_scores').where({periodId:period.id,points:db.command.gt(own.points)}).count();rank=higher.total+1;}
   return{ok:true,serverTime,period,entries,self:own?.points>0?{rank,name:'我',score:own.points,self:true}:null,lifetimePoints:total?.points??0};
  }
  if(event?.action==='settle')return{ok:true,receipt:await settle.settle(player,event.attemptId)};
  if(event?.action==='status'){
   const serverTime=Date.now(),period=competitionWeek(serverTime);
   const [weekly,total]=await Promise.all([read(db.collection('arena_weekly_scores').doc(key(player,period.id))),read(db.collection('arena_totals').doc(key(player)))]);
   return{ok:true,serverTime,period,weeklyPoints:weekly?.points??0,lifetimePoints:total?.points??0};
  }
  return{ok:false,error:'未知操作'};
 }catch(error){console.error('[arenaWeekly] settlement failed',error);return{ok:false,error:'擂台结算尚未完成，请重试或检查对局验证状态'};}
};

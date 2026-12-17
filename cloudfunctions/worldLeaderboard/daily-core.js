// 纯业务：服务器时间/种子由云函数注入，同一玩家文档事务更新入场和结果。
const regions=new Set(['beijing','tianjin','hebei','shanxi','neimenggu','liaoning','jilin','heilongjiang','shanghai','jiangsu','zhejiang','anhui','fujian','jiangxi','shandong','henan','hubei','hunan','guangdong','guangxi','hainan','chongqing','sichuan','guizhou','yunnan','xizang','shaanxi','gansu','qinghai','ningxia','xinjiang','taiwan','hongkong','macau']);
const dailyError=message=>Object.assign(Error(message),{dailyBusiness:true});
const dayOf=now=>Math.floor((now+8*3600000)/86400000);
const {normalizeProgress,selectRegion,advanceProgress}=require('./daily-progress');
exports.runDaily=(event,row,now,seed)=>{
 const completed=Math.max(row?.level??0,row?.normalCompleted??0);
 if(!Number.isSafeInteger(completed)||completed<3)throw dailyError('成功通关普通模式3关后解锁每日挑战');
 const day=dayOf(now),s=row?.daily?JSON.parse(JSON.stringify(row.daily)):{version:1,region:null,titleLevel:null,sequence:0,day,used:0,wins:0,active:null,last:null};
 if(s.version!==1||!Number.isSafeInteger(s.sequence)||!Number.isSafeInteger(s.used)||s.used<0||s.used>3||!Number.isSafeInteger(s.wins)||s.wins<0||s.region&&!regions.has(s.region))throw dailyError('每日进度数据异常');
 // 旧存档仅补称号字段，保留当前地区、免费次数、胜局和入场凭据；晋级门槛另批确认。
 if(s.titleLevel===undefined)s.titleLevel=s.region?1:null;
 if(s.region?(!Number.isInteger(s.titleLevel)||s.titleLevel<1||s.titleLevel>10):s.titleLevel!==null)throw dailyError('每日称号数据异常');
 normalizeProgress(s);
 if(s.day!==day){s.day=day;s.used=0;}
 const a=event.action;
 if(a==='daily-select'){
  if(!regions.has(event.region))throw dailyError('无效地区');
  selectRegion(s,event.region,now);
 }else if(a==='daily-prepare'){
  if(!s.region)throw dailyError('请先确认地区');
  if(typeof event.requestId!=='string'||!/^daily-[a-zA-Z0-9-]{8,100}$/.test(event.requestId))throw dailyError('无效开局请求');
  if(s.active){if(s.active.requestId!==event.requestId)throw dailyError('上一局尚未处理，请重新进入每日大厅');}
  else{
   if(s.last?.requestId===event.requestId)throw dailyError('该局已经结束');
   const payment=event.adCompleted===true?'ad':s.used<3?'free':'ad';
   // 与现有激励视频信任模型一致，记录客户端完整观看确认，不冒称服务器广告回执验证。
   if(payment==='ad'&&event.adCompleted!==true)throw dailyError('免费次数已用完，请完整观看视频');
   s.sequence++;s.active={id:'daily-round-'+s.sequence,requestId:event.requestId,region:s.region,seed:seed|0,status:'loading',payment,preparedAt:now,enteredAt:null};
  }
 }else if(a==='daily-enter'){
  if(!s.active||s.active.id!==event.roundId)throw dailyError('开局凭据无效');
  if(s.active.status==='loading'){
   if(s.active.payment==='free'){if(s.used>=3)throw dailyError('免费次数已变化，请重新开局');s.used++;}
   s.active.status='playing';s.active.enteredAt=now;
  }
 }else if(a==='daily-cancel'){
  if(s.active?.id===event.roundId&&s.active.status==='loading')s.active=null;
 }else if(a==='daily-settle'){
  if(s.last?.id===event.roundId){if(event.outcome!==s.last.outcome)throw dailyError('该局结算结果已固定');return{state:s,receipt:s.last};}
  if(!s.active||s.active.id!==event.roundId||s.active.status!=='playing')throw dailyError('无有效进行中牌局');
  if(!['won','lost','quit'].includes(event.outcome))throw dailyError('无效结算');
  if(event.outcome==='won'&&(!Number.isSafeInteger(event.moves)||event.moves<1||event.moves>10000||!Number.isFinite(event.seconds)||event.seconds<0||event.seconds>600||event.remaining!==0))throw dailyError('通关结果无效');
  if(event.outcome==='won')advanceProgress(s,now);
  s.last={id:s.active.id,requestId:s.active.requestId,region:s.active.region,outcome:event.outcome,settledAt:now};s.active=null;
 }else if(a!=='daily-load')throw dailyError('未知每日操作');
 return{state:s,receipt:s.last};
};

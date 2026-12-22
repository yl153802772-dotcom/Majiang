// 中文注释：云函数仅从微信上下文读取 OPENID，不信任客户端传来的玩家 ID 或排名。
const cloud = require('wx-server-sdk');
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV});
const db=cloud.database(),scores=db.collection('world_scores');
// 中文注释：协议上限与客户端、开放数据域一致；本常量不参与历史 score 编码。
const NORMAL_LEADERBOARD_MAX_SECONDS=840;
const LEGACY_PROGRESS_LIMIT=5000;
const SUBMIT_LEVEL_STEP=20;
function progressionLimit(previous,revision,highest,now){
  // 旧云档已有的成绩始终保留，只对本次新增的进度设限。
  if(!revision)return Math.max(highest,LEGACY_PROGRESS_LIMIT);
  const updated=previous.progressUpdatedAt;
  const elapsedMs=Number.isSafeInteger(updated)&&updated>0?Math.max(0,now-updated):0;
  return highest+Math.max(30,Math.ceil(elapsedMs/60000));
}
// 中文注释：360 保留为历史排序偏移。最大用时 840 < 关卡权重 1000，仍保证关卡优先。
const scoreOf=(level,seconds)=>level*1000+360-seconds;
const valid=(level,seconds)=>Number.isSafeInteger(level)&&level>=1&&level<=1000000&&Number.isInteger(seconds)&&seconds>=0&&seconds<=NORMAL_LEADERBOARD_MAX_SECONDS;
const COSMETIC_SLOTS=['tileBack','tableBg','blessingSkin','avatarFrame','rankBanner'];
const DEFAULT_EQUIPPED_COSMETICS={tileBack:'tile_back_jade',tableBg:'default',blessingSkin:'default',avatarFrame:'frame_cloud_novice',rankBanner:'default'};
const VALID_COSMETIC_IDS={
  tileBack:new Set(['tile_back_jade','tile_back_white_jade','tile_back_porcelain','tile_back_obsidian_gold']),
  tableBg:new Set(['default','bg_jiangnan_bamboo','bg_golden_clouds','bg_starry_pavilion']),
  blessingSkin:new Set(['default','blessing_wealth','blessing_sheep']),
  avatarFrame:new Set(['frame_cloud_novice','frame_jiangnan_bamboo','frame_porcelain','frame_golden_wheat','frame_zodiac_sheep','frame_arena_champion']),
  rankBanner:new Set(['default','banner_rank_jade','banner_rank_gold','banner_rank_festive']),
};
const ALL_OWNABLE_COSMETICS=new Set(Object.values(VALID_COSMETIC_IDS).flatMap(set=>Array.from(set)).filter(id=>id!=='default'));
function sanitizeCosmetics(raw){
  const equipped={...DEFAULT_EQUIPPED_COSMETICS},owned=[];
  if(raw&&typeof raw==='object'){
    if(raw.equipped&&typeof raw.equipped==='object'){
      for(const slot of COSMETIC_SLOTS){
        const val=raw.equipped[slot];
        if(typeof val==='string'&&VALID_COSMETIC_IDS[slot].has(val))equipped[slot]=val;
      }
    }
    if(Array.isArray(raw.owned)){
      for(const id of raw.owned){
        if(typeof id==='string'&&ALL_OWNABLE_COSMETICS.has(id)&&!owned.includes(id))owned.push(id);
      }
    }
  }
  return{equipped,owned};
}
const publicRow=(row,rank,self=false)=>({
  rank,level:row.level,seconds:row.seconds,name:row.nickname||'玩家'+row._id.slice(-4),avatarUrl:row.avatarUrl||'',
  avatarFrame:VALID_COSMETIC_IDS.avatarFrame.has(row.cosmetics?.equipped?.avatarFrame)?row.cosmetics.equipped.avatarFrame:DEFAULT_EQUIPPED_COSMETICS.avatarFrame,
  rankBanner:VALID_COSMETIC_IDS.rankBanner.has(row.cosmetics?.equipped?.rankBanner)?row.cosmetics.equipped.rankBanner:DEFAULT_EQUIPPED_COSMETICS.rankBanner,
  self,
});
const validProfile=profile=>profile&&typeof profile.nickname==='string'&&profile.nickname.trim().length>0&&
  [...profile.nickname.trim()].length<=16&&typeof profile.avatarUrl==='string'&&profile.avatarUrl.length<=512&&
  /^https:\/\/(?:[a-z0-9-]+\.)*qlogo\.cn\//i.test(profile.avatarUrl);

exports.main=async(event)=>{
  const openid=cloud.getWXContext().OPENID;
  if(!openid)return{ok:false,error:'微信身份不可用'};
  try{
    if(event.action==='daily-board'){
      const {loadDailyBoard}=require('./daily-weekly');return{ok:true,owner:openid,board:await loadDailyBoard(db,openid,Date.now())};
    }
    if(typeof event.action==='string'&&event.action.startsWith('daily-')){
      if(event.action!=='daily-load'&&event.owner!==openid)return{ok:false,error:'微信账号已变化，请重新进入'};
      const {runDaily}=require('./daily-core');
      return await db.runTransaction(async tx=>{
        const doc=tx.collection('world_scores').doc(openid);const row=(await doc.get()).data;
        const now=Date.now(),result=runDaily(event,row,now,Math.floor(Math.random()*0x7fffffff));
        if(event.action==='daily-settle'&&event.outcome==='won'){
          const {awardDailyWin}=require('./daily-weekly');await awardDailyWin(tx,openid,row.daily,result.state,row,now);
        }
        // 中文注释：daily是事务内完整状态；必须整字段替换，避免active/last从null转对象时被SDK拆成子路径更新。
        if(JSON.stringify(result.state)!==JSON.stringify(row.daily))await doc.update({data:{daily:db.command.set(result.state)}});
        return {ok:true,owner:openid,...result};
      });
    }
    if(event.action==='progress-read'||event.action==='progress-merge'){
      const merge=event.action==='progress-merge';
      if(merge&&(event.owner!==openid||!Number.isSafeInteger(event.completed)||event.completed<0||event.completed>1000000))return{ok:false,error:'无效进度或身份已变化'};
      const result=await db.runTransaction(async tx=>{
        const doc=tx.collection('world_scores').doc(openid);let previous;
        try{previous=(await doc.get()).data;}catch(error){
          if(!(error.errCode===-501001||error.code===-501001||/document not found|does not exist/i.test(String(error.errMsg||error.message||''))))throw error;
        }
        const checked=n=>n===undefined?0:Number.isSafeInteger(n)&&n>=0&&n<=1000000?n:(()=>{throw Error('Invalid cloud progress');})();
        const highest=Math.max(checked(previous?.level),checked(previous?.normalCompleted));
        const revision=previous?.progressRevision??0;if(!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid progress revision');
        const now=Date.now();
        if(merge&&event.completed>progressionLimit(previous,revision,highest,now))return{ok:false,error:'普通关进度增幅异常'};
        const completed=Math.max(highest,merge?event.completed:0);
        const changed=merge&&completed!==(previous?.normalCompleted??-1);
        if(changed){
          const fields={normalCompleted:completed,progressRevision:revision+1,progressUpdatedAt:now};
          if(previous)await doc.update({data:fields});
          else await doc.set({data:{level:0,seconds:360,score:0,...fields}});
        }
        return{ok:true,owner:openid,completed,revision:revision+(changed?1:0)};
      });return result;
    }
    if(event.action==='profile'){
      const profile=event.profile;
      if(!validProfile(profile))return{ok:false,error:'无效玩家资料'};
      const nickname=profile.nickname.trim(),avatarUrl=profile.avatarUrl;
      await db.runTransaction(async tx=>{
        const doc=tx.collection('world_scores').doc(openid);
        let previous;
        try{previous=(await doc.get()).data;}catch(error){
          const missing=error.errCode===-1||error.errCode===-501001||error.code===-501001||/document not found|does not exist/i.test(String(error.errMsg||error.message||''));
          if(!missing)throw error;
        }
        if(previous)await doc.update({data:{nickname,avatarUrl}});
        else await doc.set({data:{level:0,seconds:360,score:0,nickname,avatarUrl,updatedAt:Date.now()}});
      });
      return{ok:true};
    }
    if(event.action==='cosmetics-read'){
      const own=await scores.doc(openid).get().then(value=>value.data).catch(()=>null);
      return{ok:true,cosmetics:sanitizeCosmetics(own?.cosmetics)};
    }
    if(event.action==='cosmetics-save'){
      const incoming=sanitizeCosmetics(event.cosmetics);
      const saved=await db.runTransaction(async tx=>{
        const doc=tx.collection('world_scores').doc(openid);
        let previous;
        try{previous=(await doc.get()).data;}catch(error){
          const missing=error.errCode===-1||error.errCode===-501001||error.code===-501001||/document not found|does not exist/i.test(String(error.errMsg||error.message||''));
          if(!missing)throw error;
        }
        const prior=sanitizeCosmetics(previous?.cosmetics);
        const owned=Array.from(new Set([...prior.owned,...incoming.owned]));
        const merged={equipped:incoming.equipped,owned};
        if(previous)await doc.update({data:{cosmetics:db.command.set(merged)}});
        else await doc.set({data:{level:0,seconds:360,score:0,cosmetics:merged,updatedAt:Date.now()}});
        return merged;
      });
      return{ok:true,cosmetics:saved};
    }
    if(event.action==='submit'){
      const {level,seconds}=event;
      if(!valid(level,seconds)||seconds<(level===1?1:5))return{ok:false,error:'无效通关成绩'};
      const score=scoreOf(level,seconds);
      return await db.runTransaction(async tx=>{
        const doc=tx.collection('world_scores').doc(openid);
        let previous;
        try{previous=(await doc.get()).data;}catch(error){
          // 中文注释：PG 文档插件首次读取不存在的记录返回 -501001/Document not found。
          const missing=error.errCode===-1||error.errCode===-501001||error.code===-501001||/document not found|does not exist/i.test(String(error.errMsg||error.message||''));
          if(!missing)throw error;
        }
        // 无云档时沿用旧档迁移上限，避免绕过 progress-merge 直接提交极高关卡。
        const maxLevel=previous?Math.max(previous.level??0,previous.normalCompleted??0)+SUBMIT_LEVEL_STEP:LEGACY_PROGRESS_LIMIT;
        if(level>maxLevel)return{ok:false,error:'通关关卡跨度异常'};
        if(!previous)await doc.set({data:{level,seconds,score,updatedAt:Date.now()}});
        else if(score>previous.score)await doc.update({data:{level,seconds,score,updatedAt:Date.now()}});
        return{ok:true};
      });
    }
    if(event.action==='list'){
      const limit=Number.isInteger(event.limit)&&event.limit>=1&&event.limit<=50?event.limit:20;
      const [top,own]=await Promise.all([
        scores.where({level:db.command.gt(0)}).orderBy('score','desc').limit(limit).get(),
        scores.doc(openid).get().then(value=>value.data).catch(()=>null),
      ]);
      let lastScore=null,lastRank=0;
      const entries=top.data.map((row,i)=>{
        if(row.score!==lastScore){lastScore=row.score;lastRank=i+1;}
        return publicRow(row,lastRank,row._id===openid);
      });
      let self=own?.level>0?entries.find(entry=>entry.self)??null:null;
      if(own?.level>0&&!self){
        const higher=await scores.where({level:db.command.gt(0),score:db.command.gt(own.score)}).count();
        self=publicRow(own,higher.total+1,true);
      }
      return{ok:true,entries,self};
    }
    return{ok:false,error:'未知操作'};
  }catch(error){console.error('[worldLeaderboard] cloud failure',error);return{ok:false,error:error.dailyBusiness===true?error.message:'榜单服务暂不可用'};}
};

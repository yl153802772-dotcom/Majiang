// 每日个人长期进度，与每周地区积分独立；只能由已结算胜局推进。
const regionIds=new Set(require('./daily-regions.json').map(r=>r.id));
const REGION_TARGET=23,TITLE_THRESHOLDS=[0,1,3,6,10,15,21,28,36,45];
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const fail=()=>{throw Object.assign(Error('每日地区进度数据异常'),{dailyBusiness:true});};
const levelFor=wins=>TITLE_THRESHOLDS.reduce((level,n,i)=>wins>=n?i+1:level,1);
function rememberTitles(state,region,now){
 if(!region)return;
 for(let level=1;level<=state.titleLevel;level++)if(!state.earnedTitles.some(t=>t.region===region&&t.level===level))state.earnedTitles.push({region,level,unlockedAt:now});
}
function normalizeProgress(state){
 if(state.progressVersion===undefined){
  // 旧版不允许换区，历史成功次数只可能属于唯一当前地区；未知达成时间保留null。
  state.progressVersion=1;state.regionProgress=state.region?{[state.region]:{wins:state.wins,completedAt:null}}:{};
  state.completedRegions=state.region&&state.wins>=REGION_TARGET?[state.region]:[];state.earnedTitles=[];
  if(state.region){state.titleLevel=Math.max(state.titleLevel,levelFor(state.wins));rememberTitles(state,state.region,null);}
 }
 if(state.progressVersion!==1||!state.regionProgress||Array.isArray(state.regionProgress)||!Array.isArray(state.completedRegions)||!Array.isArray(state.earnedTitles))fail();
 let total=0;
 for(const [region,progress]of Object.entries(state.regionProgress)){
  if(!regionIds.has(region)||!progress||!natural(progress.wins)||progress.completedAt!==null&&!natural(progress.completedAt))fail();
  total+=progress.wins;
 }
 if(!natural(total)||total!==state.wins||state.region&&!state.regionProgress[state.region])fail();
 if(new Set(state.completedRegions).size!==state.completedRegions.length||state.completedRegions.some(r=>!regionIds.has(r)||!(state.regionProgress[r]?.wins>=REGION_TARGET)))fail();
 if(Object.entries(state.regionProgress).some(([r,p])=>p.wins>=REGION_TARGET&&!state.completedRegions.includes(r)))fail();
 const seen=new Set();
 for(const t of state.earnedTitles){
  if(!t||!regionIds.has(t.region)||!state.regionProgress[t.region]||!Number.isInteger(t.level)||t.level<1||t.level>10||t.level>state.titleLevel||t.unlockedAt!==null&&!natural(t.unlockedAt))fail();
  const key=t.region+':'+t.level;if(seen.has(key))fail();seen.add(key);
 }
 if(state.region&&state.titleLevel<levelFor(state.wins))fail();
}
function selectRegion(state,region,now){
 if(state.region&&state.region!==region){
  if(state.active)throw Object.assign(Error('请先结束当前牌局再切换地区'),{dailyBusiness:true});
  if(state.regionProgress[state.region].wins<REGION_TARGET)throw Object.assign(Error('当前地区成功通关23次后才能换区'),{dailyBusiness:true});
 }
 state.region=region;state.titleLevel??=levelFor(state.wins);state.regionProgress[region]??={wins:0,completedAt:null};rememberTitles(state,region,now);
}
function advanceProgress(state,now,points=1){
 if(!state.region||state.active?.region!==state.region)fail();
 if(!Number.isSafeInteger(points)||points<1||points>2)fail();
 if(!natural(state.wins+points)||!natural(state.regionProgress[state.region].wins+points))fail();
 state.wins+=points;const progress=state.regionProgress[state.region];progress.wins+=points;
 if(progress.wins>=REGION_TARGET&&!state.completedRegions.includes(state.region)){progress.completedAt=now;state.completedRegions.push(state.region);}
 state.titleLevel=Math.max(state.titleLevel,levelFor(state.wins));rememberTitles(state,state.region,now);
}
module.exports={REGION_TARGET,TITLE_THRESHOLDS,levelFor,normalizeProgress,selectRegion,advanceProgress};

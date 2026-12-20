/** 微信真实页面/Session，云操作用隔离纯业务夹具；不选玩家地区、不扣真实次数。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const out=path.resolve('temp/daily-play-20261212'),project=path.join(out,'wechat-project'),core=fs.readFileSync('cloudfunctions/worldLeaderboard/daily-core.js','utf8');
const runtime=async function(action,args){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),boot=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages);
 if(!boot?.functionalPages.home)return{ready:false};const fp=boot.functionalPages;
 if(action==='init'){
  if(g.__dailyFlow)throw Error('隔离测试已存在');fp.showHome();
  const {DailyChallengeService}=await mod('DailyChallengeService'),exports=__dailyCore();
  const memory=new Map(),row={normalCompleted:3},p=g.__dailyFlow={row,memory,original:fp.daily,hostStart:fp.host.startDaily,hostSnapshot:fp.host.snapshot,ad:fp.showRewardAd,normalLevel:boot.levelNumber,completed:fp.completed,stars:fp.account.balance.stars};
  const first=exports.runDaily({action:'daily-select',region:'sichuan'},row,Date.now(),123);row.daily=first.state;
  fp.daily=new DailyChallengeService({read:async k=>memory.get(k)??null,write:async(k,v)=>memory.set(k,v)},async data=>{try{const r=exports.runDaily(data,row,Date.now(),20261212);row.daily=r.state;return{ok:true,owner:'isolated-daily-ui',...r};}catch(e){return{ok:false,error:e.message};}});
  await fp.openDailyLobby();if(!fp.dailyLobby)throw Error('每日页面未打开');return{ready:true,stage:'daily-lobby'};
 }
 const p=g.__dailyFlow;if(!p)throw Error('无隔离测试');
 if(action==='point'){
  const node=fp.dailyLobby.design.getChildByName('ChallengeButton');let n=node,cam;while(n&&!cam){cam=n.getComponent(c.Canvas)?.cameraComponent;n=n.parent;}const q=cam.worldToScreen(node.worldPosition);return{x:q.x,y:g.canvas.height-q.y,w:g.canvas.width,h:g.canvas.height};
 }
 if(action==='entered'){
  const s=boot.session.getSnapshot();if(s.mode!=='daily'||s.audit.totalTileCount!==190||s.roundSeconds!==600||p.row.daily.used!==1||!fp.activeDaily)throw Error('每日未正确开局');
  if(boot.levelNumber!==p.normalLevel||fp.completed!==p.completed||fp.account.balance.stars!==p.stars)throw Error('串入普通进度或扣除星星');
  return{mode:s.mode,tiles:s.audit.totalTileCount,seconds:s.roundSeconds,used:p.row.daily.used,normalUnchanged:true,starsUnchanged:true};
 }
 if(action==='quit'){
  await fp.exitDaily();if(p.row.daily.used!==1||p.row.daily.active||!fp.dailyLobby)throw Error('退出计次或返回异常');return{quitChargedOnce:true};
 }
 if(action==='loadFailure'){
  fp.host.startDaily=async()=>{throw Error('injected load failure');};await fp.enterDaily();fp.host.startDaily=p.hostStart;
  if(p.row.daily.used!==1||p.row.daily.active)throw Error('加载失败扣次');return{loadingNoCharge:true};
 }
 if(action==='adCancel'){
  p.row.daily.used=3;fp.showRewardAd=async()=>({status:'canceled'});await fp.enterDaily();
  if(p.row.daily.active||p.row.daily.used!==3)throw Error('取消视频仍开局');return{adCanceledNoEntry:true};
 }
 if(action==='recoverEntered'){
  p.row.daily.used=2;await fp.daily.request({action:'daily-load'});const t=await fp.daily.prepare(false);await fp.daily.enter(t.id);
  let videos=0;fp.showRewardAd=async()=>{videos++;return{status:'completed'};};await fp.enterDaily();
  if(videos||p.row.daily.used!==3||fp.activeDaily?.id!==t.id)throw Error('同局回执恢复重复视频或扣次');await fp.exitDaily();return{lostResponseThirdEntryNoExtraAd:true};
 }
 if(action==='adComplete'){
  fp.showRewardAd=async()=>({status:'completed'});await fp.enterDaily();
  if(boot.session.getSnapshot().mode!=='daily'||p.row.daily.active?.payment!=='ad'||p.row.daily.used!==3)throw Error('视频入场异常');return{completedAdEntry:true,used:3};
 }
 if(action==='result'){
  const {generateDailyLevel}=await mod('DailyConfig'),{GameSession}=await mod('GameSession'),ticket=fp.activeDaily;
  const generated=generateDailyLevel(ticket.seed),s=p.isolated=new GameSession({level:generated.level,mode:'daily',roundId:ticket.id,nextSessionId:()=> 'daily-result-fixture'});
  for(const id of generated.route){if(s.getSnapshot().phase==='Won')break;const r=s.dispatch({kind:'select',sessionId:s.getSnapshot().sessionId,blockId:id});if(!r.accepted)throw Error('每日正式消除失败');}
  if(s.getSnapshot().phase!=='Won')throw Error('每日未清空');fp.host.snapshot=()=>s.getSnapshot();fp.recordDailyWin(s.getSnapshot());fp.showDailyVictory(s.getSnapshot());return{resultRequested:true};
 }
 if(action==='resultStatus'){
  const root=fp.dailyResult;if(!root||!p.row.daily.last)return{ready:false};
  const status=root.getChildByPath('Panel/Status').getComponent(c.Label).string;
  if(!status.includes('结果已保存'))return{ready:false,status};
  if(p.row.daily.wins!==1||p.row.daily.used!==3||p.row.daily.last.outcome!=='won')throw Error('结果记账错误');return{ready:true,resultPanel:true,wins:1,used:3};
 }
 if(action==='finish'){
  await fp.exitDaily();fp.host.snapshot=p.hostSnapshot;fp.host.startDaily=p.hostStart;fp.showRewardAd=p.ad;fp.showHome();fp.daily=p.original;
  await fp.host.start();fp.showHome();p.isolated.dispose();delete g.__dailyFlow;
  if(boot.session.getSnapshot().mode!=='normal'||boot.levelNumber!==p.normalLevel||fp.completed!==p.completed)throw Error('普通会话未恢复');
  return{restored:true,playerRegionAndQuotaUntouched:true,normalLevel:boot.levelNumber};
 }
};
let seq=0;const evidence={};
function cli(tool,args){const r=spawnSync('wechatide',['-c','Codex',tool,'--project',project,...args],{encoding:'utf8',timeout:50000});fs.writeFileSync(path.join(out,'flow-'+(++seq)+'.json'),r.stdout??'');if(r.status!==0)throw Error(r.stderr+r.stdout);const e=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!e.ok||!e.result?.success)throw Error(JSON.stringify(e));return e.result.result;}
const source=runtime.toString().replace('__dailyCore()','(function(){const exports={};'+core+';return exports;})()');
const run=(action,args={})=>{const r=cli('automation_evaluate',['--fn-source','async function(){try{return await ('+source+')('+JSON.stringify(action)+','+JSON.stringify(args)+');}catch(e){return {testError:e.message,stack:e.stack};}}']);if(r?.testError)throw Error(JSON.stringify(r));return r;};
let init;for(let i=0;i<10;i++){init=run('init');if(init.ready)break;}if(!init.ready)throw Error('Main未就绪');
const point=run('point');cli('automation_game_action',['--action','tap','--x',String(point.x),'--y',String(point.y),'--coordinate-space','image','--image-width',String(point.w),'--image-height',String(point.h)]);
let entered;for(let i=0;i<10;i++){try{entered=run('entered');break;}catch(e){if(i===9)throw e;}}
evidence.entered=entered;console.log('PASS 真实按钮开局 '+JSON.stringify(entered));
for(const action of['quit','loadFailure','recoverEntered','adCancel','adComplete','result']){evidence[action]=run(action);console.log('PASS '+action);}
let status;for(let i=0;i<10;i++){status=run('resultStatus');if(status.ready)break;}if(!status.ready)throw Error(JSON.stringify(status));evidence.result=status;evidence.finished=run('finish');
fs.writeFileSync(path.join(out,'flow-result.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));

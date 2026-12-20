/** 真实按钮/云榜单读取与只读权限；UI样例仅内存注入，结束恢复真实数据，不入场、不贡献假分。 */
import fs from'node:fs';import{spawnSync}from'node:child_process';
const base='temp/daily-ranking-20261213',out=process.argv[2]??base,project='/Users/liang/Projects/Majing/'+base+'/wechat-project';fs.mkdirSync(out,{recursive:true});let seq=0;
const runtime=async function(action){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),b=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages),fp=b?.functionalPages;if(!fp?.home)return{ready:false};
 const wx=g.wx??GameGlobal.wx,call=data=>new Promise((resolve,reject)=>wx.cloud.callFunction({name:'worldLeaderboard',data,success:r=>resolve(r.result),fail:reject}));
 const point=node=>{let n=node,cam;while(n&&!cam){cam=n.getComponent(c.Canvas)?.cameraComponent;n=n.parent;}const q=cam.worldToScreen(node.worldPosition);return{x:q.x,y:g.canvas.height-q.y,w:g.canvas.width,h:g.canvas.height};};
 if(action==='init'){
  const cloud=await call({action:'daily-load'});if(!cloud.ok)throw Error(cloud.error);
  g.__dailyBoardTest??={before:cloud.state,initialized:fp.daily.initialized,guard:!!cloud.state.active};if(cloud.state.active)fp.daily.initialized=true;
  if(!g.__dailyBoardTest.homeStarted){g.__dailyBoardTest.homeStarted=true;fp.showHome();await fp.refreshDailyTitle(true);}const text=fp.home.node.getChildByPath('Content/Btn_daily/Subtitle').getComponent(c.Label).string;
  if(text==='今日免费—/3')return{ready:false};if(text!=='今日免费'+(3-cloud.state.used)+'/3')throw Error('主页次数不一致 '+text);c.director.tick(1/60);if(typeof c.game.step==='function')c.game.step();return{ready:true,homeCaption:text,activeRoundGuarded:!!cloud.state.active};
 }
 const state=g.__dailyBoardTest;if(!state)throw Error('无验证上下文');
 if(action==='cloud'){
  const board=await fp.daily.leaderboard();if(board.entries.length!==34||!board.mine||board.mine.region!==state.before.region)throw Error('真实周榜地区错误');
  const denied=await Promise.all(['daily_region_weeks','daily_player_weeks','daily_win_receipts'].map(async name=>{let read=false,write=false;try{await wx.cloud.database().collection(name).limit(1).get();}catch(e){read=e.errCode===-502003||/permission|auth|权限/i.test(e.errMsg??e.message??'');}try{await wx.cloud.database().collection(name).doc('permission-probe-never-created').update({data:{points:999999}});}catch(e){write=e.errCode===-502003||/permission|auth|权限/i.test(e.errMsg??e.message??'');}if(!read||!write)throw Error('客户端集合权限不封闭 '+name+' read='+read+' write='+write);return{name,readDenied:read,writeDenied:write};}));
  return{regions:34,week:board.week,mine:board.mine.name,contribution:board.mine.contribution,permissions:denied};
 }
 if(action==='open'){
  state.stage='loading';void fp.openDailyLobby().then(()=>{state.stage=fp.dailyLobby?'loaded':'missing';},e=>{state.stage='error';state.error=e.message;});return{started:true};
 }
 if(action==='map'){
  if(state.stage==='error'||state.stage==='missing')throw Error(state.error??state.stage);if(state.stage!=='loaded')return{ready:false};const lobby=fp.dailyLobby;
  if(lobby.entryStatus?.node.active)throw Error('每日次数旧长提示仍显示');c.director.tick(1/60);if(typeof c.game.step==='function')c.game.step();return{ready:true,...point(lobby.design.getChildByName('NationalRankingButton'))};
 }
 if(action==='board'){
  const page=fp.dailyRanking;if(!page?.board)return{ready:false};if(page.content.getChildByName('title').active)throw Error('擂台旧标题没有隐藏');
  if(page.pager.string!=='1 / 7'||page.rows.children.length!==1||page.rows.children[0].children.length!==5)throw Error('分页行数错误');
  const mine=page.board.mine;c.director.tick(1/60);if(typeof c.game.step==='function')c.game.step();return{ready:true,title:page.content.getChildByName('DailyBoardTitle').getComponent(c.Label).string,pager:page.pager.string,myRegion:mine?.name,myContribution:mine?.contribution,regionTotalsFromCloud:true,countdown:page.countdown.string};
 }
 if(action==='fixture'){
  const page=fp.dailyRanking;state.original=page.loadBoard;const real=page.board;
  page.loadBoard=async()=>({...real,serverNow:Date.now(),weekEnd:Date.now()+3*86400000,entries:real.entries.map((r,i)=>({...r,rank:i<7?i+1:null,points:i<7?100-i*9:0,leader:i<7?{name:['云端小雀手','麻将快乐每一天很长的昵称测试','踏云玩家'][i%3],avatarUrl:'',points:20-i,tied:i===1}:null})),mine:{...real.mine,rank:real.entries.findIndex(r=>r.region===real.mine.region)+1,points:100-real.entries.findIndex(r=>r.region===real.mine.region)*9,contribution:9}});
  await page.refresh();if(page.board.entries[0].points!==100)throw Error('排版夹具未生效');c.director.tick(1/60);if(typeof c.game.step==='function')c.game.step();return{fixtureOnly:true,rows:page.rows.children[0].children.length,...point(page.content.getChildByName('NextPage'))};
 }
 if(action==='page2'){const page=fp.dailyRanking;if(page.pager.string!=='2 / 7')throw Error('翻页触摸无效');return{pager:page.pager.string,...point(page.rows.children[0].children[0].getChildByName('RegionDetails'))};}
 if(action==='details'){const page=fp.dailyRanking;if(!page.detail)throw Error('地区详情没弹出');return{details:true,...point(page.detail.getChildByPath('DetailsPanel/CloseDetails'))};}
 if(action==='restore'){
  const page=fp.dailyRanking;if(page.detail)throw Error('详情关闭失败');page.loadBoard=state.original;page.page=0;await page.refresh();c.director.tick(0);return{restoredRealBoard:true,...point(page.content.getChildByName('CloseRanking'))};
 }
 if(action==='closed'){
  if(fp.dailyRanking)throw Error('排行榜关闭失败');if(!fp.dailyLobby)throw Error('关闭榜单没有回地图');return{rankingClosed:true,mapPreserved:true};
 }
 if(action==='finish'){
  fp.showHome();fp.daily.initialized=state.initialized;await fp.refreshDailyTitle(true);const after=await call({action:'daily-load'});
  for(const key of['region','titleLevel','wins','active','last'])if(JSON.stringify(after.state[key])!==JSON.stringify(state.before[key]))throw Error('测试改变了玩家数据 '+key);
  if(after.state.used!==(after.state.day===state.before.day?state.before.used:0))throw Error('次数既非保持也非服务端跨日重置');
  delete g.__dailyBoardTest;c.director.tick(0);return{restoredHome:fp.home.node.active,noRealEntry:true,noFakeContribution:true,countsUnchangedOrServerMidnightReset:true,activeUnchanged:true,midnightResetObserved:after.state.day!==state.before.day};
 }
};
function cli(tool,args){const p=spawnSync('wechatide',['-c','Codex',tool,'--project',project,...args],{encoding:'utf8',timeout:50000});fs.writeFileSync(out+'/native-'+(++seq)+'.json',p.stdout??'');if(p.status!==0)throw Error(p.stderr+p.stdout);const j=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));return j.result.result;}
const run=action=>cli('automation_evaluate',['--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(action)+');}']);
const tap=p=>cli('automation_game_action',['--action','tap','--x',String(p.x),'--y',String(p.y),'--coordinate-space','image','--image-width',String(p.w),'--image-height',String(p.h)]);
const shot=name=>cli('simulator_screenshot',['--path','/Users/liang/Projects/Majing/'+out+'/'+name+'.jpg','--wait','1']);
const evidence={};let r;for(let i=0;i<10;i++){r=run('init');if(r.ready)break;}if(!r.ready)throw Error('Main未就绪');evidence.home=r;shot('home');evidence.cloud=run('cloud');run('open');
for(let i=0;i<18;i++){r=run('map');if(r.ready)break;}if(!r.ready)throw Error('地图未加载');shot('map');tap(r);
for(let i=0;i<10;i++){r=run('board');if(r.ready)break;}if(!r.ready)throw Error('按钮未打开周榜');evidence.board=r;shot('board-real');
const next=run('fixture');shot('board-style-fixture');tap(next);const row=run('page2');evidence.pagination={pager:row.pager};tap(row);const close=run('details');evidence.details=true;tap(close);tap(run('restore'));evidence.close=run('closed');evidence.finished=run('finish');
fs.writeFileSync(out+'/native-result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));

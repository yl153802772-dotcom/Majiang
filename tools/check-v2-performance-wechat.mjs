/** 仅开发者工具内注入采样；隔离会话，不扣次数/钱包、不写成绩，不进入生产包。 */
import fs from'node:fs';import{spawnSync}from'node:child_process';
const density=process.argv.includes('--density'),layout=process.argv.includes('--layout');
const out=density?'temp/v2-normal190-20261214':'temp/v2-device-candidate-20261213',project=process.cwd()+'/'+(density?out+(layout?'/layout-preview':'/final-preview'):'temp/scatter-review-20261213/wechat-project');
const runtime=async function(action,density){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),scene=c.director.getScene(),boot=scene?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages),p=boot?.functionalPages;
 if(!p?.home)return{ready:false,boot:g.__v2BootProbe};
 if(action==='exposure'){
  const {bodyPolygons,frontCos,pileFaces,visibleArea}=await g.System.import('chunks:///_virtual/MahjongGeometry.ts'),p=g.__v2Perf;
  const report=[];
  for(const row of p.entries.filter(e=>e.blocks)){
   const covered=[];let faces=0,whole=0;
   for(const {count,pose,hidden} of row.blocks.slice().sort((a,b)=>b.pose.depth-a.pose.depth)){
    if(!hidden&&frontCos(pose)>.35){
     let all=true;for(const f of pileFaces({...pose,joined:false},count)){
      if(visibleArea([f.points],covered.filter(o=>Math.abs(o.x-pose.x)<255&&Math.abs(o.y-pose.y)<255).flatMap(o=>o.polys))>=.7*visibleArea([f.points],[]))faces++;else all=false;
     }if(all)whole++;
    }
    covered.push({x:pose.x,y:pose.y,polys:bodyPolygons(pose,count)});
   }
   report.push({name:row.name,blocks:row.blocks.length,faces,whole});
  }
  return{report,done:p.stage==='done',errors:p.errors,physics:p.physicsAfter,account:p.accountUnchanged};
 }
 if(action==='status')return g.__v2Perf??{notStarted:true,boot:g.__v2BootProbe};
 if(action==='start'||action==='visual'){
  if(g.__v2Perf&&!g.__v2Perf.finished)return{stage:g.__v2Perf.stage};
  if(boot.gameRoot||!p.home.node.active)throw Error('已有游戏会话或不在主页，保留当前现场');
  const mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),now=()=>g.performance.now();
  const savedCamera={position:boot.sceneBoardCamera.node.position.clone(),ortho:boot.sceneBoardCamera.orthoHeight};
  const state=g.__v2Perf={stage:'home',started:Date.now(),boot:g.__v2BootProbe??null,environment:'WeChat DevTools; local HTTP; caches not cleared; production shared viewport/camera; isolated GameRoot with default HUD',samples:[],entries:[],errors:[],accountBefore:JSON.stringify(p.account.snapshot)};
  let root,session,owner,container,assets,tick;const listeners=new Set();
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const until=async(fn,ms)=>{const began=now();while(!fn()){if(now()-began>ms)throw Error('等待超时 '+state.stage);await wait(40);}};
  const cleanup=()=>{if(tick)c.director.off(c.Director.EVENT_BEFORE_UPDATE,tick);tick=null;root?.unmount();session?.dispose();owner?.dispose();container?.destroy();root=session=owner=container=null;};
  const sample=(name,ms)=>new Promise(resolve=>{
   const started=now(),gaps=[],openingGaps=[];let last=null,background=0;
   const frame=()=>{const t=now();if(last!==null){gaps.push(t-last);if(root?.boardView.isOpening)openingGaps.push(t-last);}last=t;if(p.host.pauses.snapshot.reasons.includes('background'))background++;};
   c.director.on(c.Director.EVENT_AFTER_DRAW,frame);listeners.add(frame);
   setTimeout(()=>{c.director.off(c.Director.EVENT_AFTER_DRAW,frame);listeners.delete(frame);const sorted=gaps.slice().sort((a,b)=>a-b),q=n=>sorted.length?sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*n))]:null;
    const r={name,ms:now()-started,frames:gaps.length,averageFps:gaps.length?1000/(gaps.reduce((a,b)=>a+b,0)/gaps.length):0,p50ms:q(.5),p95ms:q(.95),p99ms:q(.99),maxMs:sorted.at(-1)??null,over50ms:gaps.filter(x=>x>50).length,backgroundFrames:background,sufficientFrames:gaps.length>=30,configuredFps:c.game.frameRate,openingFrames:openingGaps.length,openingFps:openingGaps.length?1000*openingGaps.length/openingGaps.reduce((a,b)=>a+b,0):null,openingMaxMs:openingGaps.length?Math.max(...openingGaps):null,drawCalls:c.director.root.device.numDrawCalls,triangles:c.director.root.device.numTris};state.samples.push(r);resolve(r);},ms);
  });
  void(async()=>{try{
   const {ResManager}=await mod('ResManager'),{EngineMahjongTable}=await mod('EngineMahjongTable'),{MahjongModels,loadMahjongArt}=await mod('MahjongModels');
   state.resourceBefore=ResManager.Instance.getDebugInfo();if(!density){await sample('home-idle',8000);
   state.stage='map-cold';const initial=await p.daily.request({action:'daily-load'});if(initial.active)throw Error('保留真实活动局，不能执行每日大厅init');state.dailyBefore=JSON.stringify(initial);
   for(const pass of['first-open','reopen']){p.showHome();const began=now();await p.openDailyLobby();if(!p.dailyLobby)throw Error('每日大厅未打开');state.entries.push({name:'daily-map-'+pass,ms:now()-began});await sample('daily-map-'+pass,4000);}
   p.showHome();state.stage='arena-lobby';let began=now();p.openArena();await until(()=>!!p.arena?.view,30000);state.entries.push({name:'arena-lobby-first-open',ms:now()-began});await sample('arena-lobby',4000);p.showHome();}
   if(EngineMahjongTable.counts().tables)throw Error('已有玩家物理桌，保留而停止隔离牌堆测试');
   const {LifecycleScope}=await mod('LifecycleScope'),{GameSession}=await mod('GameSession'),{GameRoot}=await mod('GameRoot'),{TableProjector}=await mod('TableProjector'),{generateLevel}=await mod('GeneratedLevel'),{DIFFICULTY_PROFILES}=await mod('DifficultyProfiles');
   assets=new LifecycleScope();began=now();const art=await loadMahjongArt(assets);state.entries.push({name:'3d-art-acquire',ms:now()-began});
   for(const seed of (action==='visual'?[7,19,31,97]:[7]))for(const tiles of (density?[132,190]:[180,190,324])){
    state.stage='board-'+tiles;owner=new LifecycleScope();container=new c.Node('V2PerformanceIsolation');scene.addChild(container);const ui=new c.Node('PerfUI'),table=new c.Node('PerfTable');boot.contentRoot.parent.addChild(ui);container.addChild(table);owner.add(()=>{ui.removeFromParent();ui.destroy();});ui.layer=c.Layers.Enum.UI_2D;ui.addComponent(c.UITransform).setContentSize(720,1280);
    const projector=new TableProjector();projector.setCamera(boot.sceneBoardCamera);projector.setArtBoard(boot.projector.artBoard);began=now();const generated=density?generateLevel(tiles===132?82:83,seed):generateLevel(2,7,{...DIFFICULTY_PROFILES[2],tiles},tiles===190?'daily':undefined);if(generated.level.generation.tileCount!==tiles)throw Error('发牌数量不符');state.entries.push({name:'generate-'+tiles,ms:now()-began});
    session=new GameSession({level:generated.level,mode:density?'normal':tiles===180?'arena':tiles===190?'daily':'normal',roundId:'perf-isolated-'+tiles,nextSessionId:()=> 'perf-isolated-'+tiles,nowMs:()=>Date.now()});
    let proof=null;owner.add(session.subscribe(result=>{const event=result.events.find(e=>e.kind==='tool-used'&&e.payload.tool==='shuffle');if(event)proof=event.payload.clearingRoute;}));
    root=new GameRoot({boardArt:art,contentRoot:ui,tableRoot:table,projector,viewport:boot.viewport,cameras:[boot.sceneBoardCamera],inputRect:{x:0,y:112,width:720,height:892},onVictory:()=>true,onFailure:()=>true});root.mount(session,owner);p.home.node.active=p.backdrop.active=p.layer.active=false;
    const entered=now();tick=()=>root?.update(c.game.deltaTime);c.director.on(c.Director.EVENT_BEFORE_UPDATE,tick);const opening=action==='visual'?Promise.resolve():sample('deal-'+tiles,8000);const loadFx=root.loadComboFx(art).then(()=>state.entries.push({name:'fx-ready-'+tiles,ms:now()-entered,mounted:!!root.comboFx}));
    await until(()=>!root.boardView.isOpening,45000);
    state.entries.push({name:'deal-ready-'+tiles,ms:now()-entered,physics:root.boardView.rigid.stats,inputEnabled:root.input.enabled});
    if(action==='visual'){
     const snap=session.getSnapshot(),poses=new Map(root.boardView.rigid.poses().map(t=>[t.id,t.pose]));
     state.entries.push({name:'layout-'+tiles+'-'+seed,blocks:snap.board.map(b=>({count:b.definition.cards.length,pose:poses.get(b.definition.id),hidden:!!b.concealed}))});
     await Promise.all([opening,loadFx]);cleanup();continue;
    }
    await Promise.all([opening,loadFx]);
    await sample('settled-'+tiles,5000);
    if(!root.input.enabled)throw Error('落稳后输入未恢复 '+tiles);
    if(density){const snap=session.getSnapshot();state.entries.push({name:'normal-'+tiles,level:snap.levelNumber,seconds:snap.roundSeconds,selectable:snap.board.filter(b=>b.selectable&&!b.concealed).length});if(snap.mode!=='normal'||snap.generation.challenge||snap.roundSeconds!==(tiles===132?420:600))throw Error('普通关时间错误');}
    state.stage='shuffle-'+tiles;const shuffleStart=now(),beforeCount=session.getSnapshot().board.length,accepted=root.applyRewardedTool('shuffle'),computeMs=now()-shuffleStart;
    if(accepted){await until(()=>!root.boardView.isOpening,10000);const totalMs=now()-shuffleStart;state.entries.push({name:'shuffle-'+tiles,accepted,computeMs,totalMs,inputEnabled:root.input.enabled,proofSteps:proof?.length});if(totalMs>=3000||!root.input.enabled||!proof?.length||session.getSnapshot().board.length!==beforeCount)throw Error('洗牌耗时/输入/库存/证书未通过 '+tiles);}else state.entries.push({name:'shuffle-'+tiles,accepted:false,computeMs,safeDecline:true});
    const {canVirtualInsert}=await mod('TerminalRules');let hit=null;for(const block of session.getSnapshot().board){const pose=block.placement.pile;for(const dx of[0,-.2,.2])for(const dy of[0,-.2,.2]){const id=root.boardView.hitTest(pose.x+dx*pose.width,pose.y+dy*pose.width);if(id&&canVirtualInsert(session.position,id).legal){hit=id;break;}}if(hit)break;}if(!hit)throw Error('无可点击牌 '+tiles);const touchStart=now(),picked=root.selectBlock(hit);if(!picked.accepted)throw Error('正式选牌拒绝 '+picked.reason);state.entries.push({name:'touch-'+tiles,ms:now()-touchStart,accepted:true});
    const fx=root.comboFx?.fx;if(fx){state.stage='fx-'+tiles;fx.play({id:'perf-fx-'+tiles,kind:'kong',cards:Array.from({length:4},()=>({suit:'tong',rank:9})),origin:{x:360,y:640}});await sample('fx-'+tiles,1800);}
    cleanup();p.showHome();await wait(100);state.entries.push({name:'cleanup-'+tiles,physics:EngineMahjongTable.counts(),models:MahjongModels.counts()});
   }
   state.resourceAfter=ResManager.Instance.getDebugInfo();state.accountUnchanged=JSON.stringify(p.account.snapshot)===state.accountBefore;state.physicsAfter=EngineMahjongTable.counts();state.stage='done';state.passed=state.accountUnchanged&&state.physicsAfter.tables===0&&state.errors.length===0&&state.samples.every(x=>x.sufficientFrames);
  }catch(e){state.stage='failed';state.errors.push(e.stack??String(e));}finally{try{cleanup();assets?.dispose();boot.sceneBoardCamera.orthoHeight=savedCamera.ortho;boot.sceneBoardCamera.node.setPosition(savedCamera.position);for(const fn of listeners)c.director.off(c.Director.EVENT_AFTER_DRAW,fn);if(!boot.gameRoot)p.showHome();}catch(e){state.errors.push('cleanup '+e.message);}state.finished=Date.now();}})();
  return{started:true,noRealEntry:true,noCloudScores:true};
 }
 if(action==='caption'){
  const day=Math.floor((Date.now()+8*3600000)/86400000),saved={state:p.daily.state,day:p.dailyHomeDay,remaining:p.dailyHomeRemaining};
  try{const outputs=[];p.daily.state=undefined;p.dailyHomeDay=day;for(const n of[3,2,1,0]){p.dailyHomeRemaining=n;outputs.push(p.dailyFreeCaption());if(outputs.at(-1)!=='今日免费 '+n+'/3')throw Error('次数格式错误');}p.dailyHomeRemaining=3;p.daily.state={day,used:3};if(p.dailyFreeCaption()!=='今日免费 0/3')throw Error('旧缓存覆盖已消费次数');p.daily.state=undefined;p.dailyHomeDay=null;p.dailyHomeRemaining=null;if(p.dailyFreeCaption(true)!=='次数读取失败')throw Error('失败未提示');return{outputs,noOldPlaceholder:true,staleCacheCannotRefund:true,failureHonest:true};}finally{p.daily.state=saved.state;p.dailyHomeDay=saved.day;p.dailyHomeRemaining=saved.remaining;p.showHome();}
 }
};
const action=process.argv[2]??'status';const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(action)+','+density+');}'],{encoding:'utf8',timeout:45000});fs.mkdirSync(out,{recursive:true});fs.writeFileSync(out+'/perf-'+action+'-raw.json',r.stdout??'');if(r.status!==0)throw Error(r.stderr+r.stdout);const j=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));fs.writeFileSync(out+'/perf-'+(layout?'layout-'+action:action)+'.json',JSON.stringify(j.result.result,null,2));const summary=j.result.result;console.log(JSON.stringify(summary?.stage?{stage:summary.stage,errors:summary.errors,passed:summary.passed}:summary));

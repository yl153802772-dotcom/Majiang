/** RC4真实编译模块集成验收：真实GameRoot/BoardView/模型/引擎，隔离会话，不写玩家钱包或榜单。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const root=path.resolve(import.meta.dirname,'..'),project=path.join(root,'temp/mvp-release-polish-20261210/wechat-project-rc4'),out=path.join(root,'temp/mvp-final-acceptance-20261210');
fs.mkdirSync(out,{recursive:true});
function evaluate(fn){const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',fn.toString()],{encoding:'utf8',timeout:45000});if(r.status!==0)throw Error(r.stderr+r.stdout);const x=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!x.ok||!x.result?.success)throw Error(JSON.stringify(x));return x.result.result;}
const started=process.argv.includes('--resume')?{resumed:true}:evaluate(function(){
 const g=GameGlobal.__gameContextWindow;let c=g.cc;const scene=c?.director.getScene();if(!scene)throw Error('Main未就绪');
 const mod=n=>{const x=g.System.get('chunks:///_virtual/'+n+'.ts');if(!x)throw Error('缺少模块 '+n);return x;};
 const {GameSession}=mod('GameSession'),{GameRoot}=mod('GameRoot'),{TableProjector}=mod('TableProjector'),{LifecycleScope}=mod('LifecycleScope'),{loadMahjongArt}=mod('MahjongModels'),{EngineMahjongTable}=mod('EngineMahjongTable'),{generateLevel}=mod('GeneratedLevel'),{DIFFICULTY_PROFILES}=mod('DifficultyProfiles'),{canVirtualInsert}=mod('TerminalRules');
 if(EngineMahjongTable.counts().tables)throw Error('已有玩家牌桌，保持首页后再验收');
 if(g.__releaseShuffle?.status==='running')throw Error('同一轮正在运行，使用--resume');
 const state=g.__releaseShuffle={id:'release-'+Date.now(),status:'running',cases:[],exits:[],declines:[],stage:'assets',started:Date.now(),platform:'WeChat DevTools '+wx.getSystemInfoSync().SDKVersion};
 const assert=(ok,message)=>{if(!ok)throw Error(message);};let serial=0,owner,rootView,session,container,lastProof;
 const scope=new LifecycleScope();
 const frame=()=>new Promise((resolve,reject)=>{let finished=false;const timer=g.setTimeout(()=>{if(!finished){finished=true;reject(Error('前台帧回调超过10秒未返回'));}},10000);g.requestAnimationFrame(()=>{if(finished)return;finished=true;g.clearTimeout(timer);resolve();});});
 const stepUntilReady=async(began,measure)=>{let last=Date.now(),frames=0,maxGap=0;while(rootView.boardView.isOpening){await frame();const now=Date.now(),dt=(now-last)/1000;last=now;maxGap=Math.max(maxGap,dt*1000);rootView.update(dt);frames++;if(measure)assert(Date.now()-began<3000,'洗牌到输入恢复超过3秒：'+(Date.now()-began));else assert(Date.now()-began<15000,'初始夹具铺桌未完成');}if(!rootView.input.enabled)state.readyDebug={paused:rootView.paused,ready:rootView.readyForInput,opened:rootView.boardView.opened,phase:session.getSnapshot().phase,rejected:state.lastRejected};assert(rootView.input.enabled,'落稳后输入未恢复');assert(rootView.readyForInput,'牌桌仍不可选');return{frames,maxGapMs:maxGap};};
 const cleanup=()=>{rootView?.unmount();rootView?.unmount();session?.dispose();owner?.dispose();container?.destroy();rootView=session=owner=container=undefined;assert(EngineMahjongTable.counts().tables===0&&EngineMahjongTable.counts().bodies===0,'原生代理未释放');};
 g.setTimeout(async()=>{try{
  c=await g.System.import('cc');
  const art=await loadMahjongArt(scope);const boot=scene.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);
  for(const [tiles,seed,exitDuring]of [[180,97,false],[324,97,false],[324,7,false],[180,7,false],[180,97,true],[324,7,true]]){
   state.stage='prepare-'+tiles+'-'+seed;owner=new LifecycleScope();container=new c.Node('ReleaseShuffleIsolation');scene.addChild(container);
   const ui=new c.Node('TestUi'),table=new c.Node('TestTable');container.addChild(ui);container.addChild(table);ui.layer=c.Layers.Enum.UI_2D;ui.addComponent(c.UITransform).setContentSize(720,1280);
   const projector=new TableProjector();if(boot?.sceneBoardCamera)projector.setCamera(boot.sceneBoardCamera);
   const generated=generateLevel(2,seed,{...DIFFICULTY_PROFILES[2],tiles});
   session=new GameSession({level:generated.level,mode:tiles===180?'arena':'normal',roundId:state.id,nextSessionId:()=>state.id+'-'+(++serial),nowMs:()=>Date.now()});
   const dispatch=session.dispatch.bind(session);session.dispatch=command=>{const r=dispatch(command);if(!r.accepted)state.lastRejected={kind:command.kind,reason:r.reason};return r;};
   owner.add(session.subscribe(r=>{const e=r.events.find(e=>e.kind==='tool-used'&&e.payload.tool==='shuffle');if(e)lastProof=e.payload.clearingRoute;}));
   rootView=new GameRoot({boardArt:art,contentRoot:ui,tableRoot:table,projector,onFailure:()=>true,onVictory:()=>true});rootView.mount(session,owner);
   // 初始逻辑坐标尚未经历物理落稳；以已验证的完整洗牌布局建立基线，
   // 不将原始交叠坐标冒充已落稳桌面，也不放宽正式settle-layout校验。
   const board=rootView.boardView;
   const prepared=session.dispatch({kind:'use-tool',sessionId:session.getSnapshot().sessionId,tool:'shuffle'});
   if(!prepared.accepted){state.declines.push({tiles,seed,stage:'fixture',reason:prepared.reason});cleanup();continue;}
   await stepUntilReady(Date.now(),false);
   let successful=0,proof;
   for(let turn=0;turn<3;turn++){
    state.stage='shuffle-'+tiles+'-'+seed+'-'+turn;rootView.flushClock();const before=JSON.stringify(session.position),baseline=session.getSnapshot(),native=board.rigid.root;
    const start=Date.now(),accepted=rootView.applyRewardedTool('shuffle'),computeMs=Date.now()-start;
    if(!accepted){assert(JSON.stringify(session.position)===before,'拒绝后改变牌局');assert(rootView.input.enabled,'拒绝后输入未恢复');state.declines.push({tiles,seed,turn,computeMs});continue;}
    assert(board.rigid.root===native,'未复用现有原生代理');
    if(exitDuring){
     assert(board.isOpening,'洗牌动画未开始');rootView.update(.05);assert(board.isOpening,'未在动画中段退出');
     const input=rootView.input;cleanup();await frame();await frame();assert(!input.node,'退出后输入监听未解除');
     state.exits.push({tiles,seed,turn,computeMs,duringAnimation:true,disposed:true,inputDetached:true});successful++;break;
    }
    const timing=await stepUntilReady(start,true),totalMs=Date.now()-start;
    assert(rootView.canUseTool('shuffle'),'洗牌结束后道具权限未恢复');
    assert(session.getSnapshot().board.length===baseline.board.length,'洗牌丢牌');
    // 同一次正式工具事件携带证书，不自行算胜负或删牌。
    proof=lastProof;assert(Array.isArray(proof)&&proof.length,'无证书');
    const copy=new GameSession({level:generated.level,nextSessionId:()=>state.id+'-proof-'+(++serial)});
    copy.position=JSON.parse(JSON.stringify(session.position));copy.snapshot=copy.buildSnapshot(copy.position,copy.getSnapshot().sessionId,0);
    for(const id of proof){if(copy.getSnapshot().phase==='Won')break;const r=copy.dispatch({kind:'select',sessionId:copy.getSnapshot().sessionId,blockId:id});assert(r.accepted,'证书正式取牌失败 '+id);}
    assert(copy.getSnapshot().phase==='Won','洗牌证明未正式清桌');copy.dispose();
    state.cases.push({tiles,seed,turn,computeMs,totalMs,...timing,inputEnabled:rootView.input.enabled,proofWon:true});successful++;
   }
   assert(successful>0,'本样本洗牌全部拒绝 '+tiles+'/'+seed);if(exitDuring)continue;
   // 真正的牌桌几何命中与正式选择接口：洗牌后至少一张牌可选且会话接受。
   let hit=null;for(const b of session.getSnapshot().board){const p=b.placement.pile;for(const dx of [0,-.22,.22])for(const dy of [0,-.2,.2]){const id=board.hitTest(p.x+dx*p.width,p.y+dy*p.width);if(id&&canVirtualInsert(session.position,id).legal){hit=id;break;}}if(hit)break;}
   assert(hit,'洗牌后几何输入无可命中牌');assert(rootView.selectBlock(hit).accepted,'恢复输入后正式选择失败');
   // 收拢本次选牌飞行再使用工具；直接清理不等待异步落牌，检查中途退出的幂等回收。
   state.stage='exit-'+tiles;cleanup();await frame();await frame();
  }
  assert(state.cases.some(x=>x.tiles===180)&&state.cases.some(x=>x.tiles===324),'两档成功样本不完整');assert(state.exits.some(x=>x.tiles===180)&&state.exits.some(x=>x.tiles===324),'两档洗牌中退出不完整');
  state.status='passed';state.stage='done';state.maxMs=Math.max(...state.cases.map(x=>x.totalMs));
 }catch(e){state.status='failed';state.error=String(e.stack??e);try{cleanup();}catch(cause){state.cleanupError=String(cause);}}
 finally{scope.dispose();state.finished=Date.now();}
 },0);
 return{id:state.id,started:true};
});
console.log(JSON.stringify(started));
for(let i=0;i<45;i++){
 const s=evaluate(function(){return GameGlobal.__gameContextWindow.__releaseShuffle;});if(!s)throw Error('同一测试上下文丢失');fs.writeFileSync(path.join(out,'wechat-root-shuffle.json'),JSON.stringify(s,null,2));
 if(s.status!=='running'){console.log(JSON.stringify(s));if(s.status!=='passed')process.exitCode=1;break;}if(i===44)throw Error('测试未结束，状态已保存');await new Promise(r=>setTimeout(r,400));
}

/** 官方微信开发者工具中的隔离集成测试。新建测试会话和无渲染模型的实际引擎牌桌，
 * 不触摸大厅按钮、不读写玩家钱包/云数据；不替代真机及手动视觉验收。 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..'),project=path.join(root,'build/majing-wechat-subpackages');
const output=path.join(root,'temp/mvp-playable-v1-20261210/wechat-shuffle-rc3.json');
function evaluate(fn,args=[]){
 const source=args.length?`function(){return (${fn.toString()}).apply(null,${JSON.stringify(args)});}`:fn.toString();
 const p=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source],{encoding:'utf8',timeout:45000});
 if(p.status!==0)throw Error(p.stderr+'\n'+p.stdout);
 const data=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));
 if(!data.ok||!data.result?.success)throw Error(JSON.stringify(data));
 return data.result.result;
}
let ready=false;
for(let i=0;i<12;i++){
 ready=evaluate(function(){const g=GameGlobal.__gameContextWindow;return !!(g?.cc?.director?.getScene()&&g.System?.get('chunks:///_virtual/GameSession.ts'));});
 if(ready)break;
 await new Promise(r=>setTimeout(r,500));
}
if(!ready)throw Error('最新小游戏尚未完成编译/启动，未开始运行时测试');
const started=process.argv.includes('--resume')?{resumed:true}:evaluate(function(testCases){
 const g=GameGlobal.__gameContextWindow,c=g.cc,scene=c.director.getScene();
 const get=name=>{const m=g.System.get('chunks:///_virtual/'+name+'.ts');if(!m)throw Error('未加载测试模块: '+name);return m;};
 const {GameSession,SHUFFLE_PLANNING_BUDGET_MS}=get('GameSession'),{generateLevel}=get('GeneratedLevel'),{DIFFICULTY_PROFILES}=get('DifficultyProfiles'),{EngineMahjongTable}=get('EngineMahjongTable');
 const {SHUFFLE_PRESENTATION}=get('PresentationConfig');
 if(SHUFFLE_PLANNING_BUDGET_MS!==2100||SHUFFLE_PRESENTATION.maxSeconds!==.4)throw Error('模拟器尚未加载最终洗牌时序版本');
 if(EngineMahjongTable.counts().tables!==0)throw Error('请保持大厅空闲，测试不替换当前玩家牌桌');
 const state=g.__shuffleMvpTest={status:'running',platform:'WeChat DevTools',SDKVersion:wx.getSystemInfoSync().SDKVersion,planningBudgetMs:SHUFFLE_PLANNING_BUDGET_MS,animationSeconds:SHUFFLE_PRESENTATION.maxSeconds,cases:[],startedAt:Date.now()};
 const check=(ok,message)=>{if(!ok)throw Error(message);};
 const projector={designToWorldScale:v=>v/100,designToWorld:(x,y,z=0)=>({x:x/100,y:y/100,z}),worldToDesign:({x,y})=>({x:x*100,y:y*100})};
 let serial=0;
 g.setTimeout(async function(){
  try{
   for(const [tiles,seed]of testCases){
    const generated=generateLevel(tiles===14?1:2,seed,{...DIFFICULTY_PROFILES[2],tiles});
    const session=new GameSession({level:generated.level,mode:tiles===180?'arena':'normal',roundId:'isolated-test',nextSessionId:()=>`wechat-shuffle-${++serial}`,nowMs:()=>Date.now()});
    const dispatch=(kind,extra={})=>session.dispatch({kind,sessionId:session.getSnapshot().sessionId,...extra});
    const parent=new c.Node('IsolatedShuffleTest');scene.addChild(parent);
    let table;
    try{
     table=new EngineMahjongTable(parent,projector);
     table.start([],false);
     // 正式洗牌从已有牌桌开始。用实际引擎构造与开局落稳后相同的原生代理基线，
     // 初始建桌耗时单独记录，不把建桌移到洗牌计时之外后声称是冷启动性能。
     const setupAt=Date.now(),initial=session.getSnapshot().board;
     table.applyToolLayout(initial.map(b=>({id:b.definition.id,count:b.definition.cards.length,pose:b.placement.pile,apply(){}})));
     // 让真实Cocos完成组件启用/静态体登记后才成为“已落稳牌桌”，匹配正式洗牌前提。
     await new Promise(resolve=>g.requestAnimationFrame(()=>g.requestAnimationFrame(resolve)));
     const setupMs=Date.now()-setupAt,originalRoot=table.root;
     const began=Date.now(),result=dispatch('use-tool',{tool:'shuffle'}),computed=Date.now()-began;
     check(computed<2250,'计算时间超预算: '+computed);
     if(!result.accepted){state.cases.push({tiles,seed,declined:true,reason:result.reason,computeMs:computed,initialTableSetupMs:setupMs});continue;}
     const proof=result.events.find(e=>e.kind==='tool-used').payload.clearingRoute;
     const drawn=new Map(),snapshot=session.getSnapshot(),goals=new Map(snapshot.board.map(b=>[b.definition.id,b.placement.pile]));
     const renderTiles=snapshot.board.map(b=>({id:b.definition.id,count:b.definition.cards.length,pose:b.placement.pile,apply:(pose,visible)=>drawn.set(b.definition.id,{pose,visible})}));
     const animationAt=Date.now();table.start(renderTiles,true,true);
     const resetMs=Date.now()-animationAt;
     check(table.root===originalRoot,'正式洗牌未复用现有原生代理');
     state.current={tiles,computeMs:computed,resetMs,initialTableSetupMs:setupMs,frames:0,maxFrameGapMs:0,maxUpdateMs:0};
     await new Promise((resolve,reject)=>{
      let last=Date.now();
      const frame=()=>{try{
       const now=Date.now(),gap=now-last,done=table.update(gap/1000);last=now;
       state.current.frames++;state.current.maxFrameGapMs=Math.max(state.current.maxFrameGapMs,gap);state.current.maxUpdateMs=Math.max(state.current.maxUpdateMs,Date.now()-now);
       check(table.stats.active===0,'洗牌产生不受控活动刚体');
       check(now-began<3000,'洗牌到可操作超过3秒: '+(now-began));
       if(done){resolve();return;}g.requestAnimationFrame(frame);
      }catch(e){reject(e);}};
      g.requestAnimationFrame(frame);
     });
     const totalMs=Date.now()-began;
     check(drawn.size===goals.size&&Array.from(drawn.values()).every(x=>x.visible),'未铺满桌面');
     for(const[id,goal]of goals)check(JSON.stringify(drawn.get(id).pose)===JSON.stringify(goal),'最终落点偏离证明位: '+id);
     const settled=dispatch('settle-layout',{baseRevision:session.getSnapshot().revision,tiles:table.poses()});
     check(settled.accepted,'正式落位提交失败: '+settled.reason);
     for(const id of proof){if(session.getSnapshot().phase==='Won')break;const r=dispatch('select',{blockId:id});check(r.accepted,'证明路线无法正式取牌: '+id);}
     check(session.getSnapshot().phase==='Won','洗牌后不能正式清桌');
     state.cases.push({tiles,seed,mode:snapshot.mode,computeMs:computed,visualAndEngineMs:totalMs-computed,totalMs,steps:proof.length,won:true,bodyCount:table.stats.bodies,initialTableSetupMs:setupMs,nativeProxiesReused:true,frameTiming:state.current});
    }finally{table?.dispose();parent.destroy();}
    await new Promise(resolve=>g.requestAnimationFrame(()=>g.requestAnimationFrame(resolve)));
    check(EngineMahjongTable.counts().tables===0&&EngineMahjongTable.counts().bodies===0,'牌桌代理未释放');
   }
   check(state.cases.filter(x=>x.won).length>=5,'可用洗牌样本不足');
   state.status='passed';state.elapsedMs=Date.now()-state.startedAt;
  }catch(e){state.status='failed';state.error=String(e.stack??e);}
 },0);
 return {started:true,platform:state.platform};
},[[[14,31],[48,31],[72,31],[108,31],[180,31],[180,97],[216,31],[324,31],[324,97],[324,7]]]);
console.log(JSON.stringify(started));
for(let i=0;i<40;i++){
 const state=evaluate(function(){return GameGlobal.__gameContextWindow.__shuffleMvpTest;});
 if(!state)throw Error('模拟器运行环境已被刷新，本次测试中止；重新启动测试后再记录结果');
 fs.writeFileSync(output,JSON.stringify(state,null,2));
 if(state.status!=='running'){console.log(JSON.stringify(state));if(state.status!=='passed')process.exitCode=1;break;}
 if(i===39)throw Error('运行时测试未完成，状态已保存');
 await new Promise(r=>setTimeout(r,500));
}

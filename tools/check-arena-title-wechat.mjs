/** 微信实际ArenaPage/FunctionalPages接线；隔离账户和节点，不修改玩家存档、榜单或牌局。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const project=path.resolve(process.argv[2]??'temp/arena-title-progress-20261211/wechat-project'),out=path.resolve(process.argv[3]??'temp/arena-title-progress-20261211');
const source=async function(){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),scene=c.director.getScene(),boot=scene.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);
 if(!boot)throw Error('Main未就绪');const player=JSON.stringify(boot.functionalPages.account.snapshot),position=JSON.stringify(boot.session.position);
 const{arenaTitleStage}=await mod('ArenaTitles'),{PlayerAccount}=await mod('PlayerAccount'),{FunctionalPages}=await mod('FunctionalPages'),{GameSession}=await mod('GameSession'),{generateArenaLevel}=await mod('ArenaConfig'),{ResManager}=await mod('ResManager'),{LifecycleScope}=await mod('LifecycleScope');
 const scope=new LifecycleScope(),root=new c.Node('IsolatedArenaTitleCheck');root.layer=c.Layers.Enum.UI_2D;root.addComponent(c.UITransform);root.addComponent(c.UIOpacity).opacity=0;scene.getComponentInChildren(c.Canvas).node.addChild(root);
 const cases=[];
 try{
  const handle=await ResManager.Instance.acquire('Prefabs/Pages/ArenaLobbyPage',c.Prefab,{bundle:'game-arena',scope,timeoutMs:30000}),node=c.instantiate(handle.value);root.addChild(node);const page=node.getComponents(c.Component).find(p=>typeof p.setLobby==='function');if(!page)throw Error('真实ArenaPage缺失');
  for(const progress of[0,1,2,3,5,6,9,10,14,15,20,21,27,28,100]){
   const title=arenaTitleStage(progress);page.setLobby({score:123,energy:6,energyMax:6,title,cost:1,starCost:0,recoverySeconds:null});
   const text=n=>node.getChildByPath('Content/'+n).getComponent(c.Label).string,fill=node.getChildByPath('Content/progress_fill').getComponent(c.Sprite).fillRange;
   if(text('stage_current')!==title.currentTitle||text('stage_next')!==title.nextTitle||text('progress_text')!==(title.maximum?'已满级':title.progress+'/'+title.target)||Math.abs(fill-(title.maximum?1:title.progress/title.target))>1e-6)throw Error('阶段UI不同步 '+progress);
   if(text('unlock_target').includes('待开放')||text('unlock_target').includes('获胜10'))throw Error('仍有旧固定门槛');cases.push({progress,current:text('stage_current'),next:text('stage_next'),text:text('progress_text'),fill});
  }
  let saved=null;const a=new PlayerAccount({load:async()=>saved,save:async v=>{saved=JSON.parse(JSON.stringify(v));}});await a.init(1000);
  const bridge=Object.create(FunctionalPages.prototype);bridge.account=a;bridge.activeChallenge=null;
  const generated=generateArenaLevel(21,'isolated-title');let serial=0;
  const make=id=>new GameSession({level:generated.level,mode:'arena',roundId:id,nextSessionId:()=> 'isolated-title-'+(++serial)}),dispatch=(s,kind,extra={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...extra});
  const start=async i=>{const t=await a.reserveArena(i,1000,'retry-ad');await a.confirmArena(t.id);return t.id;};
  let id=await start(1),s=make(id);await bridge.recordArenaTitle(s.getSnapshot());if(a.snapshot.arenaTitle.progress!==0)throw Error('开局误推进');
  dispatch(s,'advance-time',{elapsedMs:600000});dispatch(s,'finish-arena',{reason:'time-expired'});await bridge.finishArenaAccount(s.getSnapshot());if(a.snapshot.arenaTitle.progress!==0)throw Error('0分超时误推进');
  id=await start(2);s=make(id);for(const blockId of generated.route){if(s.getSnapshot().phase==='Won')break;const r=dispatch(s,'select',{blockId});if(!r.accepted)throw Error('180张实际路线拒绝');}if(s.getSnapshot().phase!=='Won')throw Error('180张未清桌');
  const clear=s.getSnapshot();await bridge.finishArenaAccount(clear);await bridge.finishArenaAccount(clear);if(a.snapshot.arenaTitle.progress!==1||a.snapshot.arenaTitle.bestScore!==clear.arenaScore.totalPoints)throw Error('清桌重复或漏记');
  id=await start(3);s=make(id);for(const blockId of generated.route.slice(0,5))dispatch(s,'select',{blockId});await bridge.finishArenaAccount(s.getSnapshot());if(a.snapshot.arenaTitle.progress!==1)throw Error('主动退出误推进');
  a.dispose();
  return{platform:'WeChat DevTools 3.18.2',uiCases:cases,actualArenaTiles:clear.audit.totalTileCount,actualClearScore:clear.arenaScore.totalPoints,actualTerminalChecks:['开局不推进','0分超时不推进','真实180张清桌推进一次','重复终局不重复','主动退出不推进'],playerUnchanged:JSON.stringify(boot.functionalPages.account.snapshot)===player&&JSON.stringify(boot.session.position)===position};
 }finally{root.removeFromParent();root.destroy();scope.dispose();}
};
const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source.toString()],{encoding:'utf8',timeout:55000});fs.mkdirSync(out,{recursive:true});fs.writeFileSync(out+'/wechat-title-raw.json',r.stdout);if(r.status!==0)throw Error(r.stderr+r.stdout);const p=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!p.ok||!p.result?.success)throw Error(JSON.stringify(p));fs.writeFileSync(out+'/wechat-title.json',JSON.stringify(p.result.result,null,2));console.log(JSON.stringify(p.result.result));

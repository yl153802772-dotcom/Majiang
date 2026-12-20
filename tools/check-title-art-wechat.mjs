/** 微信实际图集、组合器与擂台Prefab集成；独立节点，不改玩家数据或解锁每日挑战。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const project=path.resolve(process.argv[2]??'temp/title-art-ui-20261211/wechat-local-preview'),out=path.resolve(process.argv[3]??'temp/title-art-ui-20261211');
const source=async function(){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),scene=c.director.getScene(),boot=scene.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);
 if(!boot)throw Error('Main未就绪');const before=JSON.stringify(boot.functionalPages.account.snapshot),position=JSON.stringify(boot.session.position);
 const {loadTitleArtwork,TitleArtworkView,createTitleArtwork}=await mod('TitleArtwork'),{arenaTitleStage,ARENA_TITLE_STAGES}=await mod('ArenaTitles'),{ResManager}=await mod('ResManager'),{LifecycleScope}=await mod('LifecycleScope');
 const scope=new LifecycleScope(),root=new c.Node('TitleArtIsolatedCheck');root.layer=c.Layers.Enum.UI_2D;root.addComponent(c.UITransform);root.addComponent(c.UIOpacity).opacity=0;scene.getComponentInChildren(c.Canvas).node.addChild(root);let view;
 try{
  const art=await loadTitleArtwork(scope),slot=new c.Node('DailySlot');slot.layer=root.layer;slot.addComponent(c.UITransform);root.addChild(slot);view=new TitleArtworkView(slot,art);let dailyChecks=0,arenaChecks=0,invalidChecks=0;
  for(const region of art.data.regions)for(let level=1;level<=10;level++){
   const req={kind:'daily',regionId:region.id,titleLevel:level};view.show(req,660);view.show(req,660);const n=slot.getChildByName('TitleUI_daily');
   if(slot.children.length!==1||n.children.length!==4)throw Error('每日组合重复叠层');
   const regionFrame=n.getChildByName('regionText').getComponent(c.Sprite).spriteFrame,expected=art.atlas.getSpriteFrame(region.textFrame)||art.atlas.getSpriteFrame(region.textFrame+'.png');if(regionFrame!==expected)throw Error('地区帧绑定错误');
   for(const p of n.children){const s=p.getComponent(c.Sprite);if(s.trim!==false)throw Error('字图被裁紧');}
   if(n.getComponent(c.UITransform).width!==660||n.getComponent(c.UITransform).height!==160)throw Error('每日画布尺寸错误');dailyChecks++;
  }
  const prefab=await ResManager.Instance.acquire('Prefabs/Pages/ArenaLobbyPage',c.Prefab,{bundle:'game-arena',scope,timeoutMs:30000}),pageNode=c.instantiate(prefab.value);root.addChild(pageNode);const page=pageNode.getComponents(c.Component).find(p=>typeof p.bindTitleArtwork==='function');if(!page)throw Error('本次ArenaPage未载入');page.bindTitleArtwork(art);
  const cases=[];
  for(let level=1;level<=8;level++){
   const title=arenaTitleStage(ARENA_TITLE_STAGES[level-1].threshold);page.setLobby({score:100,energy:6,energyMax:6,title,cost:1,starCost:0});page.setLobby({score:100,energy:6,energyMax:6,title,cost:1,starCost:0});
   const host=pageNode.getChildByPath('Content/crest/ArenaTitleArtwork'),n=host.getChildByName('TitleUI_arena');if(host.children.length!==1||n.children.length!==2||n.scale.x!==1.125||n.scale.y!==1.125)throw Error('擂台重复层或拉伸');
   const r=art.data.arena.find(t=>t.level===level),s=n.getChildByName('titleText').getComponent(c.Sprite),expected=art.atlas.getSpriteFrame(r.text)||art.atlas.getSpriteFrame(r.text+'.png');if(s.spriteFrame!==expected||s.trim!==false)throw Error('擂台称号字图错误');
   const text=pageNode.getChildByPath('Content/stage_current').getComponent(c.Label).string;if(text!==r.name)throw Error('文字与图片称号不同步');cases.push({level,title:text,children:n.children.length});arenaChecks++;
  }
  for(const request of[{kind:'daily',regionId:'unknown',titleLevel:1},{kind:'daily',regionId:'chongqing',titleLevel:0},{kind:'daily',regionId:'chongqing',titleLevel:11},{kind:'arena',titleLevel:0},{kind:'arena',titleLevel:9},{kind:'arena',titleLevel:1.5}]){let failed=false;try{createTitleArtwork(slot,art,request);}catch{failed=true;}if(!failed)throw Error('非法称号请求被接受');invalidChecks++;}
  view.dispose();if(slot.children.length!==0)throw Error('每日组合未回收');pageNode.active=false;if(pageNode.getChildByPath('Content/crest/ArenaTitleArtwork'))throw Error('擂台组合关闭后残留');
  const canceled=new LifecycleScope(),pending=loadTitleArtwork(canceled).then(()=>false,()=>true);canceled.dispose();if(!await pending)throw Error('取消后仍完成资源加载');
  return{platform:'WeChat DevTools 3.18.2',atlasFrames:Object.keys(art.data.frames).length,regions:art.data.regions.length,dailyChecks,arenaChecks,invalidChecks,cases,closedViewsRemoved:true,lateLoadCanceled:true,playerUnchanged:JSON.stringify(boot.functionalPages.account.snapshot)===before&&JSON.stringify(boot.session.position)===position};
 }finally{view?.dispose();root.removeFromParent();root.destroy();scope.dispose();}
};
const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source.toString()],{encoding:'utf8',timeout:55000});fs.mkdirSync(out,{recursive:true});fs.writeFileSync(out+'/wechat-art-raw.json',r.stdout);if(r.status!==0)throw Error(r.stderr+r.stdout);const p=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!p.ok||!p.result?.success)throw Error(JSON.stringify(p));fs.writeFileSync(out+'/wechat-art.json',JSON.stringify(p.result.result,null,2));console.log(JSON.stringify(p.result.result));

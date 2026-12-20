/** 真实当前微信云端地区/等级→大厅和挑战页同一称号；不用init、不结算活动局、不扣次数。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const out=path.resolve('temp/face-title-sync-20261212'),project=path.join(out,'wechat-project');
const source=async function(){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),b=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages);if(!b?.functionalPages.home)throw Error('Main未就绪');
 const fp=b.functionalPages,wx=g.wx??GameGlobal.wx,call=()=>new Promise((resolve,reject)=>wx.cloud.callFunction({name:'worldLeaderboard',data:{action:'daily-load'},success:r=>resolve(r.result),fail:reject})),before=await call();if(!before.ok||!before.state?.region)throw Error('云端地区不可用');
 fp.showHome();await fp.refreshDailyTitle(true);const host=fp.dailyTitleHost;if(!host.active||host.name==='DailyTitleSample')throw Error('大厅未显示真实称号');
 const {LifecycleScope}=await mod('LifecycleScope'),{DailyChallengeLobby}=await mod('DailyChallengeLobby'),scope=new LifecycleScope(),parent=new c.Node('DailyTitleIsolated');parent.layer=c.Layers.Enum.UI_2D;parent.active=false;parent.addComponent(c.UITransform);fp.safe.addChild(parent);let lobby;
 try{
  lobby=new DailyChallengeLobby(parent,scope,{regionId:before.state.region,titleLevel:before.state.titleLevel,onConfirmRegion:()=>{throw Error('只读验证禁止选区');},onBack(){},onChallenge:()=>{throw Error('只读验证禁止开局');},toast(){}});await lobby.load();
  const home=host.getChildByName('TitleUI_daily'),daily=lobby.design.getChildByPath('RegionVariables/DailyCurrentTitle/TitleUI_daily');if(!home||!daily)throw Error('两处称号节点缺失');
  const same=[];for(const part of['regionText','titleText','background']){const a=home.getChildByName(part).getComponent(c.Sprite).spriteFrame,z=daily.getChildByName(part).getComponent(c.Sprite).spriteFrame;if(a!==z)throw Error('两处称号图层不一致 '+part);same.push(part);}
  const after=await call();for(const key of['region','titleLevel','wins','used','active','last'])if(JSON.stringify(after.state[key])!==JSON.stringify(before.state[key]))throw Error('验证修改了玩家云进度 '+key);
  c.director.tick(0);return{region:before.state.region,titleLevel:before.state.titleLevel,sameLayers:same,noFixedChongqingSample:true,freeUsedUnchanged:true,activeRoundUnchanged:true,winsUnchanged:true,normalTitleAdded:false};
 }finally{lobby?.dispose();parent.destroy();scope.dispose();}
};
const p=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source.toString()],{encoding:'utf8',timeout:65000});fs.writeFileSync(out+'/title-native.json',p.stdout??'');if(p.status!==0)throw Error(p.stderr+p.stdout);const j=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));fs.writeFileSync(out+'/title-result.json',JSON.stringify(j.result.result,null,2));console.log(JSON.stringify(j.result.result));

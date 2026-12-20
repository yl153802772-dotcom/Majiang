import fs from 'node:fs';import path from 'node:path';import {spawnSync}from'node:child_process';
const project=path.resolve('temp/daily-map-ui-20261212/wechat-project'),out=path.resolve('temp/daily-map-ui-20261212');
const fn=async function(action){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts');
 const scene=c.director.getScene(),boot=scene?.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);if(!boot)throw Error('Main尚未就绪');
 const {DailyChallengeLobby}=await mod('DailyChallengeLobby'),{LifecycleScope}=await mod('LifecycleScope');
 if(action==='init'){
  const parent=new c.Node('DailyMapIsolatedHost');parent.layer=c.Layers.Enum.UI_2D;parent.addComponent(c.UITransform).setContentSize(720,1280);scene.getComponentInChildren(c.Canvas).node.addChild(parent);
  parent.active=false;const owner=new LifecycleScope(),p={parent,owner,view:null,status:'loading',saves:[],fail:true,toasts:[]};g.__dailyUiProbe=p;
  p.view=new DailyChallengeLobby(parent,owner,{regionId:null,onBack:()=>{},onChallenge:()=>{},toast:s=>p.toasts.push(s),onConfirmRegion:async id=>{if(p.fail){p.fail=false;throw Error('injected write failure');}p.saves.push(id);}});
  p.view.load().then(()=>{p.status='ready';},e=>{p.status='failed';p.error=String(e?.stack??e);});return {status:p.status};
 }
 const p=g.__dailyUiProbe;if(!p)throw Error('没有隔离UI');
 if(action==='status')return {status:p.status,error:p.error};
 if(action==='check'){
  if(p.status!=='ready')throw Error('UI尚未加载');const v=p.view;
  if(v.regions.length!==34||v.dialog)throw Error('默认状态不正确');
  for(const r of v.regions){v.map.selectRegion(r.id);if(v.selected!==r.id||!v.dialog)throw Error('选区没有确认弹窗');if(v.map.selectedId!==r.id)throw Error('高亮不同步');if(v.variables.children.length!==(r.id==='chongqing'?0:3))throw Error('变量层不正确');v.closeDialog();}
  let pixelHits=0;
  const hit=(index)=>{const at=v.map.ids.findIndex(n=>n===index),x=at%1940,y=Math.floor(at/1940),point=v.map.node.getComponent(c.UITransform).convertToWorldSpaceAR(new c.Vec3(x+.5-970,726-y-.5)),event={target:v.map.node,getUILocation:()=>point};v.map.onStart(event);v.map.onEnd(event);};
  for(const r of v.regions.filter(r=>r.frames)){hit(r.index);if(v.selected!==r.id)throw Error('像素命中错误 '+r.id);v.closeDialog();pixelHits++;}
  const oldSelected=v.selected;hit(0);if(v.selected!==oldSelected)throw Error('海面误选');
  v.map.selectRegion('hunan');const confirm=()=>v.dialog.getChildByPath('Panel/Button_确认选择').emit(c.Node.EventType.TOUCH_END,{propagationStopped:false});
  confirm();for(let i=0;i<5;i++)await Promise.resolve();if(v.locked||!v.dialog||!v.dialog.getChildByPath('Panel/Button_确认选择').active)throw Error('保存失败没有可重试');
  confirm();for(let i=0;i<5;i++)await Promise.resolve();if(v.locked!=='hunan'||v.dialog||p.saves.length!==1)throw Error('确认后未锁定或重复保存');
  v.map.selectRegion('beijing');if(v.selected!=='hunan'||p.toasts.length<1)throw Error('锁区后仍能切换');
  v.showRules();if(!v.dialog.getChildByPath('Panel/Rules').getComponent(c.Label).string.includes('本周贡献最高'))throw Error('排名说明缺失');v.closeDialog();
  const atlas=v.map.atlas,frameChecks=v.regions.filter(r=>r.frames).length;if(frameChecks!==32)throw Error('选中帧不完整');
  const result={regions:34,frameChecks,pixelHits,oceanIgnored:true,confirmCancel:true,saveFailureRetry:true,regionLocked:true,helpRules:true,designSize:[941,1672],mapScale:v.mapNode.scale.x,scopeActive:v.scope.isActive};
  v.dispose();if(v.scope.isActive||v.scope.size||v.node.parent)throw Error('销毁后仍占用');p.parent.destroy();p.owner.dispose();delete g.__dailyUiProbe;return result;
 }
 if(action==='show')return {status:'unused'};
};
function call(action){const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){return ('+fn.toString()+')('+JSON.stringify(action)+');}'],{encoding:'utf8',timeout:45000});fs.writeFileSync(out+'/native-'+action+'-raw.json',r.stdout??'');if(r.status!==0)throw Error(r.stderr+r.stdout);const p=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!p.ok||!p.result?.success)throw Error(JSON.stringify(p));return p.result.result;}
call('init');let status;for(let i=0;i<20;i++){status=call('status');if(status.status!=='loading')break;}if(status.status!=='ready')throw Error(JSON.stringify(status));const result=call('check');fs.writeFileSync(out+'/native-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));

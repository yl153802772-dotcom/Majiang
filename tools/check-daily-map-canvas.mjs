/** 从微信画布触摸入口验证选区/取消/保存重试/锁区；隔离回调不写玩家存档。 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const out=path.resolve(process.argv[2]??'temp/daily-map-touch-20261212'),project=path.join(out,'wechat-project');
fs.mkdirSync(out,{recursive:true});
const runtime=async function(action,arg){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),scene=c.director.getScene(),boot=scene?.getComponentsInChildren(c.Component).find(x=>x.functionalPages&&x.session);
 if(!boot?.functionalPages.home)throw Error('Main未就绪');
 const fp=boot.functionalPages;
 if(action==='init'){
  const previous=g.__dailyCanvasProbe;if(previous){previous.view.dispose();previous.owner.dispose();delete g.__dailyCanvasProbe;}
  fp.showHome();
  const {DailyChallengeLobby}=await g.System.import('chunks:///_virtual/DailyChallengeLobby.ts'),{LifecycleScope}=await g.System.import('chunks:///_virtual/LifecycleScope.ts');
  const p=g.__dailyCanvasProbe={owner:new LifecycleScope(),view:null,status:'loading',saves:[],fail:false,toasts:[],touches:[],back:0};
  p.view=new DailyChallengeLobby(fp.safe,p.owner,{regionId:null,onBack:()=>p.back++,onChallenge:()=>{},toast:s=>p.toasts.push(s),onConfirmRegion:async id=>{if(p.fail){p.fail=false;throw Error('injected save failure');}p.saves.push(id);}});
  p.view.node.on(c.Node.EventType.TOUCH_START,e=>p.touches.push({type:'start',target:e.target.name,screen:e.getLocation(),ui:e.getUILocation()}),null,true);
  p.view.node.on(c.Node.EventType.TOUCH_END,e=>p.touches.push({type:'end',target:e.target.name}),null,true);
  p.view.load().then(()=>p.status='ready',e=>{p.status='failed';p.error=String(e.stack??e);});return {status:p.status};
 }
 const p=g.__dailyCanvasProbe;if(!p)throw Error('无画布隔离测试');const v=p.view;
 if(action==='status')return {status:p.status,error:p.error};
 let ancestor=v.node,camera;while(ancestor&&!camera){camera=ancestor.getComponent(c.Canvas)?.cameraComponent;ancestor=ancestor.parent;}if(!camera)throw Error('UI相机缺失');
 const screenPoint=world=>{const s=camera.worldToScreen(world);return {x:s.x,y:g.canvas.height-s.y,imageWidth:g.canvas.width,imageHeight:g.canvas.height};};
 const pointOn=node=>screenPoint(node.worldPosition);
 if(action==='region'){
  if(arg.zoom){v.zoom=arg.zoom;v.pan={x:0,y:0};v.transformMap();}
  const r=v.regions.find(x=>x.id===arg.id),ui=v.mapNode.getComponent(c.UITransform);let x,y;
  if(r.frames){
   let best=Infinity;const [rx,ry,rw,rh]=r.rect;
   for(let yy=ry+2;yy<ry+rh-2;yy+=2)for(let xx=rx+2;xx<rx+rw-2;xx+=2){if(v.map.ids[yy*1940+xx]!==r.index)continue;
    const covered=v.regions.some(k=>k.id!==r.id&&k.calloutScreen&&['beijing','tianjin','shanghai','hongkong','macau'].includes(k.id)&&(()=>{const f=v.frames.get('ui/callout_'+k.id),cx=(k.calloutScreen[0]-6)/.53,cy=(k.calloutScreen[1]-250)/.53;return xx>=cx&&xx<cx+f.originalSize.width/.53&&yy>=cy&&yy<cy+f.originalSize.height/.53;})());
    if(covered)continue;const d=(xx-r.anchor[0])**2+(yy-r.anchor[1])**2;if(d<best){best=d;x=xx+.5;y=yy+.5;}
   }
  }else{const f=v.frames.get('ui/callout_'+r.id);x=(r.calloutScreen[0]+f.originalSize.width/2-6)/.53;y=(r.calloutScreen[1]+f.originalSize.height/2-250)/.53;}
  if(x===undefined)throw Error('无地区测试点 '+r.id);
  if(v.zoom>1){v.pan={x:-49.6-.53*v.zoom*(x-970),y:-17.72-.53*v.zoom*(726-y)};v.transformMap();}
  const world=ui.convertToWorldSpaceAR(new c.Vec3(x-970,726-y));return {...screenPoint(world),zoom:v.zoom,region:r.id};
 }
 if(action==='assertSelected'){
  const name=v.regions.find(r=>r.id===arg.id).name;
  if(v.selected!==arg.id||!v.dialog||!v.dialog.getChildByPath('Panel/Title').getComponent(c.Label).string.includes(name)||p.saves.length)throw Error('实际点击未进入确认 '+JSON.stringify({expected:arg.id,selected:v.selected,dialog:!!v.dialog,saves:p.saves,trace:p.touches.slice(-2)}));
  return {selected:v.selected,dialog:true,cancel:pointOn(v.dialog.getChildByPath('Panel/Button_再看看'))};
 }
 if(action==='assertCancel'){if(v.dialog||v.locked||p.saves.length)throw Error('取消仍确认了地区');return {cancelled:true};}
 if(action==='control'){return pointOn(v.design.getChildByName(arg.name));}
 if(action==='zoom'){if(Math.abs(v.zoom-arg.value)>.001)throw Error('缩放按钮没有生效');return {zoom:v.zoom};}
 if(action==='dragBefore')return {pan:{...v.pan},selected:v.selected,touches:p.touches.length};
 if(action==='assertDrag'){if(v.dialog||Math.hypot(v.pan.x-arg.pan.x,v.pan.y-arg.pan.y)<1)throw Error('真实拖动没有平移或误弹选区');return {panned:true,pan:v.pan};}
 if(action==='failNext'){p.fail=true;return pointOn(v.dialog.getChildByPath('Panel/Button_确认选择'));}
 if(action==='assertRetry'){
  if(v.locked||!v.dialog||!v.dialog.getChildByPath('Panel/Button_确认选择').active||p.saves.length)throw Error('保存失败无法重试');return pointOn(v.dialog.getChildByPath('Panel/Button_确认选择'));
 }
 if(action==='assertSaved'){if(v.dialog||v.locked!==arg.id||p.saves.length!==1||p.saves[0]!==arg.id)throw Error('确认未保存锁区');return {saved:true,locked:v.locked,callbackCount:1};}
 if(action==='assertLocked'){if(v.selected!==arg.id||v.locked!==arg.id||p.saves.length!==1||!p.toasts.some(s=>s.includes('完成当前地区通关进度'))||v.dialog)throw Error('已确认地区锁区失败');return {locked:true,noticeProduced:true};}
 if(action==='finish'){
  const result={saves:p.saves,touchEvents:p.touches.length,realMapStarts:p.touches.filter(x=>x.type==='start'&&x.target==='MapInput').length,firstTouch:p.touches.find(x=>x.type==='start'),saveFailureRetry:true,confirmedLock:true};
  v.dispose();p.owner.dispose();if(v.node.parent||v.scope.isActive)throw Error('隔离页未释放');delete g.__dailyCanvasProbe;
  fp.showHome();return {...result,disposed:true,playerStorageUntouched:true};
 }
 throw Error('Unknown test action '+action);
};
let seq=0;const records=[];
function cli(name,args){
 for(let attempt=0;attempt<3;attempt++){
  const r=spawnSync('wechatide',['-c','Codex',name,'--project',project,...args],{encoding:'utf8',timeout:50000});
  fs.writeFileSync(path.join(out,`canvas-${++seq}-${name}.json`),r.stdout??'');
  // 仅重试明确发生在工具建立TLS连接之前的网络失败，不重试游戏断言、权限或其他AppID错误。
  if(r.status!==0&&attempt<2&&r.stdout.includes('APPID_ERROR')&&r.stdout.includes('before secure TLS connection was established')){console.log('工具TLS未建立，稍后重试 '+name);Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1000);continue;}
  if(r.status!==0)throw Error(r.stderr+r.stdout);const envelope=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
  if(!envelope.ok||!envelope.result?.success)throw Error(JSON.stringify(envelope));return envelope.result.result;
 }
}
const run=(a,arg={})=>cli('automation_evaluate',['--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(a)+','+JSON.stringify(arg)+');}']);
const tap=p=>cli('automation_game_action',['--action','tap','--x',String(p.x),'--y',String(p.y),'--coordinate-space','image','--image-width',String(p.imageWidth),'--image-height',String(p.imageHeight)]);
run('init');let state;for(let i=0;i<20;i++){state=run('status');if(state.status!=='loading')break;}if(state.status!=='ready')throw Error(JSON.stringify(state));
for(const zoom of[1,1.5,3])for(const id of['sichuan','tianjin','hongkong','macau']){
 const target=run('region',{id,zoom});tap(target);const result=run('assertSelected',{id});tap(result.cancel);run('assertCancel');records.push({id,zoom,actualCanvasTap:true,dialog:true,cancel:true});console.log('PASS 画布点选/取消 '+zoom+' '+id);
}
// 用真实按钮调整到1.5倍，再用画布拖动，不调用节点emit或选区方法。
run('region',{id:'sichuan',zoom:1});tap(run('control',{name:'ZoomIn'}));tap(run('control',{name:'ZoomIn'}));run('zoom',{value:1.5});
run('region',{id:'sichuan'});const before=run('dragBefore'),from=run('control',{name:'MapInput'});
cli('automation_game_action',['--action','swipe','--start-x',String(from.x),'--start-y',String(from.y),'--end-x',String(from.x+80),'--end-y',String(from.y+30),'--duration','300','--coordinate-space','image','--image-width',String(from.imageWidth),'--image-height',String(from.imageHeight)]);run('assertDrag',before);
tap(run('region',{id:'hunan',zoom:1}));run('assertSelected',{id:'hunan'});tap(run('failNext'));tap(run('assertRetry'));run('assertSaved',{id:'hunan'});
tap(run('region',{id:'sichuan',zoom:1}));run('assertLocked',{id:'hunan'});
const result={canvasSelections:records,zoomButtons:true,realSwipe:true,...run('finish')};fs.writeFileSync(path.join(out,'canvas-result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));

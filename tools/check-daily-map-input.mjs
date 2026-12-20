/** 微信/Cocos真实变换与输入面板事件验证，不调用selectRegion伪装点击。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const out=path.resolve(process.argv[2]??'temp/daily-map-touch-20261212'),project=path.join(out,'wechat-project');
const fn=async function(action){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),scene=c.director.getScene();
 const boot=scene?.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);if(!boot)throw Error('Main未就绪');
 if(action==='init'){
  const{DailyChallengeLobby}=await mod('DailyChallengeLobby'),{LifecycleScope}=await mod('LifecycleScope');
  const host=new c.Node('MapPointerFixture');host.layer=c.Layers.Enum.UI_2D;host.addComponent(c.UITransform).setContentSize(720,1280);scene.getComponentInChildren(c.Canvas).node.addChild(host);host.active=false;
  const owner=new LifecycleScope(),p={host,owner,view:null,status:'loading'};g.__mapPointerProbe=p;
  p.view=new DailyChallengeLobby(host,owner,{regionId:null,onConfirmRegion:async()=>{},onBack:()=>{},onChallenge:()=>{},toast:()=>{}});
  p.view.load().then(()=>{p.status='ready';},e=>{p.status='failed';p.error=String(e.stack??e);});return {status:'loading'};
 }
 const p=g.__mapPointerProbe;if(!p)throw Error('无隔离测试');if(action==='status')return {status:p.status,error:p.error};
 if(action==='test'){
  const v=p.view,coords=v.mapNode.getComponent(c.UITransform),ids=v.map.ids;let hits=0;
  const camera=scene.getComponentsInChildren(c.Canvas).find(x=>(x.cameraComponent?.visibility&v.node.layer)!==0)?.cameraComponent;
  if(!camera)throw Error('无UI相机');
  // 使用真实EventTouch屏幕/设计坐标；旧测试把节点世界点当UILocation，漏掉了相机原点偏移。
  const tap=(x,y)=>{const point=coords.convertToWorldSpaceAR(new c.Vec3(x+.5-970,726-y-.5)),screen=camera.worldToScreen(point),touch=new c.Touch(screen.x,screen.y,73);
   for(const type of[c.Node.EventType.TOUCH_START,c.Node.EventType.TOUCH_END]){const e=new c.EventTouch([touch],true,type);e.touch=touch;v.input.emit(type,e);}};
  for(const zoom of[1,1.5,3]){
   v.zoom=zoom;v.pan={x:zoom===1?0:-70,y:zoom===1?0:45};v.transformMap();
   for(const r of v.regions.filter(r=>r.frames)){
    let at=-1;
    const [rx,ry,rw,rh]=r.rect;
    const blocked=(x,y)=>v.regions.some(k=>k.calloutScreen&&k.id!==r.id&&['beijing','tianjin','shanghai','hongkong','macau'].includes(k.id)&&(()=>{const f=v.frames.get('ui/callout_'+k.id),cx=(k.calloutScreen[0]-6)/.53,cy=(k.calloutScreen[1]-250)/.53;return x>=cx&&x<cx+f.originalSize.width/.53&&y>=cy&&y<cy+f.originalSize.height/.53;})());
    for(let y=ry+2;y<ry+rh-2&&at<0;y+=2)for(let x=rx+2;x<rx+rw-2;x+=2)if(ids[y*1940+x]===r.index&&!blocked(x,y)){at=y*1940+x;break;}
    if(at<0)throw Error('没有可见点击点 '+r.id);
    if(zoom>1){v.pan={x:-49.6-.53*zoom*(at%1940+.5-970),y:-17.72-.53*zoom*(726-Math.floor(at/1940)-.5)};v.transformMap();}
    tap(at%1940,Math.floor(at/1940));
    if(v.selected!==r.id)throw Error('输入层点选错误 '+zoom+'/'+r.id+' got '+v.selected);v.closeDialog();hits++;
   }
   for(const r of v.regions.filter(r=>!r.frames)){
    const f=v.frames.get('ui/callout_'+r.id),x=(r.calloutScreen[0]+f.originalSize.width/2-6)/.53,y=(r.calloutScreen[1]+f.originalSize.height/2-250)/.53;
    if(zoom>1){v.pan={x:-49.6-.53*zoom*(x+.5-970),y:-17.72-.53*zoom*(726-y-.5)};v.transformMap();}
    tap(x,y);if(v.selected!==r.id)throw Error('港澳标注输入错误 '+zoom+'/'+r.id);v.closeDialog();hits++;
   }
   const before=v.selected;tap(0,0);if(v.selected!==before)throw Error('海面误选');
  }
  const hero=boot.functionalPages.home.node.getChildByPath('Content/Hero'),title=boot.functionalPages.home.node.getChildByPath('Content/DailyTitleSample'),button=boot.functionalPages.home.node.getChildByPath('Content/Btn_daily');
  if(!title?.getChildByName('TitleUI_daily'))throw Error('主页称号样例未加载');
  const r=title.getChildByName('TitleUI_daily').getComponent(c.UITransform).getBoundingBox(),size=hero.getComponent(c.UITransform).contentSize;
  if(title.position.y+r.y+r.height>hero.position.y-size.height/2+.1)throw Error('称号挡住石台');
  if(title.position.y+r.y<button.position.y+90-.1)throw Error('称号挡住入口');
  v.dispose();p.owner.dispose();p.host.destroy();delete g.__mapPointerProbe;
  return {inputSurfaceHits:hits,zooms:[1,1.5,3],panCoordinates:true,oceanIgnored:true,homeTitleSample:true,titleDoesNotCoverHeroOrButtons:true,disposed:true};
 }
};
function run(a){const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){return ('+fn.toString()+')('+JSON.stringify(a)+');}'],{encoding:'utf8',timeout:45000});fs.writeFileSync(out+'/input-'+a+'-raw.json',r.stdout??'');if(r.status!==0)throw Error(r.stderr+r.stdout);const p=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!p.ok||!p.result?.success)throw Error(JSON.stringify(p));return p.result.result;}
run('init');let p;for(let i=0;i<20;i++){p=run('status');if(p.status!=='loading')break;}if(p.status!=='ready')throw Error(JSON.stringify(p));const result=run('test');fs.writeFileSync(out+'/input-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));

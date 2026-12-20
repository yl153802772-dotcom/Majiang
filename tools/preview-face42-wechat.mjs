/** 仅开发工具运行时的美术对照页；restore恢复原界面，不进入对局、不保存进度。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const project=path.resolve(process.argv[2]??'temp/face42-centering-20261211/wechat-project'),mode=process.argv[3]??'ui';
const source=async function(mode){
 const g=GameGlobal.__gameContextWindow;if(g.__face42Preview){g.__face42Preview.cleanup();delete g.__face42Preview;}if(mode==='restore')return{restored:true};
 const c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),scene=c.director.getScene();
 const boot=scene.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);if(!boot||!boot.functionalPages.home?.node.active)throw Error('只在独立测试窗口的大厅显示对照页，不能覆盖玩家牌局');
 const{LifecycleScope}=await mod('LifecycleScope'),{loadMahjongArt,MahjongModels}=await mod('MahjongModels'),{MahjongBlockView}=await mod('MahjongBlockView'),{HudTileFaces,MahjongUiTile}=await mod('MahjongUiTile'),{MAHJONG_ART42_RECTS,MAHJONG_CARD_ART_IDS}=await mod('MahjongFaceLayout'),{ALL_CARDS,cardKey}=await mod('CardTypes');
 const scope=new LifecycleScope(),roots=[],saved=[],views=[],frames=[];let models,faces,cleaned=false;
 const set=(o,k,v)=>{saved.push([o,k,o[k]]);o[k]=v;};
 const cleanup=()=>{if(cleaned)return;cleaned=true;for(const v of views)v.dispose();for(const n of roots){if(c.isValid(n,true)){n.active=false;n.destroy();}}for(const f of frames)if(c.isValid(f,true))f.destroy();faces?.dispose();models?.dispose();scope.dispose();for(const[o,k,v]of saved.reverse())if(o?.isValid!==false)o[k]=v;};
 try{
 const art=await loadMahjongArt(scope),ui=new c.Node('Face42ArtReview');ui.layer=c.Layers.Enum.UI_2D;ui.addComponent(c.UITransform).setContentSize(720,1280);boot.sceneContentRoot.addChild(ui);roots.push(ui);
 set(boot.functionalPages.layer,'active',false);
 const label=(text,x,y,w,size)=>{const n=new c.Node('ReviewLabel');n.layer=c.Layers.Enum.UI_2D;ui.addChild(n);n.addComponent(c.UITransform).setContentSize(w,48);n.setPosition(x,y,0);const l=n.addComponent(c.Label);l.string=text;l.fontSize=size;l.lineHeight=size+6;l.horizontalAlign=c.Label.HorizontalAlign.CENTER;l.verticalAlign=c.Label.VerticalAlign.CENTER;l.color=new c.Color(24,63,104,255);return n;};
 if(mode==='ui'){
  const bg=ui.addComponent(c.Graphics);bg.fillColor=new c.Color(231,243,250,255);bg.rect(-360,-640,720,1280);bg.fill();faces=new HudTileFaces(art.faces,true,true,art.faceRects);
  const texture=art.faces.values().next().value;
  Object.entries(MAHJONG_ART42_RECTS).forEach(([id,r],i)=>{
   const n=new c.Node(id);n.layer=c.Layers.Enum.UI_2D;ui.addChild(n);n.addComponent(c.UITransform);n.setPosition(-300+i%7*100,408-Math.floor(i/7)*142,0);
   const card=ALL_CARDS.find(card=>MAHJONG_CARD_ART_IDS[cardKey(card)]===id);
   if(card){const tile=n.addComponent(MahjongUiTile);tile.body=n.addComponent(c.Graphics);const f=new c.Node('Face');f.layer=c.Layers.Enum.UI_2D;n.addChild(f);f.addComponent(c.UITransform);tile.face=f.addComponent(c.Sprite);tile.setCard(card,faces,88,110);}
   else{const sf=new c.SpriteFrame();sf.reset({texture,rect:new c.Rect(r.x,r.y,r.w,r.h),originalSize:new c.Size(r.w,r.h)});frames.push(sf);const sprite=n.addComponent(c.Sprite);sprite.spriteFrame=sf;sprite.sizeMode=c.Sprite.SizeMode.CUSTOM;n.getComponent(c.UITransform).setContentSize(88,110);}
  });
 }else if(mode==='3d'){
  models=new MahjongModels(art);const root=new c.Node('Face42ModelReview');scene.addChild(root);roots.push(root);set(boot.sceneBoardCamera,'enabled',true);
  ALL_CARDS.forEach((card,i)=>{const id='Review-'+i,definition={id,groupId:'review',kind:'single',cards:[card]},view=new MahjongBlockView(root,models,true);views.push(view);view.bind(id,definition);const pose={x:60+i%7*96,y:240+Math.floor(i/7)*126,width:68,depth:100,tilt:0,angle:0,rotation:[0,0,0,1]};view.render({definition,selectable:false,highlight:'none',placement:{blockId:id,x:360,y:500,layer:1,blockedBy:[],coveredBy:[],pile:pose}},boot.projector);view.setPose(pose,boot.projector);});
 }else throw Error('Unknown review mode');
 label(mode==='ui'?'2D 原图·完整画布居中（42张）':'3D 牌壳·透明字面居中（38张）',0,528,680,27);label('显示验证专用 · 不改变牌局或四季牌规则',0,-485,680,19);
 g.__face42Preview={cleanup,mode};return{shown:mode,faces:mode==='ui'?42:38};
 }catch(e){cleanup();throw e;}
};
const p=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source.toString().replace('async function(mode){','async function(){const mode='+JSON.stringify(mode)+';')],{encoding:'utf8',timeout:45000});if(p.status!==0)throw Error(p.stderr+p.stdout);const x=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!x.ok||!x.result?.success)throw Error(JSON.stringify(x));console.log(JSON.stringify(x.result.result));

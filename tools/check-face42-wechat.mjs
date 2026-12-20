/** 实际微信/Cocos模块的38种单/联牌及2D牌面绑定验证；隔离节点，不改玩家局面、钱包或榜单。 */
import fs from'node:fs';import path from'node:path';import{spawnSync}from'node:child_process';
const project=path.resolve(process.argv[2]??'temp/face42-centering-20261211/wechat-project'),out=path.resolve(process.argv[3]??'temp/face42-centering-20261211');
const source=async function(){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=async n=>g.System.import('chunks:///_virtual/'+n+'.ts');
 const {ALL_CARDS,cardKey}=await mod('CardTypes'),{MahjongModels,loadMahjongArt}=await mod('MahjongModels'),{MahjongBlockView}=await mod('MahjongBlockView'),{HudTileFaces,MahjongUiTile}=await mod('MahjongUiTile');
 const scene=c.director.getScene(),boot=scene.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);if(!boot?.projector)throw Error('场景未就绪');
 const counts=MahjongModels.counts(),state=JSON.stringify(boot.session.position),{LifecycleScope}=await mod('LifecycleScope'),scope=new LifecycleScope();
 const root=new c.Node('Card02IsolatedBindings');root.active=false;scene.addChild(root);const views=[];let models,faces,renderers=0,uiTiles=0,centerChecks=0;
 try{
  const art=boot.boardArt??await loadMahjongArt(scope);models=new MahjongModels(art);faces=new HudTileFaces(art.faces,true,art.faceStyle==='delivered42',art.faceRects);
  if(models.variantMeshes.size!==38||art.faces.size!==38||art.atlasHeight!==(art.faceStyle==='delivered42'?1024:2304))throw Error('38种实际资源不完整');
  for(const card of ALL_CARDS){
   const frame=faces.get(cardKey(card));if(frame.rect.width!==(art.faceStyle==='delivered42'?128:256)||frame.rect.height!==(art.faceStyle==='delivered42'?160:352)||frame.rect.y+frame.rect.height>frame.texture.height)throw Error('2D字面采样越界');
   const node=new c.Node('Ui-'+cardKey(card));root.addChild(node);node.addComponent(c.UITransform);const tile=node.addComponent(MahjongUiTile);tile.body=node.addComponent(c.Graphics);const glyph=new c.Node('Face');node.addChild(glyph);glyph.addComponent(c.UITransform);tile.face=glyph.addComponent(c.Sprite);tile.setCard(card,faces);if(tile.face.spriteFrame!==frame)throw Error('2D绑定错误');if(art.faceStyle!=='delivered42'||tile.face.node.position.x!==0||tile.face.node.position.y!==0)throw Error('2D牌面不居中');const size=tile.face.node.getComponent(c.UITransform);if(Math.abs(size.width/size.height-.8)>1e-7||size.anchorX!==.5||size.anchorY!==.5)throw Error('2D牌面非等比或锚点错误');tile.clear();uiTiles++;
   for(const kind of ['single','identicalPair'])for(const concealed of [undefined,'back','edge']){
    const id='Fixture-'+cardKey(card)+'-'+kind+'-'+concealed,definition={id,groupId:'fixture',kind,cards:kind==='single'?[card]:[card,card]},view=new MahjongBlockView(root,models,true);views.push(view);view.bind(id,definition);
    const pose={x:360,y:500,width:64,depth:100,tilt:0,angle:0,rotation:[0,0,0,1]},entry={definition,selectable:false,highlight:'none',concealed,placement:{blockId:id,x:360,y:500,layer:1,blockedBy:[],coveredBy:[],pile:pose}};view.render(entry,boot.projector);view.setPose(pose,boot.projector);
    for(const tile of view.cards)for(const face of [...(tile.faceBody?[tile.faceBody]:[]),...(tile.faceBodies??[])]){if(!face.enabled||!face.mesh||!face.getSharedMaterial(0))throw Error('3D牌字为空 '+id);const uv=face.mesh.readAttribute(0,c.gfx.AttributeName.ATTR_TEX_COORD);if(!uv||Array.from(uv).some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('3D字面UV越界 '+id);const positions=face.mesh.readAttribute(0,c.gfx.AttributeName.ATTR_POSITION),xs=[],zs=[];for(let i=0;i<positions.length;i+=3){xs.push(positions[i]);zs.push(positions[i+2]);}const loX=Math.min(...xs),hiX=Math.max(...xs),loZ=Math.min(...zs),hiZ=Math.max(...zs);if(Math.abs(loX+hiX)>1e-7||Math.abs(loZ+hiZ)>1e-7||Math.abs((hiX-loX)/(hiZ-loZ)-.8)>1e-6)throw Error('3D字面不居中或非等比');if(face.getSharedMaterial(0).getProperty('mainTexture')!==art.glyphTexture)throw Error('3D字面使用了完整带壳贴图');centerChecks++;renderers++;}
   }
  }
 }finally{for(const v of views)v.dispose();root.destroy();faces?.dispose();models?.dispose();scope.dispose();}
 const after=MahjongModels.counts();if(after.liveMeshes!==counts.liveMeshes||after.liveMaterials!==counts.liveMaterials)throw Error('隔离资源泄漏');if(JSON.stringify(boot.session.position)!==state)throw Error('修改了玩家牌局');
 return {centerChecks,faces:ALL_CARDS.length,blocks:views.length,renderers,uiTiles,allConcealFlags:true,liveMeshDelta:after.liveMeshes-counts.liveMeshes,liveMaterialDelta:after.liveMaterials-counts.liveMaterials,playerUnchanged:true,scene:scene.name,platform:'WeChat DevTools',visualScreenshotSeparate:true};
};
const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source.toString()],{encoding:'utf8',timeout:45000});
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'wechat-bindings-raw.json'),r.stdout);if(r.status!==0)throw Error(r.stderr+r.stdout);const payload=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!payload.ok||!payload.result?.success)throw Error(JSON.stringify(payload));fs.writeFileSync(path.join(out,'wechat-bindings.json'),JSON.stringify(payload.result.result,null,2));console.log(JSON.stringify(payload.result.result));

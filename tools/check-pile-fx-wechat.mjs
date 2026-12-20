/** 用真实GameRoot/引擎显示190张；本地表现夹具不调用每日云入场、不扣玩家次数。 */
import fs from'node:fs';import{spawnSync}from'node:child_process';
const project=process.argv[3]??'/Users/liang/Projects/Majing/temp/pile-fx-20261212/wechat-project',out=process.argv[4]??'temp/pile-fx-20261212';
const runtime=async function(action){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),boot=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages),fp=boot?.functionalPages;
 if(!boot?.driving||!fp?.home)return{ready:false};
 if(action==='init'){
  if(g.__widePreview)throw Error('已有表现夹具');if(boot.session.getSnapshot().mode!=='normal')throw Error('保留玩家当前牌局，不能覆盖');
  fp.showHome();g.__widePreview={normalLevel:boot.levelNumber,completed:fp.completed,balance:JSON.stringify(fp.account.balance)};
  await fp.host.startDaily({id:'visual-only-wide',seed:7});fp.home.node.active=fp.backdrop.active=fp.layer.active=false;fp.host.setTableVisible(true);const release=fp.homePause;fp.homePause=undefined;release?.();return{ready:true,started:true};
 }
 const p=g.__widePreview;if(!p)throw Error('无表现夹具');const root=boot.gameRoot,board=root.boardView;
 if(action==='status'){
  if(!board.canSelect)return{ready:false,physics:board.rigid?.stats};
  p.release??=fp.host.pauses.hold('wide-visual-inspection');
  const {bodyPolygons}=await mod('MahjongGeometry'),snap=boot.session.getSnapshot();const points=snap.board.flatMap(b=>bodyPolygons(b.placement.pile,b.definition.cards.length).flat());
  const bounds={left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))};
  const input=root.inputNode.getComponent(c.UITransform);
  let hits=0;for(const b of snap.board){const pose=b.placement.pile;for(const dx of[0,-.2,.2])if(board.hitTest(pose.x+pose.width*dx,pose.y))hits++;}
  if(!hits||input.width!==720||input.height!==892)throw Error('扩展输入范围未对齐');
  return{ready:true,tiles:snap.audit.totalTileCount,bounds,input:{width:input.width,height:input.height},hits,physics:board.rigid?.stats,noCloudEntry:!fp.activeDaily};
 }
 if(action==='fx'){
  const fx=root.comboFx.fx;fx.cancelAll();fx.setPaused(false);if(!fx.play({id:'wide-kong-preview',kind:'kong',cards:Array.from({length:4},()=>({suit:'tong',rank:9})),origin:{x:360,y:630}}))throw Error('预览播放失败');fx.clock.slots[0].age=.65;fx.paint(0);fx.setPaused(true);return{ready:true,whiteFrames:fx.voices[0].root.children.filter(n=>n.name.startsWith('TileGlow')).length};
 }
 if(action==='tapPoint'){
  const {canVirtualInsert}=await mod('TerminalRules'),s=boot.session.getSnapshot();root.comboFx.fx.cancelAll();
  for(const b of s.board){const pose=b.placement.pile;for(const dx of[0,-.2,.2])for(const dy of[0,-.3,.3]){const x=pose.x+dx*pose.width,y=pose.y+dy*pose.width;if(x>=28&&x<=622&&y>=184&&y<=978)continue;
   const id=board.hitTest(x,y);if(!id||!canVirtualInsert(boot.session.position,id).legal)continue;
   p.tappedId=id;p.release?.();p.release=undefined;const w=root.projector.designToWorld(x,y),q=root.projector.getCamera().worldToScreen(new c.Vec3(w.x,w.y,w.z));return{ready:true,x:q.x,y:g.canvas.height-q.y,width:g.canvas.width,height:g.canvas.height,design:{x,y},id};
  }}throw Error('扩展区没有合法可点样本');
 }
 if(action==='checkTap'){
  if(!p.tappedId||boot.session.position.blocks.find(b=>b.definition.id===p.tappedId)?.location==='board')throw Error('扩展区真实画布取牌失败');
  p.release??=fp.host.pauses.hold('wide-visual-inspection');return{picked:p.tappedId,expandedAreaTouch:true,noCloudEntry:!fp.activeDaily};
 }
 if(action==='finish'){
  root.comboFx.fx.cancelAll();p.release?.();fp.showHome();await fp.host.start();fp.showHome();delete g.__widePreview;
  if(boot.levelNumber!==p.normalLevel||fp.completed!==p.completed||JSON.stringify(fp.account.balance)!==p.balance)throw Error('影响普通进度或钱包');return{restored:true,cloudEntryUntouched:true};
 }
};
let n=0;const run=action=>{const p=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(action)+');}'],{encoding:'utf8',timeout:45000});fs.writeFileSync(out+'/visual-'+(++n)+'.json',p.stdout??'');if(p.status!==0)throw Error(p.stderr+p.stdout);const j=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));return j.result.result;};
const action=process.argv[2]??'init';let result;if(action==='init'||action==='status'){for(let i=0;i<12;i++){result=run(action);if(result.ready)break;}if(!result?.ready)throw Error(JSON.stringify(result));}else result=run(action);fs.writeFileSync(out+'/visual-'+action+'.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));

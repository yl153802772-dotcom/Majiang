/** 本地测试包真实微信运行时：隔离GameSession，不替换UI会话、不写账户、榜单或云端。 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const project=path.resolve(process.argv[2]??'temp/hu-closed-units-20261212/wechat-local-preview');
const out=path.resolve(process.argv[3]??'temp/hu-closed-units-20261212');
const source=async function(args){
 const g=GameGlobal.__gameContextWindow,mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),c=await g.System.import('cc');
 const {generateLevel}=await mod('GeneratedLevel'),{DIFFICULTY_PROFILES}=await mod('DifficultyProfiles'),{GameSession}=await mod('GameSession'),{remainingClosedUnits}=await mod('ClosedClearing');
 const boot=c.director.getScene()?.getComponentsInChildren(c.Component).find(b=>b.session&&b.functionalPages);
 if(!boot)throw Error('Main尚未完成启动，不能把半启动运行域当验收');
 if(args.action==='init'){
  g.__huClosedProbe?.session.dispose();delete g.__huClosedProbe;
  const generated=generateLevel(args.tiles===16?1:2,args.seed,{...DIFFICULTY_PROFILES[2],tiles:args.tiles});
  if(!generated.level.closedUnits||!generated.level.contentVersion.includes('endless-v12-38'))throw Error('未载入本次新规则');
  const session=new GameSession({level:generated.level,nextSessionId:()=> 'isolated-closed-'+args.tiles,nowMs:()=>Date.now()});
  g.__huClosedProbe={session,route:generated.route,index:0,steps:0,hus:0,contentVersion:generated.level.contentVersion,original:JSON.stringify(session.position.blocks.map(b=>b.definition)),before:boot?JSON.stringify(boot.session.getSnapshot()):null,args,shuffle:null};
  return {initialized:true,tiles:args.tiles};
 }
 const p=g.__huClosedProbe;if(!p)throw Error('隔离验收尚未初始化');
 try{
  if(args.action==='shuffle'){
   const start=Date.now(),r=p.session.dispatch({kind:'use-tool',tool:'shuffle',sessionId:p.session.getSnapshot().sessionId});
   if(!r.accepted)throw Error('隔离洗牌失败:'+r.reason);
   p.route=r.events.find(e=>e.kind==='tool-used').payload.clearingRoute;
   if(!Array.isArray(p.route)||!p.route.length)throw Error('洗牌没有路线证书');
   p.shuffle={ms:Date.now()-start,proofSteps:p.route.length};return {shuffle:p.shuffle};
  }
  for(let i=0;i<(args.batchSize??16)&&p.index<p.route.length&&p.session.getSnapshot().phase!=='Won';i++){
   const id=p.route[p.index++],r=p.session.dispatch({kind:'select',blockId:id,sessionId:p.session.getSnapshot().sessionId});
   if(!r.accepted)throw Error('正式路线拒绝:'+id+':'+r.reason);
   if(remainingClosedUnits(p.session.position)===null)throw Error('余牌结构损坏');
   if(JSON.stringify(p.session.position.blocks.map(b=>b.definition))!==p.original)throw Error('发生改牌');
   if(r.snapshot.deferredWinningPair)throw Error('仍有将牌暂缓');
   for(const e of r.events)if(e.kind==='ultimate-resolved'){
    p.hus++;if(e.payload.hand.pair.pairKind!=='doubleBlock'||e.payload.pairCleanup.length!==1)throw Error('补将错误');
    if(e.payload.fan==='pinghu'&&e.payload.targets.length)throw Error('平胡多清了额外组');
   }p.steps++;
  }
  if(boot&&JSON.stringify(boot.session.getSnapshot())!==p.before)throw Error('影响了玩家会话');
  const done=p.session.getSnapshot().phase==='Won';
  if(!done){if(p.index>=p.route.length)throw Error('路线走完仍未清桌');return {done:false,steps:p.steps,hus:p.hus};}
  if(p.session.getSnapshot().board.length||p.session.getSnapshot().occupiedSlots)throw Error('未清空桌面和底槽');
  const result={done:true,platform:'WeChat DevTools',engine:c.VERSION,contentVersion:p.contentVersion,tiles:p.args.tiles,seed:p.args.seed,steps:p.steps,hus:p.hus,shuffle:p.shuffle,phase:'Won',playerSessionUnchanged:true,isolatedRulesSession:true,visualPlaybackVerified:false};
  if(p.args.expectedHu!==undefined&&p.hus!==p.args.expectedHu)throw Error('微信与最终Node规则的胡牌次数不同，可能加载旧包');
  p.session.dispose();delete g.__huClosedProbe;return result;
 }catch(e){p.session.dispose();delete g.__huClosedProbe;throw e;}
};
fs.mkdirSync(out,{recursive:true});const result=[];
function evaluate(args,tag){
 const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){ return ('+source.toString()+')('+JSON.stringify(args)+'); }'],{encoding:'utf8',timeout:45000});
 fs.writeFileSync(path.join(out,tag+'-raw.json'),r.stdout??'');
 if(r.status!==0)throw Error((r.error?.message??'')+(r.stderr??'')+(r.stdout??''));
 const payload=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
 if(!payload.ok||!payload.result?.success)throw Error(JSON.stringify(payload));return payload.result.result;
}
for(const item of [{tiles:16,seed:1},{tiles:48,seed:7},{tiles:108,seed:19},{tiles:180,seed:7},{tiles:324,seed:19},{tiles:180,seed:19,shuffle:true}]){
 const tag='wechat-'+item.tiles+(item.shuffle?'-shuffle':'');
 const matrix=JSON.parse(fs.readFileSync(path.join(out,'result.json'),'utf8')).matrix;
 const expectedHu=item.shuffle?undefined:matrix.find(r=>r.tiles===item.tiles&&r.seed===item.seed)?.hu;
 evaluate({...item,expectedHu,action:'init'},tag+'-init');if(item.shuffle)evaluate({action:'shuffle'},tag+'-shuffle');
 let progress;for(let batch=0;batch<60;batch++){progress=evaluate({action:'step',batchSize:item.tiles<=108?120:16},tag+'-step-'+batch);if(progress.done)break;}
 if(!progress?.done)throw Error('隔离验收超出步数');result.push(progress);console.log(JSON.stringify(progress));
 fs.writeFileSync(path.join(out,'wechat-result.json'),JSON.stringify({cases:result,realVisualPlaytest:false},null,2));
}

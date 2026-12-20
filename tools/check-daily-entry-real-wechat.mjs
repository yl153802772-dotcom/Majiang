/** 当前账号真实按钮+云入场验收：按正式规则用一次免费入场，保留该局并打开暂停页供负责人继续。 */
import fs from 'node:fs';import{spawnSync}from'node:child_process';
const out='temp/daily-entry-fix-20261212',project='/Users/liang/Projects/Majing/temp/daily-play-20261212/wechat-project';let sequence=0;
function cli(name,args){const p=spawnSync('wechatide',['-c','Codex',name,'--project',project,...args],{encoding:'utf8',timeout:50000});fs.writeFileSync(out+'/real-'+(++sequence)+'.json',p.stdout??'');if(p.status!==0)throw Error(p.stderr+p.stdout);const j=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));return j.result.result;}
const runtime=async function(action,before){const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),boot=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages),p=boot?.functionalPages;if(!p?.home)return{ready:false};
 if(action==='open'){
  p.showHome();await p.openDailyLobby();if(!p.dailyLobby)throw Error('每日大厅未打开');
  const s=p.daily.state;if(s.active||!s.region||s.used>=3)throw Error('当前状态不适合免费入场验收');
  const node=p.dailyLobby.design.getChildByName('ChallengeButton');let n=node,cam;while(n&&!cam){cam=n.getComponent(c.Canvas)?.cameraComponent;n=n.parent;}const q=cam.worldToScreen(node.worldPosition);
  return{ready:true,x:q.x,y:g.canvas.height-q.y,width:g.canvas.width,height:g.canvas.height,used:s.used,region:s.region};
 }
 if(action==='check'){
  const s=boot.session.getSnapshot();if(s.mode!=='daily'||!p.activeDaily)return{ready:false};
  await p.daily.enter(p.activeDaily.id);await p.daily.request({action:'daily-load'});const state=p.daily.state;
  if(s.audit.totalTileCount!==190||s.roundSeconds!==600||state.used!==before.used+1||state.region!==before.region||state.active?.status!=='playing')throw Error('真实云入场或重复请求计次错误');
  p.openPause();return{ready:true,mode:s.mode,tiles:s.audit.totalTileCount,seconds:s.roundSeconds,usedBefore:before.used,usedAfter:state.used,region:state.region,cloudPlaying:true,repeatEnterChargedOnce:true,keptRoundForUser:true};
 }
 if(action==='handoff'){return{pauseOpen:p.modal?.id==='pause',mode:boot.session.getSnapshot().mode,freeRemaining:3-p.daily.state.used,region:p.daily.state.region};}
};
const run=(action,before={})=>cli('automation_evaluate',['--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(action)+','+JSON.stringify(before)+');}']);
const before=run('open');if(!before.ready)throw Error('UI未就绪');
cli('automation_game_action',['--action','tap','--x',String(before.x),'--y',String(before.y),'--coordinate-space','image','--image-width',String(before.width),'--image-height',String(before.height)]);
let result;for(let n=0;n<10;n++){result=run('check',before);if(result.ready)break;}if(!result?.ready)throw Error('真实按钮未入场');
const handoff=run('handoff');if(!handoff.pauseOpen)throw Error('未停在暂停页');fs.writeFileSync(out+'/real-entry-result.json',JSON.stringify({result,handoff},null,2));console.log(JSON.stringify({result,handoff}));

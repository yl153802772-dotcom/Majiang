/** 当前微信身份只读每日状态及客户端权限探针；不选地区/入局/提交成绩。 */
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const project='/Users/liang/Projects/Majing/temp/daily-play-20261212/wechat-project';
const fn=async function(){
 const wx=GameGlobal.__gameContextWindow.wx??GameGlobal.wx;
 const call=data=>new Promise((resolve,reject)=>wx.cloud.callFunction({name:'worldLeaderboard',data,success:r=>resolve(r.result),fail:reject}));
 const r=await call({action:'daily-load'});if(!r.ok)throw Error(r.error);
 const mismatch=await call({action:'daily-select',owner:'not-current-owner',region:'sichuan'});
 let denied=false,code;
 try{await wx.cloud.database().collection('world_scores').doc(r.owner).get();}catch(e){denied=true;code=e.errCode??e.code;}
 return{cloudReady:true,version:r.state.version,region:r.state.region,used:r.state.used,wins:r.state.wins,hasActive:!!r.state.active,identityMismatchRejected:mismatch.ok===false,directReadDenied:denied,directReadErrorCode:code};
};
const p=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',fn.toString()],{encoding:'utf8',timeout:50000});
fs.writeFileSync('temp/daily-play-20261212/cloud-native.json',p.stdout??'');
if(p.status!==0)throw Error(p.stderr+p.stdout);const e=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!e.ok||!e.result?.success)throw Error(JSON.stringify(e));
console.log(JSON.stringify(e.result.result));

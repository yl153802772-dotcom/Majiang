/** 实际首页图标/暂停动画/进度面板验证，不更改账号进度或扣入场次数。 */
import fs from'node:fs';import{spawnSync}from'node:child_process';
const out='temp/daily-entry-polish-20261213',project='/Users/liang/Projects/Majing/temp/scatter-review-20261213/wechat-project';
const runtime=async function(action){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),boot=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages),p=boot?.functionalPages;
 if(!p?.home)return{ready:false};
 if(action==='home'){
  const icon=p.dailyEntryIcon,cue=p.dailyEntryCue;if(!icon||!cue)throw Error('未加载新版入口');
  const before=JSON.stringify(p.account.snapshot);p.setDailyChallengeUnlocked(false);
  if(!icon.active||icon.getComponent(c.Sprite).spriteFrame!==p.dailyLockFrame||cue.active)throw Error('未解锁状态错误');
  p.setDailyChallengeUnlocked(true);if(!icon.active||!cue.active||icon.getComponent(c.Sprite).spriteFrame!==p.dailyChallengeFrame)throw Error('解锁后奖杯缺失');
  if(cue.getChildByName('Caption').getComponent(c.Label).string!=='为家乡争光')throw Error('短语缺失');
  const start=p.dailyEntryAge;for(let i=0;i<10;i++)p.tickDailyChallengeEntry(.05,false);
  if(p.dailyEntryAge<=start||Math.abs(icon.position.y-32)<.01)throw Error('提示未浮动');
  const age=p.dailyEntryAge,pos=icon.position.y;p.tickDailyChallengeEntry(.05,true);
  if(p.dailyEntryAge!==age||icon.position.y!==pos)throw Error('暂停仍播放动效');
  if(JSON.stringify(p.account.snapshot)!==before)throw Error('视图检查改变账号');p.showHome();
  return{ready:true,lockedIcon:true,unlockedTrophy:true,phrase:'为家乡争光',animated:true,pauseStops:true,accountUnchanged:true};
 }
 if(action==='open'){
  if(g.__entryPolish)return{stage:g.__entryPolish.stage};const a=g.__entryPolish={stage:'reading'};
  void(async()=>{try{const s=await p.daily.request({action:'daily-load'});if(s.active)throw Error('保留已有牌局，不执行旧局退出');a.before=JSON.stringify(s);a.stage='opening';await p.openDailyLobby();a.stage=p.dailyLobby?'loaded':'error';}catch(e){a.stage='error';a.error=e.message;}})();return{started:true};
 }
 if(action==='panel'){
  const a=g.__entryPolish;if(a?.stage==='error')throw Error(a.error??'大厅未打开');if(a?.stage!=='loaded')return{ready:false,stage:a?.stage};
  const page=p.dailyLobby,panel=page.design.getChildByName('DailyRegionProgressPanel');if(!panel?.getComponent(c.Graphics))throw Error('缺进度底框');
  const size=panel.getComponent(c.UITransform);if(size.width!==840||size.height!==100)throw Error('面板尺寸错误');
  if(page.progressText.node.parent!==panel||page.progressStats.node.parent!==panel||page.progressHint.node.parent!==panel)throw Error('文本不在底框内');
  for(const text of[page.progressText,page.progressStats,page.progressHint]){const ui=text.node.getComponent(c.UITransform);if(Math.abs(text.node.position.y)+ui.height/2>50)throw Error('提示文本越框');}
  if(!page.progressText.string.includes('累计通关')||!page.progressHint.string.includes('跨天累计'))throw Error('长期进度文案不清晰');
  page.setEntryState(0,0,true);if(page.progressHint.node.active||!page.entryStatus.node.active)throw Error('准备时重叠提示');page.setEntryState(0,0,false);
  return{ready:true,caption:page.progressText.string,stats:page.progressStats.string,hint:page.progressHint.string,framed:true,threeRows:true,busyNoOverlap:true};
 }
 if(action==='finish'){
  const a=g.__entryPolish,s=p.daily.state;if(JSON.stringify(s)!==a.before)throw Error('本轮改变地区/次数/进度');p.showHome();delete g.__entryPolish;return{restoredHome:true,loadedStateUnchanged:true};
 }
};
const action=process.argv[2]??'home';const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(action)+');}'],{encoding:'utf8',timeout:45000});fs.mkdirSync(out,{recursive:true});fs.writeFileSync(out+'/'+action+'-raw.json',r.stdout??'');if(r.status!==0)throw Error(r.stderr+r.stdout);const j=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));console.log(JSON.stringify(j.result.result));

/** 真实微信地图组件上的22/23边界；仅内存进度样例，不向云端增加胜场或切玩家地区。 */
import fs from'node:fs';import{spawnSync}from'node:child_process';
const project=process.argv[3]??'/Users/liang/Projects/Majing/temp/scatter-review-20261213/wechat-project',out='temp/daily-progress-20261213';
const runtime=async function(action){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),boot=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages),fp=boot?.functionalPages;
 if(!fp?.home)return{ready:false};
 if(action==='init'){
  if(g.__regionUiProbe)return{stage:g.__regionUiProbe.stage};const {DailyChallengeLobby}=await g.System.import('chunks:///_virtual/DailyChallengeLobby.ts');
  const real=g.__dailyProgressAudit?.before;if(!real?.regionProgress)throw Error('真实存档迁移尚未验证');
  const state=JSON.parse(JSON.stringify(real));state.region='gansu';state.wins=22;state.titleLevel=7;state.regionProgress={gansu:{wins:22,completedAt:null}};state.completedRegions=[];state.active=null;
  const probe=g.__regionUiProbe={stage:'loading',state,real:JSON.stringify(real),confirmations:0};fp.showHome();
  const page=new DailyChallengeLobby(fp.safe,fp.scope,{regionId:'gansu',titleLevel:7,progress:state,onBack(){},toast(){},onChallenge(){},onConfirmRegion:async id=>{probe.confirmations++;state.region=id;state.regionProgress[id]??={wins:0,completedAt:null};page.setProgress(state);}});probe.page=page;
  void page.load().then(()=>probe.stage='loaded',e=>{probe.stage='error';probe.error=e.message;});return{started:true};
 }
 const p=g.__regionUiProbe;if(!p)throw Error('无隔离页面');if(p.stage==='error')throw Error(p.error);if(p.stage!=='loaded')return{ready:false,stage:p.stage};const page=p.page;
 if(action==='boundary'){
  page.map.selectRegion('sichuan');if(page.selected!=='gansu'||page.dialog)throw Error('22次未锁区');
  p.state.wins=23;p.state.regionProgress.gansu={wins:23,completedAt:Date.now()};p.state.completedRegions=['gansu'];page.setProgress(p.state);page.map.selectRegion('sichuan');
  if(page.selected!=='sichuan'||!page.dialog)throw Error('23次没有开放确认');
  const button=page.dialog.getChildByPath('Panel/Button_确认选择');button.emit(c.Node.EventType.TOUCH_END,{propagationStopped:false});return{lockedAt22:true,confirmationAt23:true,submitted:true};
 }
 if(action==='selected'){
  if(page.locked!=='sichuan'||p.confirmations!==1||page.dialog||p.state.titleLevel!==7||!p.state.completedRegions.includes('gansu'))throw Error('换区未保持等级/收藏或未关闭弹框');
  page.map.selectRegion('hunan');if(page.selected!=='sichuan')throw Error('新地区零进度却允许换区');return{switched:true,newRegionLocked:true,levelPreserved:true,completedPreserved:true,caption:page.progressText.string};
 }
 if(action==='restore'){
  page.dispose();delete g.__regionUiProbe;fp.showHome();await fp.refreshDailyTitle(true);return{restored:true,noCloudFixtureWrites:true};
 }
};
const action=process.argv[2]??'init';const r=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source','async function(){return ('+runtime.toString()+')('+JSON.stringify(action)+');}'],{encoding:'utf8',timeout:45000});fs.mkdirSync(out,{recursive:true});fs.writeFileSync(out+'/ui-'+action+'.json',r.stdout??'');if(r.status!==0)throw Error(r.stderr+r.stdout);const j=JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));console.log(JSON.stringify(j.result.result));

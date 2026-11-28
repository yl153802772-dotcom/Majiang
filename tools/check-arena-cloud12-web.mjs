/** 擂台真实鼠标回归；9339专用Chrome、8880本机包，钱包夹具只写隔离测试key。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=path.join(root,'docs/reports/arena-cloud12');fs.mkdirSync(dir,{recursive:true});
const pages=await(await fetch('http://127.0.0.1:9339/json/list')).json(),ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let id=0;const requests=new Map(),errors=[],warnings=[],report=[];
// Node内置WebSocket在长时间等待渲染线程时可能不保活；显式保活并记录每个完成项。
const keepAlive=setInterval(()=>{},1000);
report.push=function(...items){const n=Array.prototype.push.apply(this,items);fs.writeFileSync(path.join(dir,'web-progress.json'),JSON.stringify({report:this,errors,warnings},null,2));for(const item of items)console.log('PASS',item.case);return n;};
ws.onclose=()=>{for(const p of requests.values())p.reject(Error('CDP socket closed'));requests.clear();};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=requests.get(m.id);requests.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}
 if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);
 if(m.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(m.params.type))(m.params.type==='error'?errors:warnings).push(m.params.args.map(a=>a.value??a.description));};
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;requests.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const get=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(e){for(let n=0;n<1000;n++){if(await get(e))return;await sleep(200);}throw Error('timeout '+e);}
async function click(x,y){for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});}
const exists=n=>`cc.director.getScene().getComponentsInChildren(cc.Button).some(b=>b.node.name===${JSON.stringify(n)}&&b.node.activeInHierarchy)`;
async function button(n){const p=await get(`(()=>{const n=cc.director.getScene().getComponentsInChildren(cc.Button).find(b=>b.node.name===${JSON.stringify(n)}&&b.node.activeInHierarchy).node;const p=n.worldPosition;return{x:innerWidth/2+p.x*cc.view.getScaleX(),y:innerHeight/2-p.y*cc.view.getScaleY()};})()`);
 // 显式诊断工具条覆盖底部控件中线；点同一按钮的下半部，保持真实鼠标输入。
 if(p.y>730&&p.y<760)p.y+=28;await click(p.x,p.y);}

const bootstrap="cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.session&&c.functionalPages)";
async function image(name){const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(r.data,'base64'));}
try{
 await send('Runtime.discardConsoleEntries');await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:470,height:836,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://127.0.0.1:8880/?r01diag=1&arenaTest=1&reviveTest=ad-completed&ui=arena-cloud12'});await sleep(300);
 await wait(`typeof cc!=='undefined'&&!!cc.director.getScene()&&!!globalThis.__R0__&&${exists('Btn_arena')}`);
 await get("cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.node.name==='R03DebugControls').node.active=false");
 assert.equal(await get(bootstrap+'.functionalPages.cloudArena===null'),true);
 await button('Btn_arena');await wait(exists('Hit_start_button'));await button('Hit_ranking_entry');await sleep(500);
 assert.ok(await get("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.activeInHierarchy&&l.string.includes('本周暂无已验证成绩'))"));await image('empty-week');report.push({case:'web-does-not-forge-cloud-score-empty-week-ui'});
 const board={serverTime:1795766400000,period:{id:'2026-11-23',startsAt:1795363200000,endsAt:1795968000000},lifetimePoints:769,entries:[{rank:1,name:'云端样本甲',score:391,self:true},{rank:2,name:'云端样本乙',score:378}],self:{rank:1,name:'我',score:391,self:true}};
 await get(bootstrap+'.functionalPages.cloudBoard='+JSON.stringify(board));await sleep(300);
 const texts=await get("cc.director.getScene().getComponentsInChildren(cc.Label).filter(l=>l.node.activeInHierarchy).map(l=>l.string)");assert.ok(texts.includes('云端样本甲'));assert.ok(texts.includes('云端样本乙'));assert.ok(texts.includes('391'));assert.ok(texts.includes('378'));
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.node.name==='RankingStatus'&&c.node.activeInHierarchy)"),false);await image('weekly-board-fixture');report.push({case:'cloud-format-fixture-renders-public-week-rows-and-own-rank-hides-empty-status'});
 const paged={...board,entries:Array.from({length:50},(_,i)=>({rank:i+1,name:'周榜玩家'+(i+1),score:1000-i,self:i===1})),self:{rank:2,name:'我',score:999,self:true}};
 await get(bootstrap+'.functionalPages.cloudBoard='+JSON.stringify(paged));await sleep(300);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Label).find(l=>l.node.name==='RankPageNumber'&&l.node.activeInHierarchy).string"),'1 / 8');
 await button('RankNext');await sleep(200);
 assert.ok(await get("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.activeInHierarchy&&l.string==='周榜玩家8')"));
 assert.ok(await get("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.activeInHierarchy&&l.node.name==='CloudRank_1'&&l.string==='8')"));
 for(let n=0;n<6;n++){await button('RankNext');await sleep(70);}
 assert.ok(await get("cc.director.getScene().getComponentsInChildren(cc.Label).some(l=>l.node.activeInHierarchy&&l.string==='周榜玩家50')"));
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Label).find(l=>l.node.name==='RankPageNumber'&&l.node.activeInHierarchy).string"),'8 / 8');
 assert.equal(await get("(()=>{const p=cc.director.getScene().getComponentsInChildren(cc.Component).find(c=>c.node.name==='ArenaRankingPage');return p.node.getChildByPath('Content/row_1').getComponent(cc.Sprite).spriteFrame===p.node.getChildByPath('Content/row_4').getComponent(cc.Sprite).spriteFrame;})()"),true); await image('page8-rank50');await button('RankPrevious');await sleep(100);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Label).find(l=>l.node.name==='RankPageNumber'&&l.node.activeInHierarchy).string"),'7 / 8');
 report.push({case:'all50-rows-paginate-in-seven-row-design-own-rank-retained-real-clicks'});
 await button('Hit_close');await wait(exists('Hit_start_button'));
 await get(bootstrap+'.functionalPages.cloudArena={board:async()=>('+JSON.stringify(board)+'),flush:async()=>[]}');
 await get(bootstrap+'.functionalPages.cloudBoard='+JSON.stringify(board));await sleep(300);
 assert.equal(await get("cc.director.getScene().getComponentsInChildren(cc.Label).find(l=>l.node.name==='total_points'&&l.node.activeInHierarchy).string"),'769');
 await image('verified-lifetime-on-lobby');report.push({case:'wechat-mode-lobby-uses-server-verified-total-not-local-account'});
 assert.equal(errors.length,0);fs.writeFileSync(path.join(dir,'web-result.json'),JSON.stringify({report,errors,warnings,note:'UI fixture only, not a real cloud result'},null,2));console.log(JSON.stringify({checks:report.length,errors:errors.length,warnings:warnings.length}));
}finally{ws.close();clearInterval(keepAlive);}

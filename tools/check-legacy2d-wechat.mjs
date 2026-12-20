/** 真实凑副/底槽绑定与38张UI贴图；仅改只读表现夹具，最后恢复，不改会话或云数据。 */
import fs from'node:fs';import{spawnSync}from'node:child_process';
const project='/Users/liang/Projects/Majing/temp/legacy2d-20261212/wechat-project',out='temp/legacy2d-20261212';
const source=async function(){
 const g=GameGlobal.__gameContextWindow,c=await g.System.import('cc'),mod=n=>g.System.import('chunks:///_virtual/'+n+'.ts'),b=c.director.getScene()?.getComponentsInChildren(c.Component).find(x=>x.session&&x.functionalPages);
 if(!b?.driving||!b.functionalPages.home)return{ready:false};const fp=b.functionalPages;fp.showHome();await fp.host.start();const v=b.skyView,s=b.session.getSnapshot(),before=JSON.stringify(s),{ALL_CARDS,cardKey}=await mod('CardTypes'),{MAHJONG_ALL_RECTS}=await mod('MahjongVisualLayout'),{matchSingleWithPair}=await mod('CombinationResolver');
 if(b.boardArt.uiStyle!=='legacy38'||v.faces.delivered42)throw Error('未使用原2D牌面');
 let faces=0;for(const card of ALL_CARDS){const f=v.faces.get(cardKey(card)),r=MAHJONG_ALL_RECTS[cardKey(card)];if(f.rect.x!==r.x||f.rect.y!==r.y||f.rect.width!==256||f.rect.height!==352||f.texture.width!==2048||f.texture.height!==2304)throw Error('原版牌字错绑 '+cardKey(card));faces++;}
 const all=v.melds.flatMap(p=>p.tiles).concat(v.blocks.flatMap(p=>p.tiles));if(new Set(all.map(t=>t.face)).size!==all.length)throw Error('牌面组件引用重复');
 let shown=0;
 try{
  const groups=[[5,6,7],[6,7,8],[7,8,9]],card=n=>({suit:'tiao',rank:n}),melds=groups.map((ns,i)=>({meldId:'isolated-'+i,kind:'chi',blockIds:['test-a','test-b'],cards:ns.map(card)}));
  v.renderMeld({...s,melds});for(let i=0;i<3;i++)for(let n=0;n<3;n++){if(v.melds[i].tiles[n].face.spriteFrame!==v.faces.get('tiao:'+groups[i][n]))throw Error('凑副显示不等于真实牌值');shown++;}
  for(let rank=1;rank<=9;rank++){v.renderBuffer({...s,buffer:[{blockId:'test-ui',cards:[card(rank)],startSlot:0,slotCount:1}]});if(v.blocks[0].tiles[0].face.spriteFrame!==v.faces.get('tiao:'+rank))throw Error('底槽条牌错绑');shown++;}
  if(matchSingleWithPair(card(5),[card(7),card(9)])!==null)throw Error('579被吃');
  if(!matchSingleWithPair(card(6),[card(5),card(7)]))throw Error('567不能吃');
  return{ready:true,uiStyle:b.boardArt.uiStyle,faces,shown,componentReferencesUnique:true,invalid579Rejected:true,valid567Accepted:true,threeDimensionalGlyphStyle:b.boardArt.faceStyle,playerUnchanged:JSON.stringify(b.session.getSnapshot())===before};
 }finally{v.renderBuffer(s);v.renderMeld(s);fp.showHome();}
};
let result;for(let i=0;i<12;i++){
 const p=spawnSync('wechatide',['-c','Codex','automation_evaluate','--project',project,'--fn-source',source.toString()],{encoding:'utf8',timeout:45000});fs.writeFileSync(out+'/native-'+i+'.json',p.stdout??'');if(p.status!==0)throw Error(p.stderr+p.stdout);const j=JSON.parse(p.stdout.slice(p.stdout.indexOf('{')));if(!j.ok||!j.result?.success)throw Error(JSON.stringify(j));result=j.result.result;if(result.ready)break;
}if(!result?.ready)throw Error('Main未就绪');fs.writeFileSync(out+'/native-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));

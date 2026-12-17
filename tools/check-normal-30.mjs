/** 普通关30局确定性整局回归：牌面资源、桌面布局、容量和实际会话消除均逐局核对。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {loadTypeScript} from './typescript.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,file);
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
const {validateLevel}=require('../assets/Game/Domain/LevelValidator.ts');
const {isCard,cardKey}=require('../assets/Game/Domain/CardTypes.ts');
const {MAHJONG_ALL_RECTS}=require('../assets/Game/Presentation/Table3D/MahjongVisualLayout.ts');
const {bodyPolygons,PILE_PLAY_AREA}=require('../assets/Game/Domain/MahjongGeometry.ts');
const names={wan:'characters',tong:'dots',tiao:'bamboo'};
const report=[];
function verifyBoard(snapshot,expectedTiles,round){
 assert.equal(snapshot.audit.totalTileCount,expectedTiles,`${round}: tile inventory changed`);
 assert.equal(snapshot.mode,'normal',`${round}: mode changed`);
 assert.equal(snapshot.arenaScore,null,`${round}: arena score leaked`);
 assert.ok(snapshot.occupiedSlots<=snapshot.bufferCapacity,`${round}: buffer overflow`);
 const boardIds=new Set(),slots=new Set();
 for(const block of snapshot.board){
  assert.ok(!boardIds.has(block.definition.id),`${round}: duplicate board block`);boardIds.add(block.definition.id);
  assert.ok(block.definition.cards.length===1||block.definition.cards.length===2,`${round}: blank/oversized block`);
  for(const card of block.definition.cards){
   assert.ok(isCard(card),`${round}: invalid face`);
   const prefab=names[card.suit]?names[card.suit]+'_'+card.rank:'white';
   assert.ok(fs.existsSync(path.join(root,'assets/GameArt3D/MahjongV2/prefabs',prefab+'.prefab')),`${round}: missing tile model ${cardKey(card)}`);
   assert.ok(MAHJONG_ALL_RECTS[cardKey(card)],`${round}: missing shared glyph ${cardKey(card)}`);
  }
  const pose=block.placement.pile;
  assert.ok(pose&&[pose.x,pose.y,pose.depth,pose.angle,pose.tilt].every(Number.isFinite),`${round}: invalid table pose`);
  for(const point of bodyPolygons(pose,block.definition.cards.length).flat())assert.ok(
   point.x>=PILE_PLAY_AREA.left-.01&&point.x<=PILE_PLAY_AREA.right+.01&&point.y>=PILE_PLAY_AREA.top-.01&&point.y<=PILE_PLAY_AREA.bottom+.01,`${round}: tile hull outside table`);
  assert.ok(block.concealed===undefined||block.concealed==='back'||block.concealed==='edge',`${round}: invalid concealment`);
 }
 for(const block of snapshot.buffer){
  assert.equal(block.slotCount,block.cards.length,`${round}: joined tile slot mismatch`);
  for(let i=block.startSlot;i<block.startSlot+block.slotCount;i++){
   assert.ok(i>=0&&i<snapshot.bufferCapacity&&!slots.has(i),`${round}: overlapping buffer slot`);slots.add(i);
  }
 }
 assert.equal(slots.size,snapshot.occupiedSlots,`${round}: buffer occupancy mismatch`);
 assert.equal(snapshot.audit.blocks.filter(b=>b.location==='board').length,snapshot.board.length,`${round}: board/audit mismatch`);
}
for(let level=1;level<=30;level++){
 const seed=20261204+level*7919,generated=generateLevel(level,seed),issues=validateLevel(generated.level);
 assert.deepEqual(issues,[],`level ${level}: invalid generated table`);
 const session=new GameSession({level:generated.level,nextSessionId:()=>`normal-30-${level}`});
 const initial=session.getSnapshot(),tiles=generated.level.blocks.reduce((n,b)=>n+b.cards.length,0);
 verifyBoard(initial,tiles,level);
 assert.ok(initial.board.some(b=>b.selectable),`level ${level}: no opening tile`);
 let moves=0,maxSlots=0;
 for(const blockId of generated.route){
  if(session.getSnapshot().phase==='Won')break;
  const result=session.dispatch({kind:'select',sessionId:session.getSnapshot().sessionId,blockId});
  assert.equal(result.accepted,true,`level ${level}, move ${moves+1}, ${blockId}: ${result.reason}`);
  moves++;maxSlots=Math.max(maxSlots,result.snapshot.occupiedSlots);
  assert.notEqual(result.snapshot.phase,'Lost',`level ${level}: certified route lost`);
  verifyBoard(result.snapshot,tiles,level);
 }
 const ended=session.getSnapshot();
 assert.equal(ended.phase,'Won',`level ${level}: not fully cleared`);
 assert.equal(ended.board.length,0,`level ${level}: board residue`);
 assert.equal(ended.buffer.length,0,`level ${level}: buffer residue`);
 assert.equal(ended.terminal?.reason,'board-and-buffer-cleared',`level ${level}: wrong terminal reason`);
 report.push({level,seed,tiles,blocks:initial.board.length,concealed:initial.board.filter(b=>b.concealed).length,moves,maxSlots,passed:true});
 session.dispose();
 console.log(`PASS 普通第${level}关 ${tiles}张 / ${moves}步 / 峰值${maxSlots}格`);
}
const target=process.argv[2]?path.resolve(process.argv[2]):path.join(root,'docs/reports/normal-30-20261204.json');
fs.mkdirSync(path.dirname(target),{recursive:true});
fs.writeFileSync(target,JSON.stringify({rounds:report.length,rendering:'static asset and pose checks; Cocos visual verification separate',report},null,2)+'\n');
console.log(JSON.stringify({rounds:report.length,tiles:report.reduce((n,r)=>n+r.tiles,0),report:target}));

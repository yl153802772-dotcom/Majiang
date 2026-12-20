/** 磁铁真实事务回归：全桌搜索、容量、配方、槽序和表现读取共同验证。 */
import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{GameSession}=require('../assets/Game/Application/GameSession.ts'),{LEVEL_888}=require('../assets/Game/Config/Level888.ts');
const{assertPositionInvariants}=require('../assets/Game/Domain/GameState.ts');
const{MahjongSettlement,selectedBuffer}=require('../assets/Game/Presentation/UI/MahjongSettlement.ts');
const{replay}=require('../assets/Game/Application/GameReplay.ts');
let serial=0,count=0;
function level(target,concealed='back') {const l=structuredClone(LEVEL_888);l.ensureSolvableAfterWin=false;l.concealedBlocks=target?{[target]:concealed}:{};l.placements=l.placements.map(p=>{const{pile,...logical}=p;return{...logical,blockedBy:[],coveredBy:p.blockId===target?['B32']:[]};});return l;}
const make=l=>new GameSession({level:l,nextSessionId:()=>`magnet-${++serial}`});
const cmd=(s,kind,more={})=>s.dispatch({kind,sessionId:s.getSnapshot().sessionId,...more});
const select=(s,id)=>assert.equal(cmd(s,'select',{blockId:id}).accepted,true,id);
const magnet=s=>cmd(s,'use-tool',{tool:'magnet'});
function check(s){assertSafePosition(s.position);assert.equal(s.getSnapshot().audit.totalTileCount,48);}
function test(name,run){run();count++;console.log('PASS '+name);}
for(const mark of ['back','edge'])test(`被压住且${mark}的碰牌整块能抽取，手动仍受遮挡限制`,()=>{
 const s=make(level('B02',mark));select(s,'B01');const before=s.getSnapshot();assert.equal(cmd(s,'select',{blockId:'B02'}).reason,'blocked');assert.deepEqual(s.getSnapshot(),before);
 const r=magnet(s);assert.equal(r.accepted,true);assert.ok(r.events.some(e=>e.kind==='block-selected'&&e.payload.blockId==='B02'));assert.equal(r.snapshot.melds[0].kind,'peng');assert.equal(r.snapshot.buffer.length,0);check(s);
});
test('隔位磁铁吃牌从底槽末尾入槽，飞入和分拍槽序一致',()=>{
 const s=make(level('B12'));for(const id of ['B11','B09','B10'])select(s,id);const before=s.getSnapshot();
 const r=magnet(s);assert.equal(r.accepted,true);assert.equal(r.snapshot.melds[0].kind,'chi');assert.deepEqual(r.snapshot.buffer.map(b=>b.blockId),['B09','B10']);
 const b=selectedBuffer(before,r);assert.deepEqual(b.map(x=>x.blockId),['B11','B09','B10','B12']);assert.deepEqual(b.map(x=>x.startSlot),[0,1,2,3]);
 const job=new MahjongSettlement(before,r);assert.deepEqual(job.cardsForEffect('B12'),before.board.find(b=>b.definition.id==='B12').definition.cards);job.stage='buffer';assert.deepEqual(job.bufferForDisplay,b);
 assert.deepEqual(r.snapshot.board,before.board.filter(b=>b.definition.id!=='B12'));check(s);
});
test('手动选23万、两张5筒、1万可以隔位吃，保留5筒及顺序', () => {
    for (const [held, incoming] of [['B28', 'B27'], ['B27', 'B28']]) {
        const s = make(level());
        for (const id of [held, 'B09', 'B10']) select(s, id);
        const before = s.getSnapshot();
        assert.deepEqual(before.buffer.map(entry => entry.blockId), [held, 'B09', 'B10']);
        const result = cmd(s, 'select', { blockId: incoming });
        assert.ok(result.accepted);
        const [meld] = result.snapshot.melds;
        assert.equal(meld.kind, 'chi');
        assert.deepEqual(meld.blockIds, [held, incoming]);
        assert.deepEqual(meld.cards, [1, 2, 3].map(rank => ({ suit: 'wan', rank })));
        assert.deepEqual(result.snapshot.buffer.map(entry => entry.blockId), ['B09', 'B10']);
        assert.deepEqual(selectedBuffer(before, result).map(entry => entry.blockId), [held, 'B09', 'B10', incoming]);
        assert.equal(result.events.filter(event => event.kind === 'combination-resolved').length, 1);
        check(s);
        s.dispose();
    }
});
test('隔位吃仍要先放得下整块，解锁容量后才可消除', () => {
    const s = make(level());
    for (const id of ['B27', 'B07', 'B09', 'B03']) select(s, id);
    const before = s.getSnapshot();
    assert.equal(before.occupiedSlots, 5);
    const blocked = cmd(s, 'select', { blockId: 'B28' });
    assert.equal(blocked.reason, 'insufficient-space');
    assert.equal(s.getSnapshot(), before);
    assert.ok(cmd(s, 'expand-buffer', { expectedCapacity: 6 }).accepted);
    const result = cmd(s, 'select', { blockId: 'B28' });
    assert.ok(result.accepted);
    assert.equal(result.snapshot.melds[0].kind, 'chi');
    assert.deepEqual(result.snapshot.buffer.map(entry => entry.blockId), ['B07', 'B09', 'B03']);
    s.dispose();
});
test('杠从深层抽整块，不拆联牌',()=>{const s=make(level('B08'));select(s,'B07');const r=magnet(s);assert.equal(r.accepted,true);assert.equal(r.snapshot.melds[0].kind,'kong');assert.equal(r.snapshot.melds[0].cards.length,4);assert.equal(r.snapshot.buffer.length,0);check(s);});
test('剩一格但目标是双块，明确空间不足并原子拒绝；解锁后可用',()=>{
 const s=make(level('B02'));for(const id of ['B01','B03','B05','B07'])select(s,id);const before=s.getSnapshot();assert.equal(before.occupiedSlots,5);assert.equal(magnet(s).reason,'insufficient-space');assert.deepEqual(s.getSnapshot(),before);
 assert.equal(cmd(s,'expand-buffer',{expectedCapacity:6}).accepted,true);assert.equal(magnet(s).accepted,true);check(s);
});
test('普通空槽提示先手动选牌，拒绝不修改局状态',()=>{const s=make(level());const before=s.getSnapshot();assert.equal(magnet(s).reason,'empty-magnet-buffer');assert.deepEqual(s.getSnapshot(),before);});
test('听牌优先补齐已持有单牌，不先吸另一块独立对子',()=>{
 const s=make(level('B10'));for(const id of ['B01','B02','B03','B04','B05','B06','B11','B12'])select(s,id);assert.equal(s.getSnapshot().phase,'Tenpai');select(s,'B09');
 const r=magnet(s);assert.equal(r.accepted,true);assert.ok(r.events.some(e=>e.kind==='block-selected'&&e.payload.blockId==='B10'));assert.ok(r.events.some(e=>e.kind==='ultimate-resolved'));assert.equal(r.snapshot.buffer.length,0);check(s);
});
test('听牌空槽也先手动选牌，拒绝不改变状态',()=>{
 const s=make(level('B07'));for(const id of ['B01','B02','B03','B04','B05','B06','B11','B12'])select(s,id);assert.equal(s.getSnapshot().phase,'Tenpai');const before=s.getSnapshot();assert.equal(magnet(s).reason,'empty-magnet-buffer');assert.deepEqual(s.getSnapshot(),before);check(s);
});
test('真实无配牌不造牌、不改牌、不增revision',()=>{const s=make(level());select(s,'B09');const before=s.getSnapshot();assert.equal(magnet(s).reason,'no-magnet-match');assert.deepEqual(s.getSnapshot(),before);});
test('相邻同牌优先权保留：底槽5、6、2、2优先找2',()=>{
 const s=make(level('B03'));for(const id of ['B09','B11','B04'])select(s,id);
 const r=magnet(s);assert.equal(r.accepted,true);assert.ok(r.events.some(e=>e.kind==='block-selected'&&e.payload.blockId==='B03'));check(s);
});
test('use-tool回放可重复抽取被遮挡的牌并隔位吃牌',()=>{
 const l=level('B12'),s=make(l);for(const id of ['B11','B09','B10'])select(s,id);const r=magnet(s);assert.equal(r.accepted,true);
 const commands=['B11','B09','B10'].map(blockId=>({kind:'select',sessionId:'replay-1',blockId}));commands.push({kind:'use-tool',sessionId:'replay-1',tool:'magnet'});
 const replayed=replay(l,{levelId:l.id,contentVersion:l.contentVersion,commands});assert.equal(replayed.final.melds[0].kind,'chi');assert.deepEqual(replayed.final.buffer.map(b=>b.blockId),['B09','B10']);
});
test('8种子真实180张对局：独立牌型核对所有剩余牌，有可入槽搭配就必须成功',()=>{
 const{generateArenaLevel}=require('../assets/Game/Config/ArenaConfig.ts');let tested=0,matched=0,deferredPairs=0;
 const same=(a,b)=>a.suit===b.suit&&a.rank===b.rank;
 function compatible(a,b,phase){
  if(a.length===1&&b.length===1)return phase==='Tenpai'&&same(a[0],b[0]);
  if(a.length===2&&b.length===2)return a.concat(b).every(c=>same(c,a[0]));
  const all=a.concat(b);if(all.every(c=>same(c,all[0])))return true;
  const ranks=all.map(c=>c.rank).sort((a,b)=>a-b);
  return all.every(c=>c.suit===all[0].suit)&&ranks[1]===ranks[0]+1&&ranks[2]===ranks[1]+1;
 }
 for(let seed=1;seed<=8;seed++){
  const s=make(generateArenaLevel(seed,'magnet-oracle').level);let rng=seed;
  for(let step=0;step<32&&!s.getSnapshot().terminal;step++){
   let before=s.getSnapshot();const moves=before.board.filter(b=>b.selectable&&before.occupiedSlots+b.definition.cards.length<=before.bufferCapacity);
   if(!moves.length)break;rng=(Math.imul(rng,1664525)+1013904223)>>>0;select(s,moves[rng%moves.length].definition.id);before=s.getSnapshot();if(before.terminal)break;
   const candidates=before.board.filter(b=>before.occupiedSlots+b.definition.cards.length<=before.bufferCapacity&&
    (before.phase==='Tenpai'&&b.definition.kind==='identicalPair'||before.buffer.some(a=>compatible(a.cards,b.definition.cards,before.phase))));
   const expected=before.buffer.length>0&&candidates.length>0,result=magnet(s);tested++;
   const meldCandidates=candidates.filter(b=>before.buffer.some(a=>a.cards.length+b.definition.cards.length>=3&&compatible(a.cards,b.definition.cards,before.phase)));
   if(expected&&!result.accepted){
    // 新规则允许暂缓有牌面对子、但未证明余牌安全的胡牌；正常吃碰杠仍必须成功，不能笼统放宽。
    assert.equal(meldCandidates.length,0,JSON.stringify({seed,step,buffer:before.buffer,missedMelds:meldCandidates.map(b=>b.definition)}));
    assert.equal(result.reason,'no-magnet-match');assert.deepEqual(s.getSnapshot(),before);deferredPairs++;
   }else{
    assert.equal(result.accepted,expected,JSON.stringify({seed,step,buffer:before.buffer,candidates:candidates.map(b=>b.definition.id),result:result.reason}));
    if(expected){matched++;const id=result.events.find(e=>e.kind==='block-selected').payload.blockId;assert.ok(candidates.some(b=>b.definition.id===id));assertSafePosition(s.position);
     if(!meldCandidates.length)assert.ok(result.events.some(e=>e.kind==='ultimate-resolved'),'仅为将牌的磁铁成功必须真正安全胡牌');
    }else assert.deepEqual(s.getSnapshot(),before);
   }
  }
 }
 assert.ok(tested>=20);assert.ok(matched>=10);console.log(JSON.stringify({oracleStates:tested,matchedStates:matched,deferredPairs,seeds:8}));
});
console.log(`Magnet ${count} groups passed`);

function assertSafePosition(position) {
    return assertPositionInvariants(position, position.inventory ? require('../assets/Game/Domain/EndgamePlanner.ts').isSafeWinningPair : undefined);
}

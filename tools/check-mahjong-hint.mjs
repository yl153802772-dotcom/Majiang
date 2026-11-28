/** 提示选取独立验证：不把“亮了”作为可消除证明，不改正式规则。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {chooseMahjongHint,mahjongHintOpacity}=require('../assets/Game/Presentation/Table3D/MahjongHint.ts');
const card=(rank,suit='wan')=>({suit,rank});
const block=(id,cards,extra={})=>({definition:{id,groupId:'G01',kind:cards.length===1?'single':'identicalPair',cards},selectable:true,highlight:cards.length===1?'normal':'winning-pair',placement:{x:0,y:0,layer:1},...extra});
const snap=(board,buffer=[],extra={})=>({sessionId:'hint-test',phase:'Tenpai',terminal:null,board,buffer,...extra});
const a=block('B01',[card(1),card(1)]),b=block('B02',[card(2),card(2)]),c=block('B03',[card(3),card(3)]);
assert.deepEqual(chooseMahjongHint(snap([a,b,c])),['B01']);
assert.deepEqual(chooseMahjongHint(snap([c,b,a]),['B02']),['B02']);
assert.deepEqual(chooseMahjongHint(snap([a,b,c]),['gone']),['B01']);
assert.deepEqual(chooseMahjongHint(snap([a,b,c],[],{phase:'Collecting'})),[]);
assert.deepEqual(chooseMahjongHint(snap([a,b,c],[],{terminal:{reason:'timeout'}})),[]);
console.log('PASS one joined pair, stable identity, invalidation and phase/terminal cleanup');
const singles=[block('B04',[card(4)]),block('B05',[card(4)]),block('B06',[card(5)]),block('B07',[card(5)])];
assert.deepEqual(chooseMahjongHint(snap(singles)),['B04','B05']);
assert.deepEqual(chooseMahjongHint(snap([block('B08',[card(4,'tong')]),singles[0]])),[]);
assert.deepEqual(chooseMahjongHint(snap([a,...singles],[{cards:[card(5)]}])),['B06']);
assert.deepEqual(chooseMahjongHint(snap([a,{...singles[2],concealed:'back'},singles[3]],[{cards:[card(5)]}])),['B07']);
assert.deepEqual(chooseMahjongHint(snap([{...a,concealed:'edge'},{...b,selectable:false},c])),['B03']);
console.log('PASS two matching singles, suit isolation, held single priority and blocked/concealed exclusion');
const input=snap([a,b,...singles]);const before=JSON.stringify(input);
chooseMahjongHint(input);assert.equal(JSON.stringify(input),before);
assert.equal(input.board.filter(b=>b.selectable).length,6);
console.log('PASS presentation only, no snapshot mutation or selection restriction');
assert.equal(mahjongHintOpacity(0),0);assert.ok(Math.abs(mahjongHintOpacity(.9)-.28)<1e-10);
for(let t=0;t<20;t+=.01)assert.ok(mahjongHintOpacity(t)>=0&&mahjongHintOpacity(t)<=.28);
for(const t of [1.8,2,2.5])assert.equal(mahjongHintOpacity(t),0);
assert.ok(Math.abs(mahjongHintOpacity(3.5)-.28)<1e-10);
console.log('PASS 28% maximum alpha, smooth breathe, 0.8s dark interval and repeated cycles');
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {GameSession}=require('../assets/Game/Application/GameSession.ts');
for(const [number,tiles] of [[1,14],[2,180]]){
    const g=generateLevel(number,17,number===1?undefined:{...DIFFICULTY_PROFILES[2],tiles});
    const s=new GameSession({level:g.level,nextSessionId:()=>`hint-formal-${tiles}`});let seen=0;
    for(const id of g.route){
        const before=s.getSnapshot(),unchanged=JSON.stringify(before),ids=chooseMahjongHint(before);
        assert.equal(JSON.stringify(before),unchanged);
        if(before.phase==='Tenpai'){
            seen++;assert.ok(ids.length<=2);
            assert.ok(ids.every(id=>before.board.some(b=>b.definition.id===id&&b.selectable&&!b.concealed)));
        }else assert.deepEqual(ids,[]);
        assert.equal(s.dispatch({kind:'select',sessionId:before.sessionId,blockId:id}).accepted,true);
    }
    assert.ok(seen>0);assert.equal(s.getSnapshot().phase,'Won');assert.deepEqual(chooseMahjongHint(s.getSnapshot()),[]);
    console.log(`PASS formal ${tiles}-tile session reaches Won with hints purely observational`);
}

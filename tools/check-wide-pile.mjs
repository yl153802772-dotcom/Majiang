/** 布局回归。牌池摘要取自调整左右边界前的相同25局，包含牌块、分组和暗牌。 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText,f);
const {generateLevel}=require('../assets/Game/Config/GeneratedLevel.ts');
const {DIFFICULTY_PROFILES}=require('../assets/Game/Config/DifficultyProfiles.ts');
const {bodyPolygons,PILE_PLAY_AREA}=require('../assets/Game/Domain/MahjongGeometry.ts');
const sha=createHash('sha256');
let samples=0;
for(const tiles of [108,132,180,190,324]) for(const seed of [7,31,55,87,109]){
    const profile={...DIFFICULTY_PROFILES[2],tiles};
    const {level}=generateLevel(2,seed,profile,tiles===190?'daily':undefined);
    sha.update(JSON.stringify([level.blocks,level.groups,level.concealedBlocks]));
    const byId=new Map(level.blocks.map(b=>[b.id,b]));
    let top=Infinity,bottom=-Infinity,left=Infinity,right=-Infinity;
    for(const {blockId,pile} of level.placements){
        assert.ok(Math.abs(pile.angle)<=34);
        const points=bodyPolygons(pile,byId.get(blockId).cards.length).flat();
        const x=points.map(p=>p.x),y=points.map(p=>p.y);
        const r=Math.max(...x),t=Math.min(...y),b=Math.max(...y);
        assert.ok(r<=642.01||b<=300.01||t>=723.99,'牌遮住道具栏 '+blockId);
        top=Math.min(top,t);bottom=Math.max(bottom,b);left=Math.min(left,...x);right=Math.max(right,r);
    }
    assert.ok(left>=-.01&&right<=720.01&&top>=111.99&&bottom<=1004.01);
    assert.ok(left<12&&right>700&&top<184&&bottom>978,'四周扩展区未充分使用');
    samples++;
}
assert.equal(sha.digest('hex'),'e825401c947b8ea3dcaade797edf40ca63cc1717fea698ffbbb08bafde3e5282');
console.log({samples,inventoryAndConcealedUnchanged:true,area:PILE_PLAY_AREA});

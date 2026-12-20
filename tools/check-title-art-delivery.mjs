/** 独立核对称号交付、游戏等级映射和旧牌面覆盖，不运行美术包内的生成工具。 */
import fs from'node:fs';import crypto from'node:crypto';import assert from'node:assert/strict';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const{ARENA_TITLE_STAGES,arenaTitleStage}=require('../assets/Game/Config/ArenaTitles.ts');
const{createCanvas,loadImage}=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js')('@napi-rs/canvas');
const dir='assets/UIRuntime/ArenaV1/TitleUI',data=JSON.parse(fs.readFileSync(dir+'/titles_ui.json')),manifest=JSON.parse(fs.readFileSync('UI/title_ui_delivery_v1/manifest.json')),out='temp/title-art-ui-20261211';fs.mkdirSync(out,{recursive:true});
for(const ext of['png','plist','json'])assert.equal(crypto.createHash('sha256').update(fs.readFileSync(dir+'/titles_ui.'+ext)).digest('hex'),manifest.files['runtime/titles_ui.'+ext].sha256);
assert.equal(data.regions.length,34);assert.equal(Object.keys(data.frames).length,74);assert.equal(data.daily.length,10);assert.equal(data.arena.length,8);
for(let i=0;i<8;i++){assert.equal(data.arena[i].name,ARENA_TITLE_STAGES[i].name);assert.equal(arenaTitleStage(ARENA_TITLE_STAGES[i].threshold).level,i+1);}
for(const kind of['arena','daily'])for(const title of data[kind]){assert.ok(data.frames[title.background]);assert.ok(data.frames[title.text]);}
assert.deepEqual(data.layouts.arena.layers.map(l=>l.slot),['background','titleText']);assert.deepEqual(data.layouts.daily.layers.map(l=>l.slot),['background','regionText','separator','titleText']);
assert.ok(!data.layouts.arena.layers.some(l=>l.frame==='arena_badge_base'));assert.ok(!data.layouts.daily.layers.some(l=>l.slot==='regionDecor'));
const atlas=await loadImage(dir+'/titles_ui.png'),old=await loadImage('assets/UIRuntime/ArenaV1/Textures/Calibrated/home/crest.png'),c=createCanvas(582,519),ctx=c.getContext('2d');ctx.drawImage(old,0,0);const oldData=ctx.getImageData(0,0,582,519).data,green=[];
for(let y=100;y<230;y++)for(let x=250;x<410;x++){const n=(y*582+x)*4;if(oldData[n+1]>oldData[n]*1.15&&oldData[n+1]>oldData[n+2]*1.1&&oldData[n+3]>200)green.push([x,y]);}assert.ok(green.length>100);
let samples=0;for(let level=1;level<=8;level++){ctx.clearRect(0,0,582,519);const r=data.frames['arena_grade_decor_'+String(level).padStart(2,'0')];ctx.drawImage(atlas,r.x,r.y,r.width,r.height,146,12.5,360,315);const rgba=ctx.getImageData(0,0,582,519).data;for(const[x,y]of green){assert.ok(rgba[(y*582+x)*4+3]>=254,'旧四条绿色牌面未被新徽章完整覆盖');samples++;}}
const result={runtimeSourceHashesMatch:true,frames:74,regions:34,dailyLevels:10,arenaLevels:8,mappedLevels:8,dailyCombinations:340,oldTileGlyphCoverageChecks:samples,layoutUsesFullCanvas:true,noDuplicateSpareLayers:true};fs.writeFileSync(out+'/delivery-check.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));

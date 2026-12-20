/** 原27牌字逐像素保留，追加11牌字；不把图集坐标校验当作实际玩法验收。 */
import assert from'node:assert/strict';import fs from'node:fs';import{createRequire}from'node:module';import{loadTypeScript}from'./typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {MAHJONG_ALL_RECTS}=require('../assets/Game/Presentation/Table3D/MahjongVisualLayout.ts'),{ALL_CARDS,cardKey}=require('../assets/Game/Domain/CardTypes.ts');
const {createCanvas,loadImage}=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js')('@napi-rs/canvas');
const root='assets/GameArt3D/MahjongV2/textures/atlases/',backup='UI/runtime-replaced/20261211-card02/';assert.deepEqual(fs.readFileSync(root+'glyphs_38.png'),fs.readFileSync(backup+'glyphs_38.png'));assert.deepEqual(fs.readFileSync(root+'glyphs_38.png.meta'),fs.readFileSync(backup+'glyphs_38.png.meta'));
const before=await loadImage(backup+'glyphs_alpha.png'),current=await loadImage(root+'glyphs_38.png');assert.equal(current.width,2048);assert.equal(current.height,2304);
function pixels(image,r){const c=createCanvas(r.w,r.h),g=c.getContext('2d');g.drawImage(image,r.x,r.y,r.w,r.h,0,0,r.w,r.h);return g.getImageData(0,0,r.w,r.h).data;}
let unchanged=0,newChars=0;for(const card of ALL_CARDS){const r=MAHJONG_ALL_RECTS[cardKey(card)];assert.ok(r&&r.x+r.w<=2048&&r.y+r.h<=2304);const data=pixels(current,r);assert.ok(data.some((v,i)=>i%4===3&&v>128),'空牌字 '+cardKey(card));if(['wan','tong','tiao'].includes(card.suit)){assert.deepEqual(data,pixels(before,r));unchanged++;}else newChars++;}
console.log(JSON.stringify({legacyNumberedFacesUnchanged:unchanged,addedSpecialFaces:newChars,restoredBackupExactly:true,width:current.width,height:current.height}));

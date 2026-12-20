/** 用源图透明边界测量实际留白，并验证plist重排后的UV，不改美术像素或玩法。 */
import fs from 'node:fs';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {loadTypeScript} from './typescript.mjs';
const require=createRequire(import.meta.url),{ts}=loadTypeScript();require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {createCanvas,loadImage}=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js')('@napi-rs/canvas');
const {MAHJONG_FX_LAYOUT:L,MAHJONG_FX_RECTS}=require('../assets/Game/Presentation/UI/MahjongFxAtlas.ts');
const {MAHJONG_CARD_ART_IDS:ids,MAHJONG_ART42_RECTS:rects,face42Geometry}=require('../assets/Game/Presentation/Table3D/MahjongFaceLayout.ts');
const out=process.argv[2]??'temp/fx-card-skin-20261211';fs.mkdirSync(out,{recursive:true});
const atlas=await loadImage('assets/GameArt3D/MahjongV2/textures/atlases/mahjong_faces.png'),fx=await loadImage('assets/UIRuntime/Fx/MahjongComboV1/Textures/combo_atlas_v6.png'),glow=MAHJONG_FX_RECTS.find(r=>r.name==='tile_glow');
const pixels=(img,r)=>{const c=createCanvas(r.w,r.h),g=c.getContext('2d');g.drawImage(img,r.x,r.y,r.w,r.h,0,0,r.w,r.h);return g.getImageData(0,0,r.w,r.h).data;};
const [cw,ch]=L.tile.size;assert.ok(Math.abs(cw-108*1.1)<1e-6&&Math.abs(ch-135*1.1)<1e-6);
let lo=Infinity,hi=-Infinity;
for(const r of Object.values(rects)){const data=pixels(atlas,r),xs=[];for(let y=0;y<160;y++)for(let x=0;x<128;x++)if(data[(y*128+x)*4+3]>=128)xs.push(x);
 const visibleWidth=(Math.max(...xs)-Math.min(...xs)+1)*cw/128,gap=L.tile.step-visibleWidth;
 assert.ok(gap>=-.5&&gap<=1,'合牌可见牌身须相邻，实际间隔'+gap);lo=Math.min(lo,gap);hi=Math.max(hi,gap);
}
assert.ok(L.tile.step*3+cw<720,'四张杠不能超出设计画布');
// 模拟换肤：图集尺寸/帧位置与当前版本均不同，业务牌名和画布不变。
const packed=new Map(Object.keys(ids).map((key,i)=>[key,{x:7+i%8*136,y:11+Math.floor(i/8)*168,w:128,h:160}]));
for(const [key,r]of packed){const g=face42Geometry(key,packed,2048,1024);assert.equal(g.uvs[0],r.x/2048);assert.equal(g.uvs[1],r.y/1024);assert.equal(g.uvs[4],(r.x+128)/2048);assert.equal(g.uvs[5],(r.y+160)/1024);}
// 仅尺寸对照渲染，非模拟器截图；使用未修改的交付素材。
const c=createCanvas(920,300),ctx=c.getContext('2d');ctx.fillStyle='#AECDE0';ctx.fillRect(0,0,920,300);ctx.font='20px sans-serif';ctx.fillStyle='#17376F';
for(const [label,origin,w,h,step,drawFrame]of[['Before',220,108,135,128,true],['After',690,cw,ch,L.tile.step,false]]){ctx.fillText(label,origin-45,42);for(let i=0;i<3;i++){const x=origin+(i-1)*step,r=rects['dot_0'+(i+4)];if(drawFrame){ctx.globalAlpha=.6;ctx.drawImage(fx,glow.x,glow.y,140,179,x-70,92,140,156);ctx.globalAlpha=1;}ctx.drawImage(atlas,r.x,r.y,128,160,x-w/2,170-h/2,w,h);}}
fs.writeFileSync(out+'/size-comparison.png',c.toBuffer('image/png'));
const result={framesMeasured:42,visibleGapDesignPx:{min:lo,max:hi},cardCanvas:L.tile.size,whiteFrame:false,spacing:L.tile.step,repackedUvChecks:packed.size,preview:'size-comparison.png (尺寸对照渲染，非模拟器截图)'};fs.writeFileSync(out+'/size-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));

/** CARD-02：沿用现有透明牌字图集及已授权宋体，新增11张字牌；原27张源图不覆盖。 */
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import{createRequire}from'node:module';
const require=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js');
const{createCanvas,GlobalFonts,loadImage}=require('@napi-rs/canvas');const root=path.resolve(import.meta.dirname,'..');
if(!GlobalFonts.registerFromPath(path.join(root,'UI/arena_ui_full_slices_v3/fonts/source/NotoSerifSC-SemiBold.otf'),'MahjongSerif'))throw Error('Licensed font missing');
const dir=path.join(root,'assets/GameArt3D/MahjongV2/textures/atlases'),canvas=createCanvas(2048,2304),ctx=canvas.getContext('2d');
ctx.drawImage(await loadImage(path.join(dir,'glyphs_alpha.png')),0,0);
const names=['东','南','西','北','梅','兰','竹','菊','中','发','白'],colors=['#17376F','#17376F','#17376F','#17376F','#A42F43','#226847','#226847','#A76B12','#BF1523','#167846','#1D5895'];
const preview=createCanvas(11*180,260),p=preview.getContext('2d');p.fillStyle='#E9F3FA';p.fillRect(0,0,preview.width,preview.height);
const rects={};for(let i=0;i<11;i++){
 const index=27+i,x=16+index%7*288,y=12+Math.floor(index/7)*376,key=(i<4?'feng:':i<8?'hua:':'jian:')+(i<4?i+1:i<8?i-3:i-7);rects[key]={x,y,w:256,h:352};
 ctx.clearRect(x,y,256,352);ctx.save();ctx.translate(x,y);ctx.strokeStyle=colors[i];ctx.lineWidth=10;ctx.lineJoin='round';
 if(i===10){ctx.lineWidth=11;ctx.strokeRect(60,74,136,202);ctx.lineWidth=3;ctx.strokeRect(72,86,112,178);}
 else{ctx.font='184px MahjongSerif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=2.6;ctx.strokeStyle=colors[i];ctx.fillStyle=colors[i];ctx.strokeText(names[i],128,176);ctx.fillText(names[i],128,176);}
 if(i>=4&&i<8){ctx.lineWidth=3;ctx.strokeStyle='#B99B50';ctx.beginPath();ctx.moveTo(92,292);ctx.quadraticCurveTo(128,308,164,292);ctx.stroke();for(const side of[-1,1]){ctx.fillStyle='#397A52';ctx.beginPath();ctx.ellipse(128+side*24,288,14,5,side*.5,0,Math.PI*2);ctx.fill();}}
 ctx.restore();p.fillStyle='#FFFFFF';p.beginPath();p.roundRect(i*180+13,12,154,218,14);p.fill();p.drawImage(canvas,x,y,256,352,i*180+27,16,126,174);p.font='23px MahjongSerif';p.textAlign='center';p.fillStyle='#17376F';p.fillText(names[i],i*180+90,218);
}
const target=path.join(dir,'glyphs_38.png');fs.writeFileSync(target,canvas.toBuffer('image/png'));
if(!fs.existsSync(target+'.meta')){const meta=JSON.parse(fs.readFileSync(path.join(dir,'glyphs_alpha.png.meta'))),before=meta.uuid,id=crypto.randomUUID();fs.writeFileSync(target+'.meta',JSON.stringify(JSON.parse(JSON.stringify(meta).replaceAll(before,id).replaceAll('glyphs_alpha','glyphs_38')),null,2)+'\n');}
const out=path.join(root,'temp/card-02-20261211');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'special-tiles-preview.png'),preview.toBuffer('image/png'));fs.writeFileSync(path.join(out,'special-rects.json'),JSON.stringify(rects,null,2));
console.log(JSON.stringify({target,bytes:fs.statSync(target).size,faces:38,rects}));

/** 中文注释：按 Prefab 节点顺序生成四页静态对照图；图片用于布局验收，不替代 Cocos 实机测试。 */
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const sharp=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js')('sharp');
const {createCanvas,loadImage}=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js')('@napi-rs/canvas');
const root=path.resolve(import.meta.dirname,'..');
const bitmapFonts=new Map();
for(const name of ['ArenaSerif_48','ArenaSerif_Numbers96']){
    const base=path.join(root,'assets/UIRuntime/ArenaV1/Textures/Calibrated/fonts',name);
    const meta=JSON.parse(fs.readFileSync(base+'.fnt.meta'));
    bitmapFonts.set(meta.uuid,{config:meta.userData._fntConfig,image:await loadImage(base+'.png')});
}
const art=new Map();
function scan(dir){for(const d of fs.readdirSync(dir,{withFileTypes:true})){
    const file=path.join(dir,d.name);
    if(d.isDirectory())scan(file);
    else if(d.name.endsWith('.png'))art.set(JSON.parse(fs.readFileSync(file+'.meta')).uuid+'@f9941',file);
}}
scan(path.join(root,'assets/UIRuntime/ArenaV1/Textures/Calibrated'));
for(const row of JSON.parse(fs.readFileSync(path.join(root,'需求设计/04_美术交付/擂台赛_UI交付_V1/asset_manifest.json'))).assets.filter(v=>v.key.startsWith('avatars/'))){
    art.set(row.spriteFrameUuid,path.join(root,row.file));
}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
for(const [page,name] of Object.entries({home:'ArenaLobbyPage',ranking:'ArenaRankingPage',victory:'ArenaVictoryPage',create:'ArenaCreatePage'})){
    const prefab=JSON.parse(fs.readFileSync(path.join(root,'assets/UIRuntime/ArenaV1/Prefabs/Pages',name+'.prefab')));
    const layers=[];
    for(const node of prefab.filter(v=>v.__type__==='cc.Node'&&v._name!==name&&v._name!=='Content')){
        const component=type=>prefab[node._components.find(c=>prefab[c.__id__].__type__===type)?.__id__];
        const transform=component('cc.UITransform'),sprite=component('cc.Sprite'),label=component('cc.Label');
        if(!transform||node._active===false||(!sprite&&!label))continue;
        const w=Math.round(transform._contentSize.width),h=Math.round(transform._contentSize.height);
        let x=node._lpos.x,y=node._lpos.y,parent=prefab[node._parent?.__id__];
        while(parent&&parent._name!==name){x+=parent._lpos.x;y+=parent._lpos.y;parent=prefab[parent._parent?.__id__];}
        const left=Math.round(x+470.5-w/2),top=Math.round(836-y-h/2);
        if(sprite){
            const file=art.get(sprite._spriteFrame.__uuid__);
            if(!file)throw Error('Missing art '+page+'/'+node._name);
            let bitmap=sharp(file).resize(w,h,{fit:'fill'});
            if(sprite._type===3&&sprite._fillType===0){
                const full=await bitmap.png().toBuffer();
                const visible=Math.max(1,Math.round(w*sprite._fillRange));
                bitmap=sharp(full).extract({left:0,top:0,width:visible,height:h});
            }
            layers.push({input:await bitmap.png().toBuffer(),left,top});
        }else{
            const c=label._color,size=Math.round(label._fontSize);
            const svg=`<svg width="${w}" height="${h}"><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="${label._fontFamily||'Arial'}" font-weight="600" font-size="${size}" fill="rgb(${c.r},${c.g},${c.b})">${escape(label._string)}</text></svg>`;
            if(label._font){
                const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');
                const font=bitmapFonts.get(label._font.__uuid__);
                if(!font)throw Error('Unknown BMFont '+node._name);
                const scale=label._fontSize/font.config.fontSize;
                const glyphs=Array.from(label._string).map(char=>font.config.fontDefDictionary[char.codePointAt(0)]);
                if(glyphs.some(g=>!g))throw Error('Missing glyph '+label._string);
                let cursor=(w-glyphs.reduce((n,g)=>n+g.xAdvance*scale,0))/2;
                const glyphTop=(h-label._lineHeight)/2;
                for(const g of glyphs){const r=g.rect;ctx.drawImage(font.image,r.x,r.y,r.width,r.height,cursor+g.xOffset*scale,glyphTop+g.yOffset*scale,r.width*scale,r.height*scale);cursor+=g.xAdvance*scale;}
                ctx.globalCompositeOperation='source-in';ctx.fillStyle=`rgb(${c.r},${c.g},${c.b})`;ctx.fillRect(0,0,w,h);
                layers.push({input:canvas.toBuffer('image/png'),left,top});
            }else layers.push({input:Buffer.from(svg),left,top});
        }
    }
    const output=path.join(root,'temp/arena_ui_1to1_review_v1/preview/runtime_'+page+'.png');
    await sharp({create:{width:941,height:1672,channels:4,background:'#00000000'}}).composite(layers).png().toFile(output);
    console.log(output);
}

/** 中文注释：从静态 Prefab 读取 Sprite 与 Label 节点生成验收图，便于对照设计稿。 */
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const sharp=createRequire('/Users/liang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/_asset_entry.js')('sharp');
const root=path.resolve(import.meta.dirname,'..');
const prefab=JSON.parse(fs.readFileSync(path.join(root,'assets/UIRuntime/ArenaV1/Prefabs/Pages/ArenaLobbyPage.prefab')));
const art=new Map();
for(const entry of JSON.parse(fs.readFileSync(path.join(root,'temp/arena_slice_review_v2/manifest.json'))).assets){
    const file=path.join(root,'assets/UIRuntime/ArenaV1/Textures/V2/Textures/lobby',entry.file.slice(4));
    const meta=JSON.parse(fs.readFileSync(file+'.meta'));
    art.set(meta.uuid+'@f9941',file);
}
for(const entry of JSON.parse(fs.readFileSync(path.join(root,'需求设计/04_美术交付/擂台赛_UI交付_V1/asset_manifest.json'))).assets.filter(v=>v.key.startsWith('avatars/'))){
    art.set(entry.spriteFrameUuid,path.join(root,entry.file));
}
const layers=[];
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
for(const node of prefab.filter(v=>v.__type__==='cc.Node'&&v._name!=='ArenaLobbyPage'&&v._name!=='Content')){
    const transform=prefab[node._components.find(c=>prefab[c.__id__].__type__==='cc.UITransform')?.__id__];
    const sprite=prefab[node._components.find(c=>prefab[c.__id__].__type__==='cc.Sprite')?.__id__];
    const label=prefab[node._components.find(c=>prefab[c.__id__].__type__==='cc.Label')?.__id__];
    const width=Math.round(transform._contentSize.width*941/720),height=Math.round(transform._contentSize.height*1672/1280);
    const left=Math.round((node._lpos.x+360)*941/720-width/2),top=Math.round((640-node._lpos.y)*1672/1280-height/2);
    if(sprite){
        const file=art.get(sprite._spriteFrame.__uuid__);
        if(!file)throw Error(`Missing preview source: ${node._name} ${sprite._spriteFrame.__uuid__}`);
        layers.push({input:await sharp(file).resize(width,height,{fit:'fill'}).png().toBuffer(),left,top});
    }else if(label){
        const c=label._color,size=Math.round(label._fontSize*1672/1280);
        const svg=`<svg width="${width}" height="${height}"><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="PingFang SC,Heiti SC,Arial" font-weight="600" font-size="${size}" fill="rgb(${c.r},${c.g},${c.b})">${escape(label._string)}</text></svg>`;
        layers.push({input:Buffer.from(svg),left,top});
    }
}
const output=path.join(root,'需求设计/04_美术交付/擂台赛_UI交付_V1/preview/ArenaLobbyPage_v2.png');
fs.mkdirSync(path.dirname(output),{recursive:true});
await sharp({create:{width:941,height:1672,channels:4,background:'#00000000'}}).composite(layers).png().toFile(output);
console.log(output);

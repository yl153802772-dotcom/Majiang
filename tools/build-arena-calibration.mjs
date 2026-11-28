/** 中文注释：按交付 JSON 原坐标生成四个可编辑擂台 Prefab，只接页面意图，不写积分/体力逻辑。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';

const root=path.resolve(import.meta.dirname,'..');
const delivery=path.join(root,'UI/arena_ui_full_slices_v3');
const output=path.join(root,'assets/UIRuntime/ArenaV1/Textures/Calibrated');
const layout=JSON.parse(fs.readFileSync(path.join(delivery,'layout.json')));
for(const page of Object.values(layout.pages))for(const row of page.nodes){
    const [x,y,w,h]=row.rect;row.cocosPosition=[x+w/2-470.5,836-y-h/2,0];row.size=[w,h];
}
const corrections=delivery;
const patch=JSON.parse(fs.readFileSync(path.join(corrections,'asset_patch.json')));
const patchManifest=JSON.parse(fs.readFileSync(path.join(corrections,'manifest.json'))).assets;
const hashFor=file=>patchManifest.find(row=>row.file===file)?.sha256;
const fieldParameters=JSON.parse(fs.readFileSync(path.join(delivery,'fonts/field_parameters.json')));
const goldFields=['victory/total_value','create/points_gain','create/host_score'];
const glyphMetrics=JSON.parse(fs.readFileSync(path.join(corrections,'png/font/glyphs.json')));
const source=fs.readFileSync(path.join(root,'需求设计/04_美术交付/擂台赛_UI交付_V1/tools/build_prefabs.mjs'),'utf8');
const main=JSON.parse(fs.readFileSync(path.join(root,'assets/scenes/Main.scene')));
const sample=type=>structuredClone(main.find(item=>item.__type__===type)??{});
const uuid=key=>{const h=crypto.createHash('sha256').update('arena-calibration/'+key).digest('hex').slice(0,32);return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const ref=id=>({__id__:id});
const vec=(x=0,y=0,z=0)=>({__type__:'cc.Vec3',x,y,z});
const color=(r=255,g=255,b=255,a=255)=>({__type__:'cc.Color',r,g,b,a});
const navy=color(19,47,98),white=color(),blue=color(67,154,239),gold=color(189,130,39);
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const compress=id=>{const hex=id.replaceAll('-','');let result=hex.slice(0,5);for(let i=5;i<32;i+=3){const n=parseInt(hex.slice(i,i+3),16);result+=alphabet[n>>6]+alphabet[n&63];}return result;};
const scripts={};
for(const name of ['ArenaPage','ArenaButton'])scripts[name]=compress(JSON.parse(fs.readFileSync(path.join(root,'assets/ArenaUI',name+'.ts.meta'))).uuid);
const art={};
const Graph=vm.runInNewContext(source.slice(source.indexOf('class Graph {'),source.indexOf('function rankRow('))+'\nGraph',{art,sample,ref,vec,color,navy,white,blue,gold,uuid,scripts});
const imageTemplate=JSON.parse(fs.readFileSync(path.join(root,'assets/UIRuntime/ArenaV1/Textures/Calibrated/home/mascot.webp.meta')));
function install(sourceFile,relative,expectedHash){
    const bytes=fs.readFileSync(sourceFile);
    if(expectedHash&&crypto.createHash('sha256').update(bytes).digest('hex')!==expectedHash)throw Error('Art changed: '+sourceFile);
    const target=path.join(output,relative);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,bytes);
    const pngW=bytes.readUInt32BE(16),pngH=bytes.readUInt32BE(20);
    const id=uuid('image/'+relative);
    const meta=structuredClone(imageTemplate);
    meta.uuid=id;meta.files=['.json','.png'];meta.userData.type='sprite-frame';meta.userData.hasAlpha=true;meta.userData.redirect=id+'@6c48a';
    const texture=meta.subMetas['6c48a'];texture.uuid=id+'@6c48a';texture.displayName=path.basename(target,'.png');texture.userData.imageUuidOrDatabaseUri=id;
    const frame=meta.subMetas.f9941;frame.uuid=id+'@f9941';frame.displayName=path.basename(target,'.png');
    frame.userData={...frame.userData,trimType:'none',offsetX:0,offsetY:0,trimX:0,trimY:0,width:pngW,height:pngH,rawWidth:pngW,rawHeight:pngH,imageUuidOrDatabaseUri:id+'@6c48a',vertices:{rawPosition:[-pngW/2,-pngH/2,0,pngW/2,-pngH/2,0,-pngW/2,pngH/2,0,pngW/2,pngH/2,0],indexes:[0,1,2,2,1,3],uv:[0,pngH,pngW,pngH,0,0,pngW,0],nuv:[0,0,1,0,0,1,1,1],minPos:[-pngW/2,-pngH/2,0],maxPos:[pngW/2,pngH/2,0]}};
    fs.writeFileSync(target+'.meta',JSON.stringify(meta,null,2)+'\n');
    return {width:pngW,height:pngH,spriteFrameUuid:id+'@f9941'};
}
// 中文注释：V3是完整清单，所有运行切片均直接来自本批，不混用旧补丁。
for(const [page,data] of Object.entries(layout.pages))for(const row of data.nodes){
    if(row.optional||row.kind!=='fixed')continue;
    const key=page+'/'+row.id;
    art[key]=install(path.join(delivery,row.texture),key+'.png',hashFor(row.texture));
    if(art[key].width!==row.rect[2]||art[key].height!==row.rect[3])throw Error('Art size mismatch '+key);
}
for(const [page,file] of Object.entries(patch.backgrounds))art['background/'+page]=install(path.join(delivery,file),'background/'+page+'.png',hashFor(file));
// 原交付轨道/积分条烘焙了样例进度或分数，重建时继续使用已接入的无字底图。
for(const [key,relative] of [
    ['home/progress_track','assets/UIRuntime/ArenaV1/Textures/V2/Textures/lobby/progress/track_empty.png.meta'],
    ['create/score_strip','assets/UIRuntime/ArenaV1/Textures/Calibrated/create/score_strip_blank.png.meta'],
]){
    const metadata=JSON.parse(fs.readFileSync(path.join(root,relative),'utf8'));
    const id=Object.keys(metadata.subMetas).find(id=>metadata.subMetas[id].importer==='sprite-frame');
    if(!id)throw Error('Missing clean sprite-frame '+relative);
    art[key].spriteFrameUuid=metadata.uuid+'@'+id;
}
for(const char of '0123456789+分'){
    const name=char==='+'?'plus':char==='分'?'fen':char;
    const file='png/font/glyph_'+name+'.png';
    art['gold/'+char]=install(path.join(delivery,file),'font/glyph_'+name+'.png',hashFor(file));
}
for(const [page,data] of Object.entries(layout.pages))for(const row of data.nodes.filter(r=>r.sample==='avatar')){
    const file='sample_avatars/'+page+'/'+row.id+'.png';
    art[page+'/'+row.id]=install(path.join(delivery,file),'sample_avatars/'+page+'/'+row.id+'.png');
}
// 中文注释：BMFont保留动态Label；字体图集只引入选用的两份，不复制原字体源。
const fontDir=path.join(output,'fonts');fs.mkdirSync(fontDir,{recursive:true});
const bitmapFonts={};
for(const name of ['ArenaSerif_48','ArenaSerif_Numbers96']){
    const file='fonts/'+name+'.png';
    const texture=install(path.join(delivery,file),'fonts/'+name+'.png',hashFor(file));
    const text=fs.readFileSync(path.join(delivery,'fonts/'+name+'.fnt'),'utf8');
    const value=(line,key)=>Number(line.match(new RegExp('(?:^|\\s)'+key+'=(-?\\d+)'))?.[1]??0);
    const lines=text.split('\n'),common=lines.find(l=>l.startsWith('common '));
    const dictionary={};for(const line of lines.filter(l=>l.startsWith('char '))){
        dictionary[value(line,'id')]={rect:{x:value(line,'x'),y:value(line,'y'),width:value(line,'width'),height:value(line,'height')},xOffset:value(line,'xoffset'),yOffset:value(line,'yoffset'),xAdvance:value(line,'xadvance')};
    }
    const id=uuid('font/'+name+'.fnt');bitmapFonts[name+'.fnt']=id;
    fs.writeFileSync(path.join(fontDir,name+'.fnt'),text);
    fs.writeFileSync(path.join(fontDir,name+'.fnt.meta'),JSON.stringify({ver:'1.0.6',importer:'bitmap-font',imported:true,uuid:id,files:['.json'],subMetas:{},userData:{fontSize:value(lines[0],'size'),textureUuid:texture.spriteFrameUuid,_fntConfig:{commonHeight:value(common,'lineHeight'),fontSize:value(lines[0],'size'),atlasName:name+'.png',fontDefDictionary:dictionary,kerningDict:{}}}},null,2)+'\n');
}
fs.copyFileSync(path.join(delivery,'fonts/OFL.txt'),path.join(fontDir,'Noto-OFL.txt'));

const pageNames={home:'ArenaLobbyPage',ranking:'ArenaRankingPage',victory:'ArenaVictoryPage',create:'ArenaCreatePage'};
const pageIds={home:'lobby',ranking:'ranking',victory:'victory',create:'create'};
const actions={home:{home_button:'home',help_button:'help',energy_plus:'energy',start_button:'start',ranking_entry:'ranking'},ranking:{close:'close'},victory:{retry_button:'retry',create_button:'create',home_button:'home'},create:{close:'cancel',rules:'rules',create_button:'create-confirm',cancel:'cancel'}};
const variableColors={total_value:gold,points_gain:gold,host_score:gold,energy_heart_value:white,cost_value:white,stage_next:white};
const isAvatar=id=>id.startsWith('avatar_')||id==='self_avatar';
for(const [page,data] of Object.entries(layout.pages)){
    const graph=new Graph(pageNames[page]);
    graph.objects[graph.root]._components.forEach(r=>{const c=graph.objects[r.__id__];if(c.__type__==='cc.UITransform')c._contentSize={__type__:'cc.Size',width:941,height:1672};});
    const content=graph.node(graph.root,'Content',0,0,941,1672);
    graph.sprite(content,'SkyBackground','background/'+page,0,0,941,1672);
    const nodes=data.nodes.filter(v=>!v.optional).map((row,index)=>({row,index}));
    const ordered=nodes.sort((a,b)=>{
        const order=v=>isAvatar(v.row.id)&&page==='ranking'?54:v.row.order;
        return order(a)-order(b)||a.index-b.index;
    });
    for(const {row} of ordered){
        const [,,w,h]=row.rect,[x,y]=row.cocosPosition;
        if(row.kind==='fixed'){
            const id=graph.sprite(content,row.id,page+'/'+row.id,x,y,w,h);
            if(row.defaultActive===false)graph.objects[id]._active=false;
            if(page==='home'&&row.id==='progress_fill'){
                const component=graph.objects[graph.objects[id]._components.find(c=>graph.objects[c.__id__].__type__==='cc.Sprite').__id__];
                component._type=3;
                component._fillType=0;
                component._fillStart=0;
                component._fillRange=0;
            }
        }
        else if(goldFields.includes(page+'/'+row.id)){
            const chars=Array.from(String(row.sample));
            let cursor=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
            const placements=chars.map(char=>{
                const metric=glyphMetrics.find(m=>m.code===char.codePointAt(0));
                if(!metric)throw Error('Missing gold glyph '+char);
                const [bx,by,bw,bh]=metric.visibleBounds;
                minX=Math.min(minX,cursor+bx);minY=Math.min(minY,by);
                maxX=Math.max(maxX,cursor+bx+bw);maxY=Math.max(maxY,by+bh);
                const placement={char,cursor};cursor+=metric.xadvance;return placement;
            });
            const s=Math.min(w/(maxX-minX),h/(maxY-minY));
            const parent=graph.node(content,row.id,x,y,w,h);
            placements.forEach(({char,cursor},i)=>graph.sprite(parent,'Glyph_'+i,'gold/'+char,(cursor+64-(minX+maxX)/2)*s,((minY+maxY)/2-80)*s,128*s,160*s));
        }
        else if(isAvatar(row.id)){
            const avatar=graph.node(content,row.id,x,y,w,h);
            graph.component(avatar,'cc.Mask',{_type:1,_segments:64,_inverted:false});
            graph.sprite(avatar,'AvatarImage',page+'/'+row.id,0,0,w,h);
        }else{
            const params=fieldParameters.find(p=>p.page===page&&p.id===row.id);
            if(!params)throw Error('Missing font parameters '+page+'/'+row.id);
            const size=params.fontSize;
            const fieldColor=['energy_heart_value','cost_value','stage_next'].includes(row.id)?'#ffffff':row.id==='energy_value'?'#102b60':params.color;
            const hex=fieldColor.replace('#','');
            const tint=color(parseInt(hex.slice(0,2),16),parseInt(hex.slice(2,4),16),parseInt(hex.slice(4,6),16));
            const id=graph.text(content,row.id,String(row.sample??''),x,y,w,h,size,tint);
            const label=graph.objects[graph.objects[id]._components.find(c=>graph.objects[c.__id__].__type__==='cc.Label').__id__];
            label._lineHeight=params.lineHeight;label._overflow=0;label._enableWrapText=false;
            label._font={__uuid__:bitmapFonts[params.font],__expectedType__:'cc.BitmapFont'};
            label._isSystemFontUsed=false;label._fontFamily='ArenaSerif';label._isBold=false;

        }
    }
    // 中文注释：透明点击区域不改变原稿切片的位置和绘制顺序。
    for(const [id,action] of Object.entries(actions[page])){
        const target=data.nodes.find(row=>row.id===id);
        if(!target)throw Error('Missing action target '+page+'/'+id);
        const [,,w,h]=target.rect,[x,y]=target.cocosPosition;
        const node=graph.node(content,'Hit_'+id,x,y,w,h);
        graph.component(node,'cc.Button',{_interactable:true,_transition:0,_target:ref(node),clickEvents:[]});
        graph.component(node,scripts.ArenaButton,{action});
    }
    graph.finish(pageIds[page]);
    const dest=path.join(root,'assets/UIRuntime/ArenaV1/Prefabs/Pages',pageNames[page]+'.prefab');
    fs.writeFileSync(dest,JSON.stringify(graph.objects,null,2)+'\n');
    console.log(page,graph.objects.filter(v=>v.__type__==='cc.Node').length,'nodes');
}

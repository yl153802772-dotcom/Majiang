/** 中文注释：只重建擂台主页的静态可编辑 Prefab；数据与按钮逻辑后续接入。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';

const root=path.resolve(import.meta.dirname,'..');
const base=path.join(root,'assets/UIRuntime/ArenaV1/Textures/V2/Textures/lobby');
const atlas=JSON.parse(fs.readFileSync(path.join(root,'需求设计/04_美术交付/擂台赛_UI交付_V1/asset_manifest.json')));
const art={};
for(const entry of JSON.parse(fs.readFileSync(path.join(root,'temp/arena_slice_review_v2/manifest.json'))).assets){
    const meta=JSON.parse(fs.readFileSync(path.join(base,entry.file.replace(/^png\//,'')+'.meta')));
    const frame=Object.values(meta.subMetas).find(value=>value.importer==='sprite-frame');
    if(!frame)throw Error('Missing SpriteFrame '+entry.key);
    art[entry.key]={width:entry.width,height:entry.height,spriteFrameUuid:frame.uuid};
}
for(const entry of atlas.assets.filter(value=>value.key.startsWith('avatars/')))art[entry.key]=entry;
const main=JSON.parse(fs.readFileSync(path.join(root,'assets/scenes/Main.scene')));
const sample=type=>structuredClone(main.find(item=>item.__type__===type)??{});
const uuid=key=>{const h=crypto.createHash('sha256').update('arena-art-v2/'+key).digest('hex').slice(0,32);return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const ref=id=>({__id__:id});
const vec=(x=0,y=0,z=0)=>({__type__:'cc.Vec3',x,y,z});
const color=(r=255,g=255,b=255,a=255)=>({__type__:'cc.Color',r,g,b,a});
const navy=color(19,47,98),white=color(),blue=color(67,154,239),gold=color(189,130,39);
const scripts={};
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const compress=id=>{const hex=id.replaceAll('-','');let result=hex.slice(0,5);for(let i=5;i<32;i+=3){const n=parseInt(hex.slice(i,i+3),16);result+=alphabet[n>>6]+alphabet[n&63];}return result;};
for(const name of ['ArenaPage','ArenaButton']){
    const meta=JSON.parse(fs.readFileSync(path.join(root,'assets/ArenaUI',name+'.ts.meta')));
    scripts[name]=compress(meta.uuid);
}
const source=fs.readFileSync(path.join(root,'需求设计/04_美术交付/擂台赛_UI交付_V1/tools/build_prefabs.mjs'),'utf8');
const graphClass=source.slice(source.indexOf('class Graph {'),source.indexOf('function rankRow('));
const Graph=vm.runInNewContext(graphClass+'\nGraph',{art,sample,ref,vec,color,navy,white,blue,gold,uuid,scripts});
const graph=new Graph('ArenaLobbyPage');
const content=graph.node(graph.root,'Content',0,0,720,1280);
const scale=720/941;
function sprite(key,x,y,w,h,name=key.replaceAll('/','_')){
    return graph.sprite(content,name,key,(x+w/2-470.5)*scale,(836-y-h/2)*scale,w*scale,h*scale);
}
function label(value,x,y,w,h,size,name){
    const tint=['NextRank','StartText','CostValue'].includes(name)?white:navy;
    return graph.text(content,name,value,(x+w/2-470.5)*scale,(836-y-h/2)*scale,w*scale,h*scale,size*scale,tint);
}
sprite('background/sky_clean',0,0,941,1672,'SkyBackground');
sprite('score/crest_base',88,195,583,514,'ScoreCrest');
sprite('score/value_blank',244,525,336,110,'ScoreValuePlate');
sprite('common/name_blank',269,473,286,62,'ScoreTitlePlate');
sprite('mascot/cloud_spirit',591,366,335,353,'Mascot');
sprite('decor/attention_rays',570,433,55,60,'MascotAttention');
sprite('decor/podium_floor',9,1010,922,209,'PodiumFloor');
// 中文注释：头像是独立 Sprite，领奖台外框仍保持透明，可替换真实玩家头像。
for(const [rank,key,x,y,w,h,avatar,ax,ay,aw,ah] of [
    [2,'podium/rank_2_group',70,752,246,353,'avatars/player_2',111,773,155,155],
    [1,'podium/rank_1_group',330,660,275,440,'avatars/player_1',390,730,155,155],
    [3,'podium/rank_3_group',660,766,246,353,'avatars/player_3',703,785,155,155],
]){
    sprite(avatar,ax,ay,aw,ah,'Avatar'+rank);
    sprite(key,x,y,w,h,'Podium'+rank);
}
for(const [key,x,y,w,h,name] of [
    ['progress/panel_blank',44,1212,850,164,'ProgressPanel'],
    ['progress/current_blank',70,1235,231,70,'CurrentRankPlate'],
    ['progress/next_blank',634,1235,236,70,'NextRankPlate'],
    ['progress/track_empty',160,1325,630,27,'ProgressTrack'],
    ['progress/fill_full',163,1327,185,23,'ProgressFill'],
    ['actions/start_blank',140,1422,541,157,'StartButtonArt'],
    ['top/heart_blank',588,1395,72,62,'StartCostHeart'],
    ['actions/ranking_complete',707,1410,166,166,'RankingButtonArt'],
    ['top/title_blank',148,56,318,87,'TitlePlate'],
    ['actions/arena_title_text',234,75,157,48,'TitleText'],
    ['top/home_button',34,52,85,85,'HomeButtonArt'],
    ['top/help_button',473,62,68,68,'HelpButtonArt'],
    ['top/energy_blank',211,143,209,51,'EnergyPlate'],
    ['top/heart_blank',231,151,36,31,'EnergyHeart'],
    ['top/plus_button',361,145,44,44,'EnergyAddArt'],
])sprite(key,x,y,w,h,name);
for(const [value,x,y,w,h,size,name] of [
    ['5/5',276,152,81,35,30,'EnergyValue'],['累计积分',278,484,270,44,31,'ScoreTitle'],
    ['1250',264,538,297,73,64,'ScoreValue'],
    ['云间听风',364,875,203,44,29,'Name1'],['55706分',364,924,203,42,28,'Score1'],
    ['晴空小雀',93,902,201,39,27,'Name2'],['55083分',93,944,201,40,27,'Score2'],
    ['桃花小满',684,910,200,39,27,'Name3'],['50489分',684,950,200,40,27,'Score3'],
    ['初级擂手',83,1248,206,46,31,'CurrentRank'],['获胜10次解锁',320,1238,294,46,30,'UnlockHint'],
    ['云端小高手',650,1248,206,46,31,'NextRank'],['3/10',380,1284,171,37,27,'ProgressValue'],
    ['开始擂台PK',174,1467,472,62,47,'StartText'],['-1',590,1408,67,42,28,'CostValue'],
])label(value,x,y,w,h,size,name);
graph.finish('lobby');
const dest=path.join(root,'assets/UIRuntime/ArenaV1/Prefabs/Pages/ArenaLobbyPage.prefab');
fs.writeFileSync(dest,JSON.stringify(graph.objects,null,2)+'\n');
console.log('Wrote editable lobby prefab with',graph.objects.filter(item=>item.__type__==='cc.Node').length,'nodes');

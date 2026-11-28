/** 中文注释：将新增透明切片导入类型设为 SpriteFrame，供可编辑 Prefab 引用。 */
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../assets/UIRuntime/ArenaV1/Textures/V2/Textures');
const template=JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname,'../assets/UIRuntime/ArenaV1/Textures/Standalone/arena_title_text.png.meta'),'utf8')).subMetas.f9941;
function visit(dir){
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
        const file=path.join(dir,item.name);
        if(item.isDirectory())visit(file);
        else if(item.name.endsWith('.png')){
            const metaPath=file+'.meta';
            const meta=JSON.parse(fs.readFileSync(metaPath,'utf8'));
            meta.userData.type='sprite-frame';
            meta.userData.hasAlpha=true;
            meta.userData.redirect=meta.uuid+'@6c48a';
            if(!meta.subMetas.f9941){
                const bytes=fs.readFileSync(file);
                const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
                const frame=structuredClone(template);
                frame.uuid=meta.uuid+'@f9941';
                frame.displayName=path.basename(file,'.png');
                frame.userData={...frame.userData,offsetX:0,offsetY:0,trimX:0,trimY:0,width,height,rawWidth:width,rawHeight:height,imageUuidOrDatabaseUri:meta.uuid+'@6c48a',vertices:{rawPosition:[-width/2,-height/2,0,width/2,-height/2,0,-width/2,height/2,0,width/2,height/2,0],indexes:[0,1,2,2,1,3],uv:[0,height,width,height,0,0,width,0],nuv:[0,0,1,0,0,1,1,1],minPos:[-width/2,-height/2,0],maxPos:[width/2,height/2,0]}};
                meta.subMetas.f9941=frame;
            }
            fs.writeFileSync(metaPath,JSON.stringify(meta,null,2)+'\n');
        }
    }
}
visit(root);
console.log('Arena V2 SpriteFrame import types prepared');

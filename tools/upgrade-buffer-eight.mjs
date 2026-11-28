/** 仅补齐底槽第八个真实模型和底板；复制序列化引用，不改已有UUID和其他场景节点。 */
import fs from 'node:fs';
import crypto from 'node:crypto';
const files=['assets/scenes/Main.scene','assets/UIRuntime/SkyWhiteV2/Prefabs/FooterExactNative.prefab','assets/UIRuntime/SkyWhiteV2/Prefabs/FooterExactReference.prefab'];
for(const file of files){
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 const bindings=data.find(item=>Array.isArray(item.bufferBlocks));
 if(!bindings){console.log(file+': referenced native prefab; no inline binding');continue;}
 const overrides=node=>data[data[node._prefab?.__id__]?.instance?.__id__]?.propertyOverrides?.map(ref=>data[ref.__id__])??[];
 const nameOf=node=>node._name??overrides(node).find(item=>item.propertyPath[0]==='_name')?.value;
 const clone=id=>{
  const ids=new Set();
  const own=index=>{if(ids.has(index))return;ids.add(index);const item=data[index];
   if(!item)throw Error('Missing serialized object '+index+' in '+file);
   if(item.__type__==='cc.Node'){for(const child of item._children??[])own(child.__id__);for(const component of item._components??[])own(component.__id__);}
   if(item.__prefab?.__id__!==undefined)own(item.__prefab.__id__);
   if(item._prefab?.__id__!==undefined)own(item._prefab.__id__);
   if(item.instance?.__id__!==undefined)own(item.instance.__id__);
   if(item.targetInfo?.__id__!==undefined)own(item.targetInfo.__id__);
   for(const ref of item.propertyOverrides??[])own(ref.__id__);
  };own(id);
  const map=new Map(Array.from(ids,(old,i)=>[old,data.length+i]));
  const rewrite=value=>{
   if(Array.isArray(value))return value.map(rewrite);
   if(!value||typeof value!=='object')return value;
   if(value.__id__!==undefined)return{__id__:map.get(value.__id__)??value.__id__};
   return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,(key==='_id'||key==='fileId'&&value.__type__!=='cc.PrefabInfo')&&typeof v==='string'?crypto.randomUUID():rewrite(v)]));
  };
  for(const old of ids)data.push(rewrite(data[old]));
  const copied=map.get(id),parent=data[data[copied]._parent.__id__];parent._children.push({__id__:copied});
  return map;
 };
 if(bindings.bufferBlocks.length===7){
  const old=bindings.bufferBlocks[6].__id__,map=clone(old);
  data[map.get(old)]._name='BufferBlock7';bindings.bufferBlocks.push({__id__:map.get(old)});
  for(const key of ['firstCards','secondCards','firstTiles','secondTiles'])if(bindings[key]?.length){const ref=bindings[key][6].__id__;bindings[key].push({__id__:map.get(ref)});}
  const slot=data.findIndex(item=>item.__type__==='cc.Node'&&nameOf(item)==='BufferSlot7'),slots=clone(slot);
  const copied=data[slots.get(slot)];
  if(copied._name)copied._name='BufferSlot8';else overrides(copied).find(item=>item.propertyPath[0]==='_name').value='BufferSlot8';
 }
 if(bindings.bufferBlocks.length!==8)throw Error('Expected eight serialized blocks: '+file);
 for(let i=0;i<8;i++){
  const node=data.find(item=>item.__type__==='cc.Node'&&nameOf(item)==='BufferSlot'+(i+1));
  if(node._lpos){
   node._lpos.x=47.5+(i-3.5)*91;
   const transform=node._components.map(ref=>data[ref.__id__]).find(item=>item.__type__==='cc.UITransform');transform._contentSize.width=95;
  }else{
   const values=overrides(node);values.find(item=>item.propertyPath[0]==='_lpos').value.x=47.5+(i-3.5)*91;
   values.find(item=>item.propertyPath[0]==='_lscale').value.x=95/108;
  }
 }
 const count=data[bindings.bufferCount.__id__];count._string='0/6';
 fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');console.log(file+': eight slots / eight complete models');
}

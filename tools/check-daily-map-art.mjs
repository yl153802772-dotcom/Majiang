import fs from 'node:fs';import assert from 'node:assert/strict';import {spawnSync}from'node:child_process';
const r=spawnSync('python3',['-c',`import zipfile,pathlib,hashlib,json,plistlib,struct
z=zipfile.ZipFile('UI/china_challenge_map_v2/china_map_runtime_v2.zip');root=pathlib.Path('assets/UIRuntime/DailyMapV2')
files=[p for p in root.rglob('*') if p.is_file() and p.suffix not in ['.meta','.effect'] and p.name not in {'challenge_sky_v2.png','ui_variable_erase.png','page_blueprint.json'}]
assert all(p.read_bytes()==z.read('runtime/'+p.relative_to(root).as_posix()) for p in files)
blueprint=json.loads(z.read('runtime/page_blueprint.json'))
repair=next(node for node in blueprint['nodes'] if node['name']=='RegionVariableRepair')
repair['rect']=[487,1200,312,165]
assert json.loads((root/'page_blueprint.json').read_bytes())==blueprint
assert struct.unpack('>II',(root/'ui_variable_erase.png').read_bytes()[16:24])==tuple(repair['rect'][2:])
data=json.loads((root/'regions.json').read_text());ids=(root/'region_ids.bin').read_bytes();assert len(ids)==1940*1452;assert len(data['regions'])==34
atlas=plistlib.loads((root/'china_regions.plist').read_bytes());assert len(atlas['frames'])==32
for region in data['regions']:
 assert (root/'labels'/f"{region['id']}.png").exists()
 if region['frames']:assert region['frames']['selection'] in atlas['frames'] or region['frames']['selection']+'.png' in atlas['frames']
assert set(ids)==set(range(33))
print(json.dumps({'zipBytesUnchanged':len(files),'regions':34,'selectionFrames':32,'hitBytes':len(ids),'hitIds':33}))`],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);console.log(r.stdout.trim());
const registry=new Map();for(const dir of ['assets/UIRuntime/DailyMapV2','assets/Game/Presentation/UI'])for(const file of fs.readdirSync(dir,{withFileTypes:true})){if(!file.isFile()||!file.name.endsWith('.meta'))continue;const meta=JSON.parse(fs.readFileSync(dir+'/'+file.name));assert.ok(!registry.has(meta.uuid),'duplicate uuid');registry.set(meta.uuid,file.name);}
console.log('PASS 原始ZIP字节、修补图裁切尺寸、34地区/32面域、命中表与元数据');

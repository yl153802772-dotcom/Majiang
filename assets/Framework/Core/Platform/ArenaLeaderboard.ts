import {sys} from 'cc';
import {ArenaCloudQueue} from '../ArenaCloudQueue';
import type {StorageAdapter} from '../../Kernel/StorageStore';
import {callWechatCloud} from './WechatCloudClient';
export function createArenaCloud(storage:StorageAdapter):ArenaCloudQueue|null {
    if(sys.platform!==sys.Platform.WECHAT_GAME)return null;
    // 双文件＋小指针保证写失败不覆盖旧记录；兼容升级前的大型待同步操作记录。
    const native=(globalThis as {wx?:{env?:{USER_DATA_PATH:string};getFileSystemManager?:()=>{
        readFile(o:{filePath:string;encoding:string;success:(r:{data:string|ArrayBuffer})=>void;fail:(e:unknown)=>void}):void;
        writeFile(o:{filePath:string;encoding:string;data:string;success:()=>void;fail:(e:unknown)=>void}):void;
    }}}).wx;
    const fs=native?.getFileSystemManager?.(),root=native?.env?.USER_DATA_PATH,key='majing.arena-cloud.pending.v1';
    const missingFile=(error:unknown):boolean=>{const value=error as {errMsg?:string;code?:string;message?:string}|null;
        return /ENOENT|not found|no such file/i.test([value?.errMsg,value?.code,value?.message].filter(Boolean).join(' '));};
    const readBank=(bank:'a'|'b'):Promise<string>=>new Promise((resolve,reject)=>fs!.readFile({filePath:root+'/arena-pending-'+bank+'.json',encoding:'utf8',success:r=>resolve(String(r.data)),fail:reject}));
    const read=async():Promise<string|null>=>{const pointer=await storage.read(key);if(!pointer)return null;const manifest=JSON.parse(pointer);if(Array.isArray(manifest))return pointer;if(!fs||!root||!['a','b'].includes(manifest.bank))throw Error('积分记录文件不可用');
        const bank=manifest.bank as 'a'|'b';
        try{return await readBank(bank);}catch(error){
            if(!missingFile(error))throw error;
            const alternate=bank==='a'?'b':'a';
            let recovered:string;
            try{
                recovered=await readBank(alternate);
            }catch(backupError){
                if(!missingFile(backupError))throw backupError;
                console.warn('[ArenaCloud] both pending files missing; starting with empty queue');
                return null;
            }
            if(!Array.isArray(JSON.parse(recovered)))throw Error('备用积分记录文件格式无效');
            // 指针必须先修复，下一次写入才会落在缺失的文件，避免覆盖唯一可用副本。
            await storage.write(key,JSON.stringify({bank:alternate}));
            console.warn('[ArenaCloud] pending file missing; recovered previous bank');
            return recovered;
        }};
    const write=async(value:string):Promise<void>=>{if(!fs||!root)throw Error('积分记录文件系统不可用');const old=await storage.read(key),manifest=old?JSON.parse(old):null,bank=manifest?.bank==='a'?'b':'a';
        await new Promise<void>((resolve,reject)=>fs.writeFile({filePath:root+'/arena-pending-'+bank+'.json',encoding:'utf8',data:value,success:resolve,fail:reject}));await storage.write(key,JSON.stringify({bank}));};
    return new ArenaCloudQueue({read,write,
        nonce:()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2),
        call:async data=>{
            const value=await callWechatCloud<{ok?:boolean;error?:string}|undefined>({
                name:'arenaWeekly',
                data,
                timeoutMs:20000,
                timeoutMessage:'擂台服务连接超时，请重试',
                unavailableMessage:'微信云开发不可用',
            });
            if(value?.ok)return value;
            throw Error(value?.error??'擂台服务响应无效');
        }});
}

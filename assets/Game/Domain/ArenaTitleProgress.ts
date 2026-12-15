/** 擂台称号独立记录有效进度，不从旧版胜场或累计积分推算升级。 */
export interface ArenaTitleReceipt { readonly points:number;readonly cleared:boolean;readonly advanced:boolean; }
export interface ArenaTitleProgress {
    readonly version:1;
    readonly progress:number;
    readonly bestScore:number;
    readonly results:Readonly<Record<string,ArenaTitleReceipt>>;
}
export interface ArenaTitleStage {
    readonly level:number;readonly currentTitle:string;readonly nextTitle:string;
    readonly progress:number;readonly target:number;readonly remaining:number;readonly maximum:boolean;
}
export function initialArenaTitleProgress(bestScore=0):ArenaTitleProgress {
    if(!Number.isSafeInteger(bestScore)||bestScore<0)throw Error('Invalid arena title baseline');
    return freezeArenaTitleProgress({version:1,progress:0,bestScore,results:{}});
}
export function freezeArenaTitleProgress(value:ArenaTitleProgress):ArenaTitleProgress {
    return Object.freeze({...value,results:Object.freeze(Object.fromEntries(Object.entries(value.results).map(([id,r])=>[id,Object.freeze({...r})])))});
}
export function validateArenaTitleProgress(value:ArenaTitleProgress,starts:number):void {
    if(!value||value.version!==1||!Number.isSafeInteger(value.progress)||value.progress<0||!Number.isSafeInteger(value.bestScore)||value.bestScore<0||
        !value.results||typeof value.results!=='object'||Array.isArray(value.results))throw Error('Invalid arena title progress');
    let earned=0;
    for(const [id,r]of Object.entries(value.results)){
        if(!/^arena-\d+$/.test(id)||!Number.isSafeInteger(Number(id.slice(6)))||Number(id.slice(6))<1||Number(id.slice(6))>starts||
            !r||!Number.isSafeInteger(r.points)||r.points<0||r.points>value.bestScore||typeof r.cleared!=='boolean'||typeof r.advanced!=='boolean'||r.cleared&&!r.advanced)
            throw Error('Invalid arena title receipt');
        if(r.advanced)earned++;
    }
    if(earned!==value.progress)throw Error('Arena title progress mismatch');
}
/** 只接受实际完成结算的牌局；成功清桌或严格突破个人最高分，二者同时达成也仅记一次。 */
export function settleArenaTitle(value:ArenaTitleProgress,id:string,points:number,cleared:boolean):ArenaTitleProgress|null {
    if(!/^arena-\d+$/.test(id)||!Number.isSafeInteger(points)||points<0||typeof cleared!=='boolean')throw Error('Invalid arena title result');
    const previous=value.results[id];
    if(previous){if(previous.points!==points||previous.cleared!==cleared)throw Error('Arena title result changed');return null;}
    const advanced=cleared||points>value.bestScore,progress=value.progress+(advanced?1:0);
    if(!Number.isSafeInteger(progress))throw Error('Arena title progress overflow');
    return freezeArenaTitleProgress({...value,progress,bestScore:Math.max(value.bestScore,points),results:{...value.results,[id]:{points,cleared,advanced}}});
}

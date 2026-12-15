/** 微信后台“道具1～5”激励视频位；编号按后台名称顺序映射。 */
export const REWARDED_AD_UNITS=Object.freeze({
    magnet:'adunit-bd8c090c7f6639d0',
    remove:'adunit-cb39081f83919323',
    shuffle:'adunit-49ed6f77b58fcd31',
    flip:'adunit-661b0a4cb38d5ead',
    other:'adunit-9bb438d4f854cf31',
});
export function rewardedAdUnitFor(placement:string):string{
    if(placement==='tool-magnet')return REWARDED_AD_UNITS.magnet;
    if(placement==='tool-remove')return REWARDED_AD_UNITS.remove;
    if(placement==='tool-shuffle')return REWARDED_AD_UNITS.shuffle;
    if(placement==='tool-flip')return REWARDED_AD_UNITS.flip;
    return REWARDED_AD_UNITS.other;
}

export interface RewardedAdOutcome {status:'completed'|'canceled'|'failed'|'unsupported'|'requested';error?:unknown;shown?:boolean}
export async function showPlacementAd(placement:string,
    play:(adUnitId:string)=>Promise<RewardedAdOutcome>,
    report:(placement:string,adUnitId:string,error:unknown)=>void):Promise<RewardedAdOutcome>{
    // 微信适配层负责同一实例的 show → load → show。业务层一次只选择一个广告位。
    const id=rewardedAdUnitFor(placement);
    const result=await play(id);
    if(result.status==='failed')report(placement,id,result.error);
    return result;
}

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

/** 非道具入口的专用广告位无填充时，可尝试已在局内使用的广告位。 */
export function rewardedAdFallbackFor(placement:string):string|undefined{
    return placement.startsWith('tool-')?undefined:REWARDED_AD_UNITS.magnet;
}

export interface RewardedAdOutcome {status:'completed'|'canceled'|'failed'|'unsupported'|'requested';error?:unknown;shown?:boolean}
export async function showRewardedWithFallback(placement:string,
    play:(adUnitId:string)=>Promise<RewardedAdOutcome>,
    report:(placement:string,adUnitId:string,error:unknown)=>void):Promise<RewardedAdOutcome>{
    const primary=rewardedAdUnitFor(placement);
    const result=await play(primary);
    if(result.status!=='failed')return result;
    report(placement,primary,result.error);
    // 播放已开始后发生错误，不能突然弹出第二条视频。
    if(result.shown)return result;
    const fallback=rewardedAdFallbackFor(placement);
    if(!fallback||fallback===primary)return result;
    const retry=await play(fallback);
    if(retry.status==='failed')report(placement,fallback,retry.error);
    return retry;
}

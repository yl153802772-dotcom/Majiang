import type { RevivalAdStatus } from './RevivalFlow';

export type RewardedActionResult = 'applied' | 'busy' | 'stale' | 'rejected' | 'canceled' | 'failed' | 'unsupported';
/** 扩槽、翻面共用奖励凭据；完成视频后才提交一次，回调不携带游戏状态。 */
export class RewardedActionFlow {
    private pending = false;
    private active = true;
    constructor(private readonly showAd: (placement: string) => Promise<{ status: RevivalAdStatus }>) {}

    async attempt(placement: string, target: { isCurrent(): boolean; commit(): boolean }): Promise<RewardedActionResult> {
        if (this.pending) return 'busy';
        if (!this.active || !target.isCurrent()) return 'stale';
        this.pending = true;
        try {
            let result: { status: RevivalAdStatus };
            try { result = await this.showAd(placement); } catch { return 'failed'; }
            if (!this.active || !target.isCurrent()) return 'stale';
            if (result.status !== 'completed') return result.status === 'requested' ? 'failed' : result.status;
            try { return target.commit() ? 'applied' : 'rejected'; } catch { return 'rejected'; }
        } finally { this.pending = false; }
    }

    dispose(): void { this.active = false; }
}

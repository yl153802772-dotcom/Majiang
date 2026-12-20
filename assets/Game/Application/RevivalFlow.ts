/** 复活结算编排：纯接口注入，广告和存档由平台适配器负责。 */
import { ENERGY_POLICY } from '../Domain/EnergyPolicy';
export interface RevivalBalance { readonly stars: number; readonly energy: number; }
export type RevivalAdStatus = 'completed' | 'canceled' | 'failed' | 'unsupported' | 'requested';
export interface RevivalTarget {
    isCurrent(): boolean;
    commit(): boolean;
}
export interface RevivalPorts {
    load(): Promise<RevivalBalance | null>;
    save(balance: RevivalBalance, expected?: RevivalBalance): Promise<void>;
    balance?: () => RevivalBalance | null;
    showAd(): Promise<{ status: RevivalAdStatus }>;
}
export type RevivalResult = 'revived-resources' | 'revived-ad' | 'revived-paid-ad' | 'busy' | 'stale' | 'insufficient-resources'
    | 'unavailable' | 'save-failed' | 'refund-failed' | 'rejected' | 'canceled' | 'failed' | 'unsupported';

export class RevivalFlow {
    private balanceValue: RevivalBalance | null = null;
    private pending = false;
    private active = true;
    private locked = false;
    constructor(private readonly ports: RevivalPorts) {}
    get balance(): RevivalBalance | null { return this.locked ? null : this.ports.balance ? this.ports.balance() : this.balanceValue; }
    get usesResources(): boolean { const balance=this.balance;return !!balance && balance.stars >= 1 && balance.energy >= 1; }

    async init(): Promise<void> {
        const value = await this.ports.load() ?? { stars: 0, energy: ENERGY_POLICY.max };
        if (!Number.isSafeInteger(value.stars) || value.stars < 0 || !Number.isSafeInteger(value.energy)
            || value.energy < 0 || value.energy > ENERGY_POLICY.max) throw new Error('Invalid revival wallet');
        if (this.active) { this.balanceValue = Object.freeze({ ...value }); this.locked=false; }
    }

    async attempt(target: RevivalTarget, payment: 'standard' | 'ad-and-resources' = 'standard'): Promise<RevivalResult> {
        if (this.pending) return 'busy';
        if (!this.active || !target.isCurrent()) return 'stale';
        if (!this.balance) return 'unavailable';
        const paidAd = payment === 'ad-and-resources';
        if (paidAd && !this.usesResources) return 'insufficient-resources';
        this.pending = true;
        try {
            if (paidAd || !this.usesResources) {
                let ad: { status: RevivalAdStatus };
                try { ad = await this.ports.showAd(); } catch { return 'failed'; }
                if (!this.active || !target.isCurrent()) return 'stale';
                if (ad.status !== 'completed') return ad.status === 'requested' ? 'failed' : ad.status;
                if (!paidAd) {
                    try { return target.commit() ? 'revived-ad' : 'rejected'; } catch { return 'rejected'; }
                }
            }
            const before = this.balance;
            if (!before) return 'unavailable';
            if (before.stars < 1 || before.energy < 1) return 'insufficient-resources';
            const charged = Object.freeze({ stars: before.stars - 1, energy: before.energy - 1 });
            // 先保存单笔1+1，再提交同一次失败；拒绝/换局时退回完整原余额。
            try { await this.ports.save(charged, before); } catch { return 'save-failed'; }
            let result: RevivalResult = 'stale';
            try {
                if (this.active && target.isCurrent()) result = target.commit() ? 'revived-resources' : 'rejected';
            } catch { result = 'rejected'; }
            if (result === 'revived-resources') {
                this.balanceValue = charged;
                return paidAd ? 'revived-paid-ad' : result;
            }
            try { await this.ports.save(before, charged); } catch {
                // 避免按旧余额再次消费；必须重新载入/修复存档后才能继续资源路径。
                this.balanceValue = null;
                this.locked = true;
                return 'refund-failed';
            }
            return result;
        } finally { this.pending = false; }
    }

    dispose(): void { this.active = false; }
}

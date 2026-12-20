import { sys } from 'cc';
import { FrameworkError, runCleanups } from '../../Kernel/Contracts';
import { asyncOperation } from '../../Kernel/AsyncOperation';
import type { LifecycleScope } from '../../Kernel/LifecycleScope';
export type CapabilityResult = { status: 'completed' | 'requested' | 'canceled' | 'unsupported' | 'failed'; error?: unknown; shown?: boolean };
export interface ShareOptions { title: string; imageUrl?: string; query?: string; }
export interface HttpOptions { method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'; url: string; data?: unknown; headers?: Record<string, string>; timeoutMs?: number; scope?: LifecycleScope; }
export class HttpStatusError extends Error { constructor(readonly status: number) { super('HTTP status ' + status); } }
export interface IPlatformService {
    readonly kind: 'web' | 'wechat' | 'native-unsupported';
    share(options: ShareOptions): Promise<CapabilityResult>;
    showRewardAd(id: string): Promise<CapabilityResult>;
    disposeRewardAds?(): void;
    request<T>(options: HttpOptions): Promise<T>;
    read(key: string): Promise<string | null>;
    write(key: string, value: string): Promise<void>;
}
function getRequestUrl(options: HttpOptions): string {
    if (options.method !== 'GET' || options.data === undefined) return options.url;
    if (!options.data || typeof options.data !== 'object' || Array.isArray(options.data)) throw new Error('GET data must be a query record');
    const query: string[] = [];
    for (const [key, value] of Object.entries(options.data)) {
        if (value === undefined) continue;
        if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) throw new Error('Query values must be scalar');
        query.push(encodeURIComponent(key) + '=' + encodeURIComponent(value === null ? '' : String(value)));
    }
    return options.url + (query.length ? (options.url.includes('?') ? '&' : '?') + query.join('&') : '');
}
interface WxAd {
    onClose(cb: (result?: { isEnded?: boolean }) => void): void;
    offClose(cb: (result?: { isEnded?: boolean }) => void): void;
    onError(cb: (error: unknown) => void): void; offError(cb: (error: unknown) => void): void;
    show(): Promise<void>; load(): Promise<void>; destroy(): void;
}
interface WxApi {
    shareAppMessage?(options: ShareOptions & { fail: (error: unknown) => void }): void;
    createRewardedVideoAd?(options: { adUnitId: string; multiton: boolean; disableFallbackSharePage: boolean }): WxAd | undefined;
    request?(options: { url: string; method: string; data?: unknown; header?: Record<string, string>; timeout: number;
        success: (value: { statusCode: number; data: unknown }) => void; fail: (error: unknown) => void }): void | { abort(): void };
    getStorage?(options: { key: string; success: (value: { data: unknown }) => void; fail: (error: { errMsg?: string }) => void }): void;
    setStorage?(options: { key: string; data: string; success: () => void; fail: (error: unknown) => void }): void;
}
function wxApi(): WxApi | undefined { return (globalThis as unknown as { wx?: WxApi }).wx; }
class WebAdapter implements IPlatformService {
    readonly kind: IPlatformService['kind'];
    constructor() { this.kind = sys.isNative ? 'native-unsupported' : 'web'; }
    async share(_options: ShareOptions): Promise<CapabilityResult> { return { status: 'unsupported' }; }
    async showRewardAd(_id: string): Promise<CapabilityResult> { return { status: 'unsupported' }; }
    async request<T>(options: HttpOptions): Promise<T> {
        if (typeof fetch === 'undefined') throw new Error('HTTP unsupported on this platform');
        return asyncOperation<T>((resolve, reject) => {
            const controller = new AbortController();
            void fetch(getRequestUrl(options), { method: options.method, headers: options.headers,
                body: options.method === 'GET' || options.data === undefined ? undefined : JSON.stringify(options.data),
                signal: controller.signal }).then(async response => {
                if (!response.ok) throw new HttpStatusError(response.status);
                return response.status === 204 ? undefined as T : await response.json() as T;
            }).then(resolve, reject);
            return () => controller.abort();
        }, { scope: options.scope, timeoutMs: options.timeoutMs ?? 8000 });
    }
    async read(key: string): Promise<string | null> { return sys.localStorage.getItem(key); }
    async write(key: string, value: string): Promise<void> { sys.localStorage.setItem(key, value); }
}
type AdAttempt = {
    finish(result: CapabilityResult): void;
    phase: 'firstShow' | 'loading' | 'retryShow' | 'playing';
    closeReceipt?: CapabilityResult;
    eventTimer?: ReturnType<typeof setTimeout>;
};
type CachedAd = {
    ad: WxAd;
    close(result?: { isEnded?: boolean }): void;
    error(error: unknown): void;
    pending?: AdAttempt;
};
class WechatAdapter implements IPlatformService {
    readonly kind = 'wechat' as const;
    private adPending = false;
    private readonly ads = new Map<string, CachedAd>();
    private getAd(id: string): CachedAd {
        const existing = this.ads.get(id);
        if (existing) return existing;
        // 单例模式（multiton: false）：由微信按 adUnitId 全局复用原生广告组件，
        // 避免 iOS 高性能模式下反复创建/销毁多例触发原生视频播放器泄漏与报错。
        const ad = wxApi()!.createRewardedVideoAd!({ adUnitId: id, multiton: false, disableFallbackSharePage: true });
        if (!ad) throw Error('Rewarded video component unavailable');
        const slot: CachedAd = {
            ad,
            close: result => {
                const attempt = slot.pending;
                if (!attempt || attempt.phase === 'loading' || attempt.closeReceipt) return;
                attempt.closeReceipt = { status: result?.isEnded === true ? 'completed' : 'canceled' };
                if (attempt.phase === 'playing') attempt.finish(attempt.closeReceipt);
            },
            error: error => {
                const attempt = slot.pending;
                // 展示成功后，SDK 仍可能报告自动拉取的错误，继续等待本条视频的关闭回执。
                if (!attempt || attempt.phase === 'playing' || attempt.eventTimer !== undefined) return;
                attempt.eventTimer = setTimeout(() => {
                    attempt.finish({ status: 'failed', error });
                    this.retireUncertainAd(id, slot);
                }, attempt.phase === 'loading' ? 15000 : 1500);
            },
        };
        try {
            ad.onClose(slot.close);
            ad.onError(slot.error);
        } catch (error) {
            this.retireUncertainAd(id, slot);
            throw error;
        }
        this.ads.set(id, slot);
        return slot;
    }

    private releaseAd(id: string, slot: CachedAd): void {
        if (this.ads.get(id) === slot) this.ads.delete(id);
        slot.pending?.finish({ status: 'failed', error: Error('Ad disposed') });
        // 单例模式下仅解绑监听、不调用 destroy()，防止中断微信底层共享 VideoPlayer 状态。
        runCleanups('Rewarded ad listener cleanup failed', [
            () => slot.ad.offClose(slot.close), () => slot.ad.offError(slot.error),
        ]);
    }

    private retireUncertainAd(id: string, slot: CachedAd): void {
        // 超时后解绑这次不确定的监听引用，避免迟到回执被下一次观看消费。
        try { this.releaseAd(id, slot); }
        catch (error) { console.warn('[RewardAd] instance cleanup failed', error); }
    }

    disposeRewardAds(): void {
        runCleanups('Rewarded ad disposal failed', Array.from(this.ads, ([id, slot]) => () => this.releaseAd(id, slot)));
    }
    async share(options: ShareOptions): Promise<CapabilityResult> {
        if (!wxApi()?.shareAppMessage) return { status: 'unsupported' };
        // WeChat does not offer a reliable share-success receipt; never issue rewards here.
        try { wxApi()!.shareAppMessage!({ ...options, fail: () => {} }); return { status: 'requested' }; }
        catch (error) { return { status: 'failed', error }; }
    }
    showRewardAd(id: string): Promise<CapabilityResult> {
        if (!wxApi()?.createRewardedVideoAd) return Promise.resolve({ status: 'unsupported' });
        if (this.adPending || !id) return Promise.resolve({ status: 'failed', error: Error('Ad busy or unconfigured') });
        let slot: CachedAd;
        try { slot = this.getAd(id); }
        catch (error) { return Promise.resolve({ status: 'failed', error }); }
        this.adPending = true;
        return new Promise(resolve => {
            let settled = false;
            let watchdog: ReturnType<typeof setTimeout>;
            const clearEvent = () => {
                if (attempt.eventTimer !== undefined) clearTimeout(attempt.eventTimer);
                attempt.eventTimer = undefined;
            };
            const attempt: AdAttempt = {
                phase: 'firstShow',
                finish: result => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(watchdog);
                    clearEvent();
                    slot.pending = undefined;
                    this.adPending = false;
                    resolve(result);
                },
            };
            slot.pending = attempt;
            const fail = (error: unknown) => attempt.finish({ status: 'failed', error, shown: attempt.phase === 'playing' });
            watchdog = setTimeout(() => {
                fail(Error('Ad callback timed out'));
                this.retireUncertainAd(id, slot);
            }, 120000);
            const play = async () => {
                try { await slot.ad.show(); }
                catch {
                    if (settled) return;
                    clearEvent();
                    attempt.closeReceipt = undefined;
                    attempt.phase = 'loading';
                    // 创建和关闭时由 SDK 自动拉取。首次展示被拒后才手动加载一次。
                    await slot.ad.load();
                    if (settled) return;
                    clearEvent();
                    attempt.phase = 'retryShow';
                    await slot.ad.show();
                }
                if (settled) return;
                clearEvent();
                attempt.phase = 'playing';
                if (attempt.closeReceipt) attempt.finish(attempt.closeReceipt);
            };
            void play().catch(fail);
        });
    }
    request<T>(options: HttpOptions): Promise<T> {
        return asyncOperation<T>((resolve, reject) => {
            const wx = wxApi();
            if (!wx?.request) { reject(new Error('wx.request unavailable')); return; }
            const task = wx.request({ url: getRequestUrl(options), method: options.method, data: options.method === 'GET' ? undefined : options.data, header: options.headers,
                timeout: options.timeoutMs ?? 8000,
                success: result => result.statusCode >= 200 && result.statusCode < 300 ? resolve(result.statusCode === 204 ? undefined as T : result.data as T)
                    : reject(new HttpStatusError(result.statusCode)), fail: reject });
            return () => task?.abort();
        }, { scope: options.scope, timeoutMs: options.timeoutMs ?? 8000 });
    }
    read(key: string): Promise<string | null> {
        return new Promise((resolve, reject) => {
            const wx = wxApi();
            if (!wx?.getStorage) { reject(new Error('Storage unsupported')); return; }
            wx.getStorage({ key, success: result => typeof result.data === 'string' ? resolve(result.data)
                : reject(new Error('Storage is not a string')),
                fail: error => /not found|不存在/i.test(error.errMsg ?? '') ? resolve(null) : reject(error) });
        });
    }
    write(key: string, value: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const wx = wxApi();
            if (!wx?.setStorage) { reject(new Error('Storage unsupported')); return; }
            wx.setStorage({ key, data: value, success: resolve, fail: reject });
        });
    }
}
export class PlatformManager {
    private static instance = new PlatformManager();
    static get Instance(): PlatformManager { return this.instance; }
    private service?: IPlatformService;
    get adapter(): IPlatformService {
        if (!this.service) this.service = sys.platform === sys.Platform.WECHAT_GAME && wxApi() ? new WechatAdapter() : new WebAdapter();
        return this.service;
    }
    setAdapter(adapter: IPlatformService): void { this.service = adapter; }
}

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
    adUnitId: string;
    close(result?: { isEnded?: boolean }): void;
    error(error: unknown): void;
    pending?: AdAttempt;
};
class WechatAdapter implements IPlatformService {
    readonly kind = 'wechat' as const;
    private adPending = false;
    // 微信小游戏 multiton: false 返回全小游戏共享的全局单例；按实际 WxAd 实例去重绑定监听，
    // 避免多广告位切换时重复绑定 onClose/onError 触发微信警告或重复回调。
    private readonly bindings = new Map<WxAd, CachedAd>();
    private activeSlot?: CachedAd;
    private getAd(id: string): CachedAd {
        if (this.activeSlot && this.activeSlot.adUnitId === id && this.bindings.has(this.activeSlot.ad)) {
            return this.activeSlot;
        }
        const ad = wxApi()!.createRewardedVideoAd!({ adUnitId: id, multiton: false, disableFallbackSharePage: true });
        if (!ad) throw Error('Rewarded video component unavailable');
        const existing = this.bindings.get(ad);
        if (existing) {
            existing.adUnitId = id;
            this.activeSlot = existing;
            return existing;
        }
        const slot: CachedAd = {
            ad,
            adUnitId: id,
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
                    this.retireUncertainAd(slot);
                }, attempt.phase === 'loading' ? 15000 : 1500);
            },
        };
        try {
            ad.onClose(slot.close);
            ad.onError(slot.error);
        } catch (error) {
            this.retireUncertainAd(slot);
            throw error;
        }
        this.bindings.set(ad, slot);
        this.activeSlot = slot;
        return slot;
    }

    private releaseAd(slot: CachedAd): void {
        if (this.activeSlot === slot) this.activeSlot = undefined;
        if (this.bindings.get(slot.ad) === slot) this.bindings.delete(slot.ad);
        slot.pending?.finish({ status: 'failed', error: Error('Ad disposed') });
        // 单例模式下仅解绑监听、不调用 destroy()，防止中断微信底层共享 VideoPlayer 状态。
        runCleanups('Rewarded ad listener cleanup failed', [
            () => slot.ad.offClose(slot.close), () => slot.ad.offError(slot.error),
        ]);
    }

    private retireUncertainAd(slot: CachedAd): void {
        // 超时后解绑这次不确定的监听引用，避免迟到回执被下一次观看消费。
        try { this.releaseAd(slot); }
        catch (error) { console.warn('[RewardAd] instance cleanup failed', error); }
    }

    disposeRewardAds(): void {
        const slots = Array.from(this.bindings.values());
        this.activeSlot = undefined;
        runCleanups('Rewarded ad disposal failed', slots.map(slot => () => this.releaseAd(slot)));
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
                this.retireUncertainAd(slot);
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

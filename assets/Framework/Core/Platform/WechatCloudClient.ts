/** 中文注释：全项目唯一的微信云开发环境 ID，供世界榜、普通关云存档、每日挑战和擂台周榜共用。 */
export const WORLD_CLOUD_ENV_ID = 'curly-swordfish-d0fg5hnq69a77751';

export interface WechatCloudApi {
    init(options: { env: string }): void;
    callFunction(options: {
        name: string;
        data: unknown;
        success: (value: { result?: unknown }) => void;
        fail: (error: unknown) => void;
    }): void;
}

export interface WechatCloudCallOptions {
    readonly name: string;
    readonly data: unknown;
    readonly timeoutMs?: number;
    readonly timeoutMessage?: string;
    readonly unavailableMessage?: string;
}

let initializedCloud: WechatCloudApi | null = null;

/** 确保当前微信云实例只初始化一次；单测替换 globalThis.wx.cloud 时会自动重新绑定。 */
export function ensureWechatCloud(unavailableMessage = '微信云开发不可用'): WechatCloudApi {
    const api = (globalThis as { wx?: { cloud?: WechatCloudApi } }).wx?.cloud;
    if (!api || !WORLD_CLOUD_ENV_ID) throw Error(unavailableMessage);
    if (initializedCloud !== api) {
        api.init({ env: WORLD_CLOUD_ENV_ID });
        initializedCloud = api;
    }
    return api;
}

/** 统一微信云函数调用入口：自动单次初始化 + 超时兜底 + 防迟到回调重入。 */
export function callWechatCloud<T = unknown>(options: WechatCloudCallOptions): Promise<T> {
    const {
        name,
        data,
        timeoutMs = 12000,
        timeoutMessage = '云服务连接超时，请重试',
        unavailableMessage = '微信云开发不可用',
    } = options;
    return new Promise<T>((resolve, reject) => {
        let api: WechatCloudApi;
        try {
            api = ensureWechatCloud(unavailableMessage);
        } catch (error) {
            reject(error);
            return;
        }
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(Error(timeoutMessage));
        }, timeoutMs);
        const finish = (fn: () => void): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            fn();
        };
        try {
            api.callFunction({
                name,
                data,
                success: value => finish(() => resolve(value.result as T)),
                fail: error => finish(() => reject(error)),
            });
        } catch (error) {
            finish(() => reject(error));
        }
    });
}

/**
 * 远程装扮 Bundle（game-cosmetics）按需加载与显存互斥管理器。
 *
 * 显存硬约束（<= 1.2 MB）：
 * - 局内组合（1 桌布 + special_tiles_v1 + 1 牌背 + 1 色板）：峰值约 1,023,360 B（< 1.2 MB）。
 * - 头像框/榜纹图集（avatar_frames_v1）：约 235,296 B，严禁与局内组合同时驻留。
 * - 进入对局前释放 UI/衣橱/排行榜图集；离桌回首页或打开排行榜/衣橱前释放局内装扮。
 * - 释放前先执行已注册的引用解绑回调（SpriteFrame/Material 归位），再 dispose Scope 并清理 LRU。
 */

import { SpriteAtlas, SpriteFrame, Texture2D } from 'cc';
import { LifecycleScope } from '../../Framework/Kernel/LifecycleScope';
import { ResManager } from '../../Framework/Core/ResManager';
import { findCosmeticItem } from '../Domain/CosmeticCatalog';
import type { CosmeticItemDef, CosmeticSlot } from '../Domain/CosmeticCatalog';

export const COSMETICS_BUNDLE = 'game-cosmetics';
export const SPECIAL_TILES_ATLAS_PATH = 'SpecialTiles/special_tiles_v1';
export const AVATAR_FRAMES_ATLAS_PATH = 'AvatarFrames/avatar_frames_v1';

export interface GameplayCosmeticAssets {
    readonly tileBackId: string;
    readonly tableBgId: string;
    readonly tileBackTexture: Texture2D | null;
    readonly tileBackPalette: Texture2D | null;
    readonly tableBgFrame: SpriteFrame | null;
    readonly specialTilesAtlas: SpriteAtlas | null;
}

export interface WardrobePreviewAsset {
    readonly slot: CosmeticSlot;
    readonly itemId: string;
    readonly spriteFrame: SpriteFrame | null;
    readonly texture: Texture2D | null;
}

async function safeLoad<T extends Texture2D | SpriteFrame | SpriteAtlas>(
    scope: LifecycleScope,
    path: string,
    type: new () => T,
): Promise<T | null> {
    try {
        return (await ResManager.Instance.acquire(path, type, {
            bundle: COSMETICS_BUNDLE, scope, evictWhenUnused: true,
        })).value;
    } catch (error) {
        console.warn(`[CosmeticsLoader] remote asset unavailable: ${COSMETICS_BUNDLE}/${path}`, error);
        return null;
    }
}

export class CosmeticsLoader {
    private static _instance: CosmeticsLoader | null = null;
    static get Instance(): CosmeticsLoader {
        if (!this._instance) this._instance = new CosmeticsLoader();
        return this._instance;
    }

    private gameplayScope: LifecycleScope | null = null;
    private gameplayKey = '';
    private gameplayAssets: GameplayCosmeticAssets | null = null;
    private gameplayToken = 0;
    private readonly gameplayDetachHooks = new Set<() => void>();

    private uiScope: LifecycleScope | null = null;
    private avatarAtlas: SpriteAtlas | null = null;
    private uiToken = 0;
    private readonly uiDetachHooks = new Set<() => void>();

    private previewScope: LifecycleScope | null = null;
    private previewToken = 0;
    private readonly previewDetachHooks = new Set<() => void>();

    /** 注册局内引用解绑回调（在局内显存释放前清空 Sprite/Material 引用）。 */
    onBeforeReleaseGameplay(hook: () => void): () => void {
        this.gameplayDetachHooks.add(hook);
        return () => { this.gameplayDetachHooks.delete(hook); };
    }

    /** 注册 UI（排行榜/衣橱头像框）引用解绑回调。 */
    onBeforeReleaseUi(hook: () => void): () => void {
        this.uiDetachHooks.add(hook);
        return () => { this.uiDetachHooks.delete(hook); };
    }

    /** 注册衣橱预览引用解绑回调。 */
    onBeforeReleasePreview(hook: () => void): () => void {
        this.previewDetachHooks.add(hook);
        return () => { this.previewDetachHooks.delete(hook); };
    }

    get currentGameplayAssets(): GameplayCosmeticAssets | null {
        return this.gameplayAssets;
    }

    get currentAvatarAtlas(): SpriteAtlas | null {
        return this.avatarAtlas;
    }

    /** 加载局内三件套（牌背+色板、桌布、花牌/生肖图集）；调用时自动释放 UI/衣橱显存保证互斥。 */
    async loadGameplaySet(tileBackId: string, tableBgId: string): Promise<GameplayCosmeticAssets | null> {
        const key = `${tileBackId}|${tableBgId}`;
        if (this.gameplayAssets && this.gameplayKey === key && this.gameplayScope && this.gameplayScope.isActive) {
            return this.gameplayAssets;
        }
        const token = ++this.gameplayToken;
        // 严格互斥：先释放排行榜/衣橱图集与预览纹理，再加载局内装扮。
        this.releaseUiCosmetics();
        this.releaseGameplaySet(false);

        const scope = new LifecycleScope();
        const tileDef = findCosmeticItem('tileBack', tileBackId);
        const bgDef = findCosmeticItem('tableBg', tableBgId);

        const [tileBackTexture, tileBackPalette, tableBgFrame, specialTilesAtlas] = await Promise.all([
            tileDef?.texturePath ? safeLoad(scope, tileDef.texturePath, Texture2D) : Promise.resolve(null),
            tileDef?.palettePath ? safeLoad(scope, tileDef.palettePath, Texture2D) : Promise.resolve(null),
            bgDef?.spriteFramePath ? safeLoad(scope, bgDef.spriteFramePath, SpriteFrame) : Promise.resolve(null),
            safeLoad(scope, SPECIAL_TILES_ATLAS_PATH, SpriteAtlas),
        ]);

        if (token !== this.gameplayToken) {
            scope.dispose();
            ResManager.Instance.clearExpiredLRU();
            return null;
        }

        const assets: GameplayCosmeticAssets = Object.freeze({
            tileBackId,
            tableBgId,
            tileBackTexture,
            tileBackPalette,
            tableBgFrame,
            specialTilesAtlas,
        });
        this.gameplayScope = scope;
        this.gameplayKey = key;
        this.gameplayAssets = assets;
        return assets;
    }

    /** 加载头像框/榜纹图集（供排行榜与衣橱复用）；调用前自动释放局内装扮确保显存互斥。 */
    async loadAvatarFramesAtlas(): Promise<SpriteAtlas | null> {
        if (this.avatarAtlas && this.uiScope && this.uiScope.isActive) {
            return this.avatarAtlas;
        }
        const token = ++this.uiToken;
        this.releaseGameplaySet();
        this.releaseUiAtlasOnly();

        const scope = new LifecycleScope();
        const atlas = await safeLoad(scope, AVATAR_FRAMES_ATLAS_PATH, SpriteAtlas);
        if (token !== this.uiToken) {
            scope.dispose();
            ResManager.Instance.clearExpiredLRU();
            return null;
        }
        if (!atlas) {
            scope.dispose();
            return null;
        }
        this.uiScope = scope;
        this.avatarAtlas = atlas;
        return atlas;
    }

    /** 加载衣橱单项预览资源；每次切换预览前立即释放上一项预览，避免多张桌布/图集同时驻留。 */
    async loadWardrobePreview(def: CosmeticItemDef): Promise<WardrobePreviewAsset | null> {
        const token = ++this.previewToken;
        this.releaseGameplaySet();
        this.releasePreviewOnly();

        // 头像框 / 榜纹直接复用 avatar_frames_v1
        if ((def.slot === 'avatarFrame' || def.slot === 'rankBanner') && def.atlasFrame) {
            const atlas = await this.loadAvatarFramesAtlas();
            if (token !== this.previewToken) return null;
            return {
                slot: def.slot,
                itemId: def.id,
                spriteFrame: atlas?.getSpriteFrame(def.atlasFrame) ?? null,
                texture: null,
            };
        }

        const scope = new LifecycleScope();
        let spriteFrame: SpriteFrame | null = null;
        let texture: Texture2D | null = null;

        if (def.slot === 'blessingSkin' && def.atlasFrame) {
            const atlas = await safeLoad(scope, SPECIAL_TILES_ATLAS_PATH, SpriteAtlas);
            spriteFrame = atlas?.getSpriteFrame(def.atlasFrame) ?? null;
        } else if (def.spriteFramePath) {
            spriteFrame = await safeLoad(scope, def.spriteFramePath, SpriteFrame);
        } else if (def.texturePath) {
            texture = await safeLoad(scope, def.texturePath, Texture2D);
        }

        if (token !== this.previewToken) {
            scope.dispose();
            ResManager.Instance.clearExpiredLRU();
            return null;
        }
        this.previewScope = scope;
        return { slot: def.slot, itemId: def.id, spriteFrame, texture };
    }

    /** 释放局内装扮显存（回大厅、切衣橱、开排行榜前调用）。 */
    releaseGameplaySet(bumpToken = true): void {
        if (bumpToken) this.gameplayToken++;
        for (const hook of Array.from(this.gameplayDetachHooks)) {
            try { hook(); } catch (error) { console.error('[CosmeticsLoader] gameplay detach hook failed', error); }
        }
        this.gameplayAssets = null;
        this.gameplayKey = '';
        if (this.gameplayScope) {
            this.gameplayScope.dispose();
            this.gameplayScope = null;
            ResManager.Instance.clearExpiredLRU();
        }
    }

    private releasePreviewOnly(): void {
        for (const hook of Array.from(this.previewDetachHooks)) {
            try { hook(); } catch (error) { console.error('[CosmeticsLoader] preview detach hook failed', error); }
        }
        if (this.previewScope) {
            this.previewScope.dispose();
            this.previewScope = null;
            ResManager.Instance.clearExpiredLRU();
        }
    }

    private releaseUiAtlasOnly(): void {
        for (const hook of Array.from(this.uiDetachHooks)) {
            try { hook(); } catch (error) { console.error('[CosmeticsLoader] ui detach hook failed', error); }
        }
        this.avatarAtlas = null;
        if (this.uiScope) {
            this.uiScope.dispose();
            this.uiScope = null;
            ResManager.Instance.clearExpiredLRU();
        }
    }

    /** 释放排行榜与衣橱占用的远程纹理/图集。 */
    releaseUiCosmetics(): void {
        this.uiToken++;
        this.previewToken++;
        this.releasePreviewOnly();
        this.releaseUiAtlasOnly();
    }

    /** 释放所有远程装扮资源。 */
    releaseAll(): void {
        this.releaseGameplaySet();
        this.releaseUiCosmetics();
    }
}

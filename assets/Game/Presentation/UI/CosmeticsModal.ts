/**
 * V1.1 M4 装扮衣橱弹窗（B·云阁展示版，预制体优先的 2D UI，严格遵守显存互斥与预览即放）。
 *
 * 显存规则：
 * - 打开或切换预览项时仅通过 CosmeticsLoader.loadWardrobePreview 加载单项远程预览资源；
 * - 注册 onBeforeReleasePreview / onBeforeReleaseUi 解绑钩子，释放前先清空 SpriteFrame 并销毁临时包装帧；
 * - 关闭弹窗时调用 CosmeticsLoader.releaseUiCosmetics() 释放所有衣橱与图集显存。
 */

import { BlockInputEvents, Color, Graphics, Label, Node, Prefab, Sprite, SpriteAtlas, SpriteFrame, UITransform, instantiate, isValid } from 'cc';
import { LifecycleScope } from '../../../Framework/Kernel/LifecycleScope';
import { ResManager } from '../../../Framework/Core/ResManager';
import { CosmeticsLoader } from '../CosmeticsLoader';
import {
    COSMETIC_SLOTS,
    COSMETIC_SLOT_LABELS,
    COSMETIC_TRIAL_ROUNDS,
    activeTrialForSlot,
    cosmeticsForSlot,
    effectiveCosmeticId,
    isCosmeticUnlocked,
} from '../../Domain/CosmeticCatalog';
import type {
    CosmeticItemDef,
    CosmeticSlot,
    CosmeticUnlockProgress,
    CosmeticsState,
} from '../../Domain/CosmeticCatalog';
import { createGraphicsNode, createLabelNode, createUiNode, drawPanel, hexColor } from './HudView';

export interface CosmeticsModalHost {
    readonly state: () => CosmeticsState;
    readonly progress: () => CosmeticUnlockProgress;
    readonly equip: (slot: CosmeticSlot, itemId: string) => Promise<boolean>;
    readonly trialWithAd: (slot: CosmeticSlot, itemId: string) => Promise<boolean>;
    readonly onClose: () => void;
    readonly showToast: (message: string) => void;
}

const MODAL_W = 632;
const MODAL_H = 1020;

export class CosmeticsModal {
    private readonly scope: LifecycleScope;
    private readonly root: Node;
    private readonly resourceScope: LifecycleScope;
    private readonly fallbackRoot: Node;
    private readonly tabNodes = new Map<CosmeticSlot, { node: Node; bg?: Graphics; activeArt?: Node; label: Label; artText?: Sprite }>();
    private previewSprite: Sprite;
    private previewFallback: Label;
    private previewTitle: Label;
    private previewStatus: Label;
    private previewHint: Label;
    private gridRoot: Node;
    private actionNode: Node;
    private readonly actionBg: Graphics;
    private actionLabel: Label;
    private actionSprite: Sprite | null = null;
    private actionTrialArt: Node | null = null;
    private playIcon: Node | null = null;
    private readonly itemBackgrounds: Sprite[] = [];
    private readonly styles = new Map<string, SpriteFrame>();
    private prefabMode = false;
    private contentRoot: Node | null = null;
    private artRoot: Node | null = null;
    private footerHint: Node;

    private activeSlot: CosmeticSlot = 'tileBack';
    private selectedId = '';
    private previewToken = 0;
    private tempSpriteFrame: SpriteFrame | null = null;
    private busy = false;
    private disposed = false;

    constructor(parent: Node, parentScope: LifecycleScope, private readonly host: CosmeticsModalHost) {
        this.scope = parentScope.child();
        // 资源作用域先注册，清理回调最后注册：先解绑/销毁节点，后归还预制体资源。
        this.resourceScope = this.scope.child();
        this.root = createUiNode(parent, 'CosmeticsModal', MODAL_W, MODAL_H);

        // 全屏点击阻挡层（命名 ModalBlocker，自动跟随 FunctionalPages.resize() 适配屏幕尺寸）
        const blocker = createUiNode(this.root, 'ModalBlocker', 1440, 2560);
        blocker.addComponent(BlockInputEvents);
        const shade = blocker.addComponent(Graphics);
        shade.fillColor = new Color(8, 24, 48, 210);
        shade.rect(-720, -1280, 1440, 2560);
        shade.fill();

        const root = this.fallbackRoot = createUiNode(this.root, 'ProceduralFallback', MODAL_W, MODAL_H);
        root.active = false;

        const panel = createGraphicsNode(root, 'Card', MODAL_W, MODAL_H);
        drawPanel(panel, MODAL_W, MODAL_H, '#F6FBFF', '#6AADEB', 30);
        panel.node.addComponent(BlockInputEvents);

        // 标题与关闭按钮
        const title = createLabelNode(root, 'Title', '云端装扮', 34, hexColor('#173C6A'), 320, 52);
        title.isBold = true;
        title.node.setPosition(0, 484, 0);

        const closeBtn = createUiNode(root, 'BtnClose', 58, 58);
        closeBtn.setPosition(266, 460, 0);
        drawPanel(closeBtn.addComponent(Graphics), 58, 58, '#E6F3FF', '#8AC2F0', 29);
        const closeLabel = createLabelNode(closeBtn, 'Label', '✕', 28, hexColor('#1E4E82'), 50, 50);
        closeLabel.isBold = true;
        closeBtn.on(Node.EventType.TOUCH_END, () => {
            if (!this.busy) this.host.onClose();
        });

        // 5 分类页签
        const tabW = 112;
        const tabGap = 6;
        const totalTabW = COSMETIC_SLOTS.length * tabW + (COSMETIC_SLOTS.length - 1) * tabGap;
        const startX = -totalTabW / 2 + tabW / 2;
        COSMETIC_SLOTS.forEach((slot, idx) => {
            const tab = createUiNode(root, 'Tab_' + slot, tabW, 48);
            tab.setPosition(startX + idx * (tabW + tabGap), 392, 0);
            const bg = tab.addComponent(Graphics);
            const label = createLabelNode(tab, 'Label', COSMETIC_SLOT_LABELS[slot], 22, hexColor('#1C4674'), tabW - 8, 42);
            label.isBold = true;
            this.tabNodes.set(slot, { node: tab, bg, label });
            tab.on(Node.EventType.TOUCH_END, () => {
                if (this.busy || this.activeSlot === slot) return;
                this.selectSlot(slot);
            });
        });

        // 预览区
        const previewCard = createUiNode(root, 'PreviewCard', 576, 380);
        previewCard.setPosition(0, 190, 0);
        drawPanel(previewCard.addComponent(Graphics), 576, 380, '#EAF5FF', '#A7D3F5', 22);

        const previewBox = createUiNode(previewCard, 'PreviewBox', 188, 188);
        previewBox.setPosition(0, 50, 0);
        drawPanel(previewBox.addComponent(Graphics), 188, 188, '#DCEEFF', '#96C5EE', 18);

        const previewImgNode = createUiNode(previewBox, 'PreviewImage', 188, 188);
        const previewSprite = this.previewSprite = previewImgNode.addComponent(Sprite);
        previewSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        previewSprite.trim = false;

        const previewFallback = this.previewFallback = createLabelNode(previewBox, 'PreviewFallback', '加载预览…', 20, hexColor('#3A628B'), 176, 72);
        previewFallback.enableWrapText = true;

        const previewTitle = this.previewTitle = createLabelNode(previewCard, 'PreviewTitle', '', 30, hexColor('#163B68'), 390, 46);
        previewTitle.isBold = true;
        previewTitle.horizontalAlign = Label.HorizontalAlign.CENTER;
        previewTitle.node.setPosition(0, -90, 0);

        const previewStatus = this.previewStatus = createLabelNode(previewCard, 'PreviewStatus', '', 22, hexColor('#9A6114'), 428, 34);
        previewStatus.horizontalAlign = Label.HorizontalAlign.CENTER;
        previewStatus.node.setPosition(0, -139, 0);

        const previewHint = this.previewHint = createLabelNode(previewCard, 'PreviewHint', '', 21, hexColor('#375E86'), 550, 48);
        previewHint.horizontalAlign = Label.HorizontalAlign.CENTER;
        previewHint.verticalAlign = Label.VerticalAlign.TOP;
        previewHint.enableWrapText = true;
        previewHint.node.setPosition(0, -177, 0);

        // 2 列 × 3 行装扮列表区
        this.gridRoot = createUiNode(root, 'ItemGrid', 576, 264);
        this.gridRoot.setPosition(0, -163, 0);

        // 底部主操作按钮
        const actionNode = this.actionNode = createUiNode(root, 'ActionButton', 500, 94);
        actionNode.setPosition(0, -382, 0);
        this.actionBg = actionNode.addComponent(Graphics);
        this.actionLabel = createLabelNode(actionNode, 'Label', '', 26, hexColor('#173C6A'), 400, 60);
        this.actionLabel.isBold = true;
        actionNode.on(Node.EventType.TOUCH_END, () => {
            void this.handlePrimaryAction();
        });

        this.footerHint = createLabelNode(root, 'FooterHint', '选择装扮查看预览', 20, hexColor('#375E86'), 350, 34).node;
        this.footerHint.setPosition(0, -465, 0);
        previewBox.on(Node.EventType.TOUCH_END, () => this.retryPreview());

        // 注册显存释放前解绑钩子，确保无悬空 SpriteFrame 引用
        this.scope.add(CosmeticsLoader.Instance.onBeforeReleasePreview(() => this.detachPreview()));
        this.scope.add(CosmeticsLoader.Instance.onBeforeReleaseUi(() => this.detachPreview()));
        this.scope.add(() => this.cleanup());
        const loading = createLabelNode(this.root, 'Loading', '正在打开装扮…', 24, hexColor('#FFFFFF'), 400, 60);
        loading.cacheMode = Label.CacheMode.NONE;
        void this.loadPrefab(loading.node);
    }

    private async loadPrefab(loading: Node): Promise<void> {
        let candidate: Node | null = null;
        try {
            const [handle, atlasHandle] = await Promise.all([
                ResManager.Instance.acquire('Prefabs/Pages/CosmeticsPage', Prefab, {
                    bundle: 'game-home', scope: this.resourceScope, timeoutMs: 10000, evictWhenUnused: true,
                }),
                ResManager.Instance.acquire('Textures/wardrobe_atlas', SpriteAtlas, {
                    bundle: 'game-home', scope: this.resourceScope, timeoutMs: 10000, evictWhenUnused: true,
                }).catch(() => null),
            ]);
            if (!this.scope.isActive || this.disposed) return;
            const wardrobeAtlas = atlasHandle?.value ?? null;
            const atlasFrame = (name: string): SpriteFrame | null => {
                const f = wardrobeAtlas?.getSpriteFrame(name) ?? wardrobeAtlas?.getSpriteFrame(name + '.png') ?? null;
                if (f) f.packable = false;
                return f;
            };
            candidate = instantiate(handle.value);
            const content = candidate.getChildByName('Content');
            const requireNode = (p: string): Node => {
                const n = content?.getChildByPath(p);
                if (!n) throw new Error('Missing wardrobe node: Content/' + p);
                return n;
            };
            const requireLabel = (p: string): Label => {
                const label = requireNode(p).getComponent(Label);
                if (!label) throw new Error('Missing wardrobe Label: ' + p);
                return label;
            };
            const sprite = requireNode('PreviewCard/PreviewBox/PreviewImage').getComponent(Sprite);
            const action = requireNode('Art/ActionBackground').getComponent(Sprite);
            const prefabBlocker = candidate.getChildByName('ModalBlocker');
            if (!sprite || sprite.spriteFrame || !action || !prefabBlocker?.getComponent(BlockInputEvents)) {
                throw new Error('Invalid wardrobe prefab preview/blocker');
            }
            const labels = {
                title: requireLabel('PreviewCard/PreviewTitle'), status: requireLabel('PreviewCard/PreviewStatus'),
                hint: requireLabel('PreviewCard/PreviewHint'), fallback: requireLabel('PreviewCard/PreviewBox/PreviewFallback'),
                action: requireLabel('ActionButton/Label'),
            };
            requireLabel('Title');
            const grid = requireNode('ItemGrid');
            const size = grid.getComponent(UITransform)?.contentSize;
            if (size?.width !== 576 || size.height !== 264) throw new Error('Wardrobe B grid must be 576x264');
            const tabs = COSMETIC_SLOTS.map(slot => ({ slot, node: requireNode('Tabs/Tab_' + slot),
                label: requireLabel('Tabs/Tab_' + slot + '/Label'), art: requireNode('Art/ActiveTab_' + slot) }));
            const backgrounds = Array.from({ length: 6 }, (_, i) => {
                const bg = requireNode('Art/ItemBackgrounds/Item_' + i).getComponent(Sprite);
                if (!bg) throw new Error('Missing wardrobe item background');
                return bg;
            });
            const styleNames = ['wardrobe_item_normal', 'wardrobe_item_selected', 'wardrobe_item_equipped',
                'wardrobe_btn_gold', 'wardrobe_btn_blue', 'wardrobe_btn_disabled'];
            const palette = styleNames.map(name => {
                const frame = requireNode('StyleResources/' + name).getComponent(Sprite)?.spriteFrame;
                if (!frame) throw new Error('Missing wardrobe style: ' + name);
                frame.packable = false;
                return { name, frame };
            });
            const close = requireNode('BtnClose'), actionNode = requireNode('ActionButton');
            const playIcon = requireNode('Art/PlayIcon');
            const footer = requireNode('FooterHint');
            requireNode('Card');
            requireNode('Art/PreviewBackdrop');
            requireNode('Art/PreviewStage');

            this.root.addChild(candidate);
            candidate.setPosition(0, 0, 0);
            // 维持 FunctionalPages.resize 的顶层 ModalBlocker 约定，包括异步加载期间的屏幕变化。
            const oldBlocker = this.root.getChildByName('ModalBlocker')!;
            const oldSize = oldBlocker.getComponent(UITransform)!.contentSize;
            prefabBlocker.setParent(this.root);
            prefabBlocker.setPosition(oldBlocker.position);
            prefabBlocker.getComponent(UITransform)!.setContentSize(oldSize.width, oldSize.height);
            prefabBlocker.setSiblingIndex(0);
            oldBlocker.removeFromParent(); oldBlocker.destroy();

            this.contentRoot = content!; this.artRoot = requireNode('Art'); this.footerHint = footer;
            this.previewSprite = sprite; sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.trim = false;
            this.previewTitle = labels.title; this.previewStatus = labels.status; this.previewHint = labels.hint;
            this.previewFallback = labels.fallback; this.actionLabel = labels.action; this.actionNode = actionNode;
            this.actionSprite = action; this.playIcon = playIcon; this.gridRoot = grid;
            this.itemBackgrounds.push(...backgrounds);
            palette.forEach(p => this.styles.set(p.name, p.frame));
            // 顶部主标题「云端装扮」已精修合入 wardrobe_title_plaque，隐藏系统字体叠加
            requireLabel('Title').node.active = false;
            // 替换关闭按钮为匹配设计稿的圆金边玉面 × 切图
            const closeArt = atlasFrame('wardrobe_btn_close');
            const closeBg = content?.getChildByPath('Art/CloseBackground')?.getComponent(Sprite);
            if (closeArt && closeBg) {
                closeBg.spriteFrame = closeArt;
                const closeLbl = close.getChildByName('Label');
                if (closeLbl) closeLbl.active = false;
            }
            // 替换底部固定提示为艺术字切图
            const footerArt = atlasFrame('wardrobe_text_footer_hint');
            if (footerArt) {
                const footerLbl = footer.getComponent(Label);
                if (footerLbl) footerLbl.enabled = false;
                const fn = createUiNode(footer, 'FooterArt', 196, 32);
                const fs = fn.addComponent(Sprite);
                fs.sizeMode = Sprite.SizeMode.CUSTOM; fs.trim = false; fs.spriteFrame = footerArt;
            }
            // 底部蓝金试用按钮固定艺术字切图
            const trialArt = atlasFrame('wardrobe_text_trial_btn');
            if (trialArt) {
                const tn = createUiNode(actionNode, 'TrialTextArt', 334, 52);
                tn.setPosition(16, 2, 0);
                const ts = tn.addComponent(Sprite);
                ts.sizeMode = Sprite.SizeMode.CUSTOM; ts.trim = false; ts.spriteFrame = trialArt;
                tn.active = false;
                this.actionTrialArt = tn;
            }
            this.tabNodes.clear();
            tabs.forEach(({ slot, node, label, art }) => {
                let artText: Sprite | undefined;
                const tf = atlasFrame('wardrobe_tab_text_' + slot);
                if (tf) {
                    label.node.active = false;
                    const an = createUiNode(node, 'ArtText', tf.originalSize.width, tf.originalSize.height);
                    const sp = an.addComponent(Sprite);
                    sp.sizeMode = Sprite.SizeMode.CUSTOM; sp.trim = false; sp.spriteFrame = tf;
                    artText = sp;
                }
                this.tabNodes.set(slot, { node, label, activeArt: art, artText });
                node.on(Node.EventType.TOUCH_END, () => { if (!this.busy && this.activeSlot !== slot) this.selectSlot(slot); });
            });
            sprite.node.parent!.on(Node.EventType.TOUCH_END, () => this.retryPreview());
            close.on(Node.EventType.TOUCH_END, () => { if (!this.busy) this.host.onClose(); });
            actionNode.on(Node.EventType.TOUCH_END, () => { void this.handlePrimaryAction(); });
            for (const label of candidate.getComponentsInChildren(Label)) label.cacheMode = Label.CacheMode.NONE;
            this.prefabMode = true;
            this.fallbackRoot.removeFromParent(); this.fallbackRoot.destroy();
            candidate = null;
        } catch (error) {
            if (candidate && isValid(candidate, true)) { candidate.removeFromParent(); candidate.destroy(); }
            if (!this.scope.isActive || this.disposed) return;
            console.warn('[Cosmetics] prefab unavailable, using procedural fallback', error);
            this.resourceScope.dispose();
            this.fallbackRoot.active = true;
        }
        if (!this.scope.isActive || this.disposed) return;
        if (isValid(loading, true)) { loading.removeFromParent(); loading.destroy(); }
        this.selectSlot('tileBack');
    }

    private retryPreview(): void {
        if (!this.busy && this.previewFallback.node.active && this.previewFallback.string.includes('失败')) void this.loadSelectedPreview();
    }

    private layoutItems(count: number): void {
        const rows = Math.max(1, Math.min(3, Math.ceil(count / 2)));
        const height = rows * 80 + (rows - 1) * 12;
        const contraction = (3 - rows) * 92;
        const content = this.contentRoot ?? this.fallbackRoot;
        content.setPosition(0, -contraction / 2, 0);
        content.getComponent(UITransform)!.setContentSize(MODAL_W, MODAL_H - contraction);
        const card = content.getChildByName('Card')!;
        card.setPosition(0, contraction / 2, 0);
        card.getComponent(UITransform)!.setContentSize(MODAL_W, MODAL_H - contraction);
        if (!this.prefabMode) drawPanel(card.getComponent(Graphics)!, MODAL_W, MODAL_H - contraction, '#F6FBFF', '#6AADEB', 30);
        this.gridRoot.getComponent(UITransform)!.setContentSize(576, height);
        this.gridRoot.setPosition(0, -31 - height / 2, 0);
        const backgrounds = this.artRoot?.getChildByName('ItemBackgrounds');
        if (backgrounds) {
            backgrounds.setPosition(this.gridRoot.position);
            backgrounds.getComponent(UITransform)!.setContentSize(576, height);
            this.itemBackgrounds.forEach((bg, i) => bg.node.setPosition(i % 2 ? 148 : -148, height / 2 - 40 - Math.floor(i / 2) * 92, 0));
        }
        this.actionNode.setPosition(0, -382 + contraction, 0);
        this.footerHint.setPosition(0, -465 + contraction, 0);
        for (const [name, x, y] of [['ActionBackground', 0, -382], ['PlayIcon', -188, -382],
            ['TipDividerLeft', -210, -465], ['TipDividerRight', 210, -465], ['BlossomBR', 266, -474]] as const) {
            this.artRoot?.getChildByName(name)?.setPosition(x, y + contraction, 0);
        }
    }

    private paintAction(fill: string, stroke: string, style: 'gold' | 'blue' | 'disabled'): void {
        if (this.actionSprite) this.actionSprite.spriteFrame = this.styles.get('wardrobe_btn_' + style)!;
        else drawPanel(this.actionBg, 500, 94, fill, stroke, 24);
    }

    private detachPreview(): void {
        if (isValid(this.previewSprite, true)) {
            this.previewSprite.spriteFrame = null;
        }
        if (this.tempSpriteFrame) {
            if (isValid(this.tempSpriteFrame, true)) this.tempSpriteFrame.destroy();
            this.tempSpriteFrame = null;
        }
    }

    private selectSlot(slot: CosmeticSlot): void {
        this.activeSlot = slot;
        const effective = effectiveCosmeticId(this.host.state(), slot, this.host.progress());
        const items = cosmeticsForSlot(slot);
        this.selectedId = items.some(item => item.id === effective) ? effective : (items[0]?.id ?? '');
        this.renderAll();
        void this.loadSelectedPreview();
    }

    private selectItem(itemId: string): void {
        if (this.selectedId === itemId) return;
        this.selectedId = itemId;
        this.renderAll();
        void this.loadSelectedPreview();
    }

    private selectedDef(): CosmeticItemDef | undefined {
        return cosmeticsForSlot(this.activeSlot).find(item => item.id === this.selectedId);
    }

    private renderAll(): void {
        if (this.disposed || !this.scope.isActive) return;
        const state = this.host.state();
        const progress = this.host.progress();

        // 刷新页签样式
        for (const slot of COSMETIC_SLOTS) {
            const tab = this.tabNodes.get(slot);
            if (!tab) continue;
            const active = slot === this.activeSlot;
            if (tab.activeArt) tab.activeArt.active = active;
            else if (tab.bg) drawPanel(tab.bg, 112, 48, active ? '#4EA8F0' : '#E3F2FF', active ? '#257EC8' : '#A9D2F2', 16);
            const tint = hexColor(active ? '#FFFFFF' : '#1E4C7C');
            tab.label.color = tint;
            if (tab.artText) tab.artText.color = tint;
        }

        // 刷新 2×3 列表卡片
        for (const child of this.gridRoot.children.slice()) { child.removeFromParent(); child.destroy(); }
        const items = cosmeticsForSlot(this.activeSlot);
        const effectiveId = effectiveCosmeticId(state, this.activeSlot, progress);
        const trial = activeTrialForSlot(state, this.activeSlot);
        const cardW = 280;
        const cardH = 80;
        const gapX = 16;
        const gapY = 12;
        this.layoutItems(items.length);
        this.itemBackgrounds.forEach((bg, i) => { bg.node.active = i < items.length; });

        items.forEach((item, index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const x = col === 0 ? -(cardW / 2 + gapX / 2) : (cardW / 2 + gapX / 2);
            const height = this.gridRoot.getComponent(UITransform)!.contentSize.height;
            const y = height / 2 - cardH / 2 - row * (cardH + gapY);

            const selected = item.id === this.selectedId;
            const unlocked = isCosmeticUnlocked(this.activeSlot, item.id, state, progress);
            const isEffective = item.id === effectiveId;
            const isTrial = trial?.itemId === item.id;

            const card = createUiNode(this.gridRoot, 'Item_' + item.id, cardW, cardH);
            card.setPosition(x, y, 0);
            if (this.prefabMode) {
                const style = selected ? 'selected' : isEffective ? 'equipped' : 'normal';
                this.itemBackgrounds[index].spriteFrame = this.styles.get('wardrobe_item_' + style)!;
            } else {
                drawPanel(card.addComponent(Graphics), cardW, cardH, selected ? '#FFF5D6' : '#FFFFFF',
                    selected ? '#E0AA3E' : (isEffective ? '#4EA8F0' : '#B8D9F2'), 18);
            }

            const nameLabel = createLabelNode(card, 'Name', item.name, 23, hexColor('#173C6A'), 246, 36);
            nameLabel.isBold = true;
            nameLabel.cacheMode = Label.CacheMode.NONE;
            nameLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
            nameLabel.node.setPosition(0, 14, 0);

            const tagText = isTrial
                ? `试用中 · 剩${trial!.remainingRounds}局`
                : isEffective
                    ? '已装备'
                    : unlocked
                        ? '已解锁'
                        : '未解锁';
            const tagColor = isTrial
                ? '#B06A12'
                : isEffective
                    ? '#1C7AD6'
                    : unlocked
                        ? '#2A7A4B'
                        : '#6B86A3';
            const tagLabel = createLabelNode(card, 'Tag', tagText, 18, hexColor(tagColor), 246, 30);
            tagLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
            tagLabel.cacheMode = Label.CacheMode.NONE;
            tagLabel.node.setPosition(0, -18, 0);

            if (selected) {
                const diamond = createLabelNode(card, 'SelectedDiamond', '◆', 17, hexColor('#C78A24'), 20, 28);
                diamond.cacheMode = Label.CacheMode.NONE; diamond.node.setPosition(-120, 0, 0);
            }
            card.on(Node.EventType.TOUCH_END, () => {
                if (!this.busy) this.selectItem(item.id);
            });
        });

        // 刷新预览区文字与底部按钮
        const def = this.selectedDef();
        if (!def) return;
        const unlocked = isCosmeticUnlocked(this.activeSlot, def.id, state, progress);
        const isEffective = def.id === effectiveId;
        const isTrial = trial?.itemId === def.id;

        this.previewTitle.string = def.name;
        this.previewStatus.string = isTrial
            ? `试用中 · 剩 ${trial!.remainingRounds} 局`
            : isEffective
                ? '当前已装备'
                : unlocked
                    ? '已解锁 · 可随时装备'
                    : `未解锁 · 可视频试用 ${COSMETIC_TRIAL_ROUNDS} 局`;
        this.previewHint.string = `解锁条件：${def.unlockHint}`;
        const showTrialArt = !this.busy && !isTrial && !unlocked && !!this.actionTrialArt;
        if (this.playIcon) this.playIcon.active = !this.busy && !isTrial && !unlocked;
        if (this.actionTrialArt) this.actionTrialArt.active = showTrialArt;
        this.actionLabel.node.active = !showTrialArt;

        if (this.busy) {
            this.paintAction('#D5E5F4', '#9EBBD6', 'disabled');
            this.actionLabel.string = '正在处理…';
            this.actionLabel.color = hexColor('#496B8E');
        } else if (isTrial) {
            this.paintAction('#FFF2CC', '#DFB14B', 'disabled');
            this.actionLabel.string = `试用生效中（剩 ${trial!.remainingRounds} 局）`;
            this.actionLabel.color = hexColor('#8B5610');
        } else if (isEffective && unlocked) {
            this.paintAction('#DCEAF7', '#A5C7E4', 'disabled');
            this.actionLabel.string = '当前已装备';
            this.actionLabel.color = hexColor('#2C557E');
        } else if (unlocked) {
            this.paintAction('#4CA9F2', '#1F7BC8', 'blue');
            this.actionLabel.string = '装备此装扮';
            this.actionLabel.color = hexColor('#FFFFFF');
        } else {
            this.paintAction('#4CA9F2', '#1F7BC8', 'blue');
            this.actionLabel.string = `${this.prefabMode ? '' : '▶ '}看视频免费试用 ${COSMETIC_TRIAL_ROUNDS} 局`;
            this.actionLabel.color = hexColor('#FFFFFF');
        }
    }

    private async loadSelectedPreview(): Promise<void> {
        const def = this.selectedDef();
        if (!def || this.disposed || !this.scope.isActive) return;
        const token = ++this.previewToken;
        this.detachPreview();

        // 默认桌布/默认榜纹无远程图时直接给出说明，不发多余远程请求
        if (!def.texturePath && !def.spriteFramePath && !def.atlasFrame) {
            this.previewFallback.string = '默认云端样式';
            this.previewFallback.node.active = true;
            return;
        }

        this.previewFallback.string = '加载预览…';
        this.previewFallback.node.active = true;

        // 单项网络失败/超时必须结束加载态；迟到结果仍由既有 token 和作用域隔离。
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const cancelTimeout = this.scope.add(() => { if (timeout !== undefined) clearTimeout(timeout); });
        let asset: Awaited<ReturnType<CosmeticsLoader['loadWardrobePreview']>>;
        try {
            asset = await Promise.race([
                CosmeticsLoader.Instance.loadWardrobePreview(def),
                new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('Wardrobe preview timeout')), 15000); }),
            ]);
        } catch {
            if (!this.disposed && this.scope.isActive && token === this.previewToken) {
                this.previewFallback.string = '预览加载失败，请检查网络\n点击预览重试';
                this.previewFallback.node.active = true;
            }
            return;
        } finally { cancelTimeout(); }
        if (this.disposed || !this.scope.isActive || token !== this.previewToken) return;

        if (!asset || (!asset.spriteFrame && !asset.texture)) {
            this.previewFallback.string = '预览加载失败，请检查网络\n点击预览重试';
            this.previewFallback.node.active = true;
            return;
        }

        let frame = asset.spriteFrame;
        if (!frame && asset.texture) {
            const temp = new SpriteFrame();
            temp.texture = asset.texture;
            this.tempSpriteFrame = temp;
            frame = temp;
        }
        if (!frame || !isValid(this.previewSprite, true)) {
            this.previewFallback.string = '预览加载失败，请检查网络';
            this.previewFallback.node.active = true;
            return;
        }

        // 牌背按麻将竖牌比例(142×182)展示，其余按原图比例自适应 188×188 预览框
        const orig = frame.originalSize;
        if (this.activeSlot === 'tileBack') {
            this.previewSprite.node.getComponent(UITransform)!.setContentSize(142, 182);
        } else {
            const maxW = 188;
            const maxH = 188;
            const scale = orig.width > 0 && orig.height > 0 ? Math.min(maxW / orig.width, maxH / orig.height) : 1;
            this.previewSprite.node.getComponent(UITransform)!.setContentSize(
                Math.max(24, orig.width * scale),
                Math.max(24, orig.height * scale),
            );
        }
        this.previewSprite.spriteFrame = frame;
        this.previewFallback.node.active = false;
    }

    private async handlePrimaryAction(): Promise<void> {
        if (this.busy || this.disposed || !this.scope.isActive) return;
        const def = this.selectedDef();
        if (!def) return;
        const state = this.host.state();
        const progress = this.host.progress();
        const unlocked = isCosmeticUnlocked(this.activeSlot, def.id, state, progress);
        const effectiveId = effectiveCosmeticId(state, this.activeSlot, progress);
        const trial = activeTrialForSlot(state, this.activeSlot);

        if (trial?.itemId === def.id) {
            this.host.showToast(`「${def.name}」试用中，剩余 ${trial.remainingRounds} 局`);
            return;
        }
        if (unlocked && effectiveId === def.id) return;

        this.busy = true;
        this.renderAll();
        try {
            if (unlocked) {
                const ok = await this.host.equip(this.activeSlot, def.id);
                if (ok && this.scope.isActive) this.host.showToast(`已装备「${def.name}」`);
            } else {
                const ok = await this.host.trialWithAd(this.activeSlot, def.id);
                if (ok && this.scope.isActive) this.host.showToast(`已开启「${def.name}」试用 ${COSMETIC_TRIAL_ROUNDS} 局`);
            }
        } finally {
            this.busy = false;
            if (!this.disposed && this.scope.isActive) this.renderAll();
        }
    }

    private cleanup(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.previewToken++;
        this.detachPreview();
        CosmeticsLoader.Instance.releaseUiCosmetics();
        if (isValid(this.root, true)) {
            for (const sprite of this.root.getComponentsInChildren(Sprite)) sprite.spriteFrame = null;
            this.root.active = false;
            this.root.removeFromParent();
            this.root.destroy();
        }
        this.styles.clear();
        this.itemBackgrounds.length = 0;
    }

    dispose(): void {
        if (this.disposed) return;
        this.scope.dispose();
    }
}

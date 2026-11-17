import { _decorator, Button, Component, Label, Node, Sprite, Color, Toggle } from 'cc';
const { ccclass, property } = _decorator;

export interface FunctionalUIAction { page: string; action: string; value?: boolean | string; }
/** 中文注释：只处理控件状态和向外发意图，不读取存档、不发广告、不改游戏状态。 */
@ccclass('FunctionalPage')
export class FunctionalPage extends Component {
    @property pageId = 'home';
    private disposers: Array<() => void> = [];
    protected onEnable(): void {
        const visit = (node: Node): void => {
            const button = node.getComponent(Button);
            const toggle = node.getComponent(Toggle);
            if (toggle && node.name.startsWith('Toggle_')) {
                const sync = (): void => { const off = node.getChildByName('OffState'); if (off) off.active = !toggle.isChecked; };
                const fn = (): void => { sync(); this.emit(node.name.slice(7), toggle.isChecked); };
                node.on(Toggle.EventType.TOGGLE, fn, this); sync();
                this.disposers.push(() => node.off(Toggle.EventType.TOGGLE, fn, this));
            } else if (button && node.name.startsWith('Btn_')) {
                const action = node.name.slice(4);
                const fn = (): void => { if (action === 'tab_friends' || action === 'tab_world') this.setTab(action.slice(4)); this.emit(action); };
                node.on(Button.EventType.CLICK, fn, this);
                this.disposers.push(() => node.off(Button.EventType.CLICK, fn, this));
            }
            for (const child of node.children) visit(child);
        };
        visit(this.node);
    }
    private emit(action: string, value?: boolean | string): void {
        this.node.emit('ui-action', { page: this.pageId, action, value } as FunctionalUIAction);
    }
    public setText(path: string, text: string): void {
        const label = this.node.getChildByPath(path)?.getComponent(Label);
        if (!label) throw new Error(`Missing UI label: ${this.pageId}/${path}`);
        label.string = text;
    }
    public setToggle(key: string, checked: boolean): void {
        const node = this.node.getChildByPath(`Content/Rows/Toggle_${key}`);
        const toggle = node?.getComponent(Toggle);
        if (!node || !toggle) throw new Error(`Missing toggle: ${key}`);
        toggle.setIsCheckedWithoutNotify(checked);
        const off = node.getChildByName('OffState'); if (off) off.active = !checked;
    }
    public setTab(tab: string): void {
        for (const key of ['friends', 'world']) {
            const btn = this.node.getChildByPath(`Content/Tabs/Btn_tab_${key}`);
            const selected = btn?.getChildByName('Selected'); if (selected) selected.active = tab === key;
            const text = btn?.getChildByName('Label')?.getComponent(Label);
            if (text) text.color = tab === key ? Color.WHITE : new Color(16, 47, 103);
        }
    }
    public setButtonEnabled(path: string, enabled: boolean): void {
        const node = this.node.getChildByPath(path), button = node?.getComponent(Button);
        if (!node || !button) throw new Error(`Missing UI button: ${path}`);
        button.interactable = enabled;
        const sprite = node.getComponent(Sprite); if (sprite) sprite.grayscale = !enabled;
    }
    protected onDisable(): void { for (const dispose of this.disposers.splice(0)) dispose(); }
    protected onDestroy(): void { for (const dispose of this.disposers.splice(0)) dispose(); }
}

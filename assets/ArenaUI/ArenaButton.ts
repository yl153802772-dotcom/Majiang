import { _decorator, Button, Component, Label, Node } from 'cc';
const { ccclass, property } = _decorator;
export type ArenaButtonState = 'normal' | 'selected' | 'disabled' | 'locked' | 'loading';

/** 通用按钮的底图、状态、图标和文字均为独立节点。 */
@ccclass('ArenaButton')
export class ArenaButton extends Component {
    @property action = '';
    private state: ArenaButtonState = 'normal';
    private pressed = false;

    protected onEnable(): void {
        this.node.on(Node.EventType.TOUCH_START, this.press, this);
        this.node.on(Node.EventType.TOUCH_END, this.release, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.release, this);
        this.render();
    }
    protected onDisable(): void {
        this.node.off(Node.EventType.TOUCH_START, this.press, this);
        this.node.off(Node.EventType.TOUCH_END, this.release, this);
        this.node.off(Node.EventType.TOUCH_CANCEL, this.release, this);
        this.pressed = false;
    }
    public setState(state: ArenaButtonState): void {
        this.state = state;
        this.pressed = false;
        this.render();
    }
    public setLabel(text: string): void {
        const label = this.node.getChildByName('Label')?.getComponent(Label);
        if (label) label.string = text;
    }
    public setCost(amount: number | null): void {
        const badge = this.node.getChildByName('CostBadge');
        if (!badge) return;
        badge.active = amount !== null;
        const label = badge.getChildByName('Amount')?.getComponent(Label);
        if (label && amount !== null) label.string = `-${amount}`;
    }
    private press(): void {
        if (this.node.getComponent(Button)?.interactable) this.pressed = true;
        this.render();
    }
    private release(): void { this.pressed = false; this.render(); }
    private render(): void {
        const disabled = this.state === 'disabled' || this.state === 'locked' || this.state === 'loading';
        const button = this.node.getComponent(Button);
        if (button) button.interactable = !disabled;
        const visible: Record<string, boolean> = {
            Background: !disabled && !this.pressed && this.state !== 'selected',
            Pressed: !disabled && this.pressed,
            Selected: !disabled && !this.pressed && this.state === 'selected',
            Disabled: disabled,
            Locked: this.state === 'locked',
            Loading: this.state === 'loading',
        };
        for (const [name, active] of Object.entries(visible)) {
            const child = this.node.getChildByName(name);
            if (child) child.active = active;
        }
    }
}

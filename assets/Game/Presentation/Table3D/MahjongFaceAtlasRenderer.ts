import { _decorator, MeshRenderer } from 'cc';

const attributeName = 'a_instanced_faceRect';

@_decorator.ccclass('MahjongFaceAtlasRenderer')
export class MahjongFaceAtlasRenderer extends MeshRenderer {
    private faceRect: readonly number[] | undefined;

    setAtlasRect(x: number, y: number, width: number, height: number): void {
        this.faceRect = [x, y, width, height];
        this.setInstancedAttribute(attributeName, this.faceRect);
    }

    override onEnable(): void {
        super.onEnable();
        // 发牌前节点可能未激活，等引擎生成或重新启用模型后写入该牌的图集坐标。
        if (this.faceRect) this.setInstancedAttribute(attributeName, this.faceRect);
    }
}

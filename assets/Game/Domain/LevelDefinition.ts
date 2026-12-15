/**
 * 固定关静态数据结构。
 * 坐标单位：设计像素；原点为 720×1280 画布左上角，X 向右、Y 向下；
 * 坐标表示 Block 显示框中心。当前输入以coveredBy为权威；blockedBy仅供历史组锁fixture。
 */

import type { MahjongPilePose } from './MahjongGeometry';
import type { BlockDefinition, BlockID, GroupID } from './BlockTypes';

/** 逻辑层级：1 为最深层，3 为最上层。 */
export type BlockLayer = number; // 中文注释：生成关最多16层，运行时校验约束。

/** 单个 Block 的静态摆放与输入遮挡关系。 */
export interface Placement {
    readonly blockId: BlockID;
    readonly x: number;
    readonly y: number;
    readonly layer: BlockLayer;
    readonly blockedBy: readonly GroupID[];
    /** v4直接遮挡：数组为空即可选；未提供时只供历史组锁规则回归。双块整体判定。 */
    readonly coveredBy?:readonly BlockID[];
    readonly pile?: MahjongPilePose;
}

/** 固定组：恰有两个 Block，同层。 */
export interface GroupDefinition {
    readonly id: GroupID;
    readonly blockIds: readonly [BlockID, BlockID];
}

/** 唯一固定关数据。 */
export interface LevelDefinition {
    /** 新生成关：普通任意合法整组消除保持可配完；只允许同牌双块作将。 */
    readonly closedUnits?: boolean;
    readonly id: string;
    /** 中文注释：生成关的不可变库存与重现参数；888历史固定关不填。 */
    readonly generation?: {readonly challenge?:'daily';readonly tutorial?:boolean;readonly levelNumber:number;readonly seed:number;readonly difficulty:number;readonly tileCount:number;readonly deckCount:1|2|3;readonly profile?:{readonly tier:number;readonly tiles:number;readonly gapRatio:number;readonly backRatio:number;readonly edgeRatio:number;readonly scatter:number;readonly angle:number}};
    readonly contentVersion: string;
    /** 胡牌结算前必须提交经过完整路线验证的残局。 */
    readonly ensureSolvableAfterWin?: boolean;
    readonly concealedBlocks?: Readonly<Record<BlockID, 'back'|'edge'>>;
    readonly blocks: readonly BlockDefinition[];
    readonly groups: readonly GroupDefinition[];
    readonly placements: readonly Placement[];
}

/** 静态校验问题；空数组才表示配置有效。 */
export interface LevelIssue {
    readonly code: string;
    readonly path: string;
    readonly message: string;
}

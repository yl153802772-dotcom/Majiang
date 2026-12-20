/**
 * 对外只读快照 DTO 类型。属于 Application，不反向暴露 Domain 内部可变状态。
 * 与 MVP_V2_CONTRACTS.md §4.1 对齐。
 */

import type { Card } from '../Domain/CardTypes';
import type { BlockDefinition, BlockID, GroupID } from '../Domain/BlockTypes';
import type { BoardTool } from '../Domain/BoardTools';
import type { LevelDefinition,Placement } from '../Domain/LevelDefinition';
import type { ArenaScore, ArenaOutcome } from '../Domain/ArenaScoring';
import type {
    GamePhase,
    GroupIntegrity,
    MeldRecord,
    TerminalState,
} from '../Domain/GameState';

export interface BoardBlockSnapshot {
    readonly definition: BlockDefinition;
    readonly concealed?: 'back'|'edge';
    readonly placement: Placement;
    readonly selectable: boolean;
    readonly disabledReason: 'blocked' | 'locked' | 'terminal' | null;
    readonly highlight: 'none' | 'normal' | 'tenpai-match' | 'winning-pair';
}

export interface BufferBlockSnapshot {
    readonly blockId: BlockID;
    readonly cards: readonly Card[];
    readonly startSlot: number;
    readonly slotCount: 1 | 2;
}

export interface GroupSnapshot {
    readonly groupId: GroupID;
    readonly integrity: GroupIntegrity;
    readonly everBroken: boolean;
    readonly remainingBoardBlockIds: readonly BlockID[];
}

export interface BlockAudit {
    readonly retired?:boolean;
    readonly tileCount?:number;
    readonly blockId: BlockID;
    readonly location: 'board' | 'buffer' | 'meld' | 'pair' | 'removed';
    readonly enterOrder: number | null;
}

export interface GameSnapshot {
    readonly arenaScore:ArenaScore|null;
    readonly arenaOutcome:ArenaOutcome|null;
    readonly mode: 'normal' | 'arena' | 'daily';
    /** 每日挑战本局剩余次数，四种道具分别计数。 */
    readonly dailyToolRemaining?: Readonly<Record<BoardTool, number>>;
    readonly roundId: string;
    readonly roundSeconds: number;
    readonly elapsedSeconds:number;
    readonly sessionId: string;
    readonly revision: number;
    readonly moveCount: number;
    readonly levelId: string;
    readonly levelNumber?:number;
    readonly generation?:LevelDefinition['generation'];
    readonly remainingSeconds?:number;
    readonly contentVersion: string;
    readonly phase: GamePhase;
    readonly board: readonly BoardBlockSnapshot[];
    readonly buffer: readonly BufferBlockSnapshot[];
    readonly occupiedSlots: number;
    readonly bufferCapacity: 6 | 7 | 8;
    readonly melds: readonly MeldRecord[];
    readonly groups: readonly GroupSnapshot[];
    readonly terminal: TerminalState;
    readonly stalled: boolean;
    /** 底槽已有将牌，但尚未证明胡后可手动清桌；后续选牌继续重新判定。 */
    readonly deferredWinningPair?: boolean;
    readonly audit: {
        readonly totalTileCount: number;
        readonly blocks: readonly BlockAudit[];
    };
}

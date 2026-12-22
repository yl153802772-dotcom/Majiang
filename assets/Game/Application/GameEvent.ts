/**
 * 已提交事实事件。事件只描述规则事务结果，不含 Node、Vec3 或回调。
 * 与 MVP_V2_CONTRACTS.md §4.1 对齐。
 */

import type { FaceRepair } from '../Domain/EndgamePlanner';
import type { BlockID } from '../Domain/BlockTypes';
import type { Placement } from '../Domain/LevelDefinition';
import type { BoardTool } from '../Domain/BoardTools';
import type { ArenaScore, ArenaFinishReason } from '../Domain/ArenaScoring';
import type {
    GamePhase,
    MeldRecord,
    TerminalState,
    UltimateSnapshot,
} from '../Domain/GameState';

export interface GameEventPayloads {
    readonly 'arena-finished':{readonly outcome:'won';readonly reason:ArenaFinishReason;readonly score:ArenaScore};
    readonly 'buffer-expanded': { readonly from: number; readonly to: number };
    readonly 'session-revived': { readonly reason: 'full-buffer-stable'|'time-expired'; readonly returnedBlockIds: readonly BlockID[] };
    readonly 'tool-used': { readonly tool: BoardTool; readonly blockIds: readonly BlockID[]; readonly clearingRoute?: readonly BlockID[] };
    readonly 'deal-back-placed': { readonly blockIds: readonly BlockID[] };
    readonly 'block-selected': {
        readonly blockId: BlockID;
        readonly from: Placement;
        readonly finalRegion: 'buffer' | 'meld' | 'removed';
        readonly virtualInsert: boolean;
        /** 兼容旧磁铁事件的插入位置；当前选牌统一放到底槽末尾。 */
        readonly bufferIndex?: number;
    };
    readonly 'combination-resolved': {
        readonly meld: MeldRecord;
        readonly counted: boolean;
    };
    readonly 'special-bonus-triggered': {
        readonly kind: 'zodiac-sheep' | 'blessing-set';
        readonly bonusSeconds?: number;
        readonly bonusPoints?: number;
        readonly label: string;
    };
    readonly 'phase-changed': {
        readonly from: GamePhase;
        readonly to: GamePhase;
    };
    readonly 'ultimate-resolved': UltimateSnapshot;
    readonly 'endgame-planned': { readonly changes: readonly FaceRepair[]; readonly route: readonly BlockID[]; readonly visited: number; readonly retained: readonly BlockID[] };
    readonly 'board-unlocked': {
        readonly newlySelectable: readonly BlockID[];
    };
    readonly 'session-ended': NonNullable<TerminalState>;
    readonly 'session-restarted': {
        readonly oldSessionId: string;
        readonly newSessionId: string;
    };
}

export type GameEvent = {
    [K in keyof GameEventPayloads]: {
        readonly sessionId: string;
        readonly revision: number;
        readonly eventId: string;
        readonly kind: K;
        readonly payload: GameEventPayloads[K];
    };
}[keyof GameEventPayloads];

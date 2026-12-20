/** 输入命令与拒绝原因。属于 Application，不依赖引擎。 */

import type { MahjongPilePose } from '../Domain/MahjongGeometry';
import type { BlockID } from '../Domain/BlockTypes';
import type { SelectionRejection } from '../Domain/GameState';
import type { BoardTool } from '../Domain/BoardTools';
import type { LevelDefinition } from '../Domain/LevelDefinition';
import type { ArenaFinishReason } from '../Domain/ArenaScoring';

export interface BoardPoseFrame {
    readonly baseRevision: number;
    readonly tiles: readonly {readonly id:BlockID;readonly pose:MahjongPilePose}[];
}

export type GameCommand =
    | {readonly kind:'finish-arena';readonly sessionId:string;readonly reason:ArenaFinishReason}
    | {readonly kind:'start-round';readonly sessionId:string;readonly level:LevelDefinition;readonly mode:'normal'|'arena'|'daily';readonly roundId:string}
    | {readonly kind:'expand-buffer';readonly sessionId:string;readonly expectedCapacity:number}
    | {readonly kind:'revive';readonly sessionId:string;readonly failureRevision:number}
    | {readonly kind:'advance-time';readonly sessionId:string;readonly elapsedMs:number;readonly comboElapsedMs?:number}
    | {readonly kind:'next-level';readonly sessionId:string}
    | { readonly kind: 'select'; readonly sessionId: string; readonly blockId: BlockID; readonly movingFrame?:BoardPoseFrame }
    | { readonly kind: 'use-tool'; readonly sessionId: string; readonly tool: BoardTool; readonly movingFrame?: BoardPoseFrame }
    | ({ readonly kind: 'settle-layout';readonly sessionId:string } & BoardPoseFrame)
    | { readonly kind: 'restart'; readonly sessionId: string };

export type RejectReason = SelectionRejection | 'stale-session' | 'busy'
    | 'daily-tool-exhausted'
    | 'no-magnet-match' | 'empty-magnet-buffer' | 'empty-buffer' | 'no-table-space' | 'no-back-tile' | 'shuffle-unavailable';

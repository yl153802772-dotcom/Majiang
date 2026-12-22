import {hasTileIntersections} from '../Domain/MahjongContacts';
/**
 * 唯一局状态写入者。一次命令一次同步事务；提交前失败不改变状态和 revision。
 * 仅依赖 Domain，不依赖 cc、Framework、Presentation、随机、网络或存储。
 */

import { concealedOnBoard, ensureDealBackTile, flipExposed, redealBoard, returnBufferToTop } from '../Domain/BoardTools';
import type { BoardTool } from '../Domain/BoardTools';
import { cardKey, cardsEqual } from '../Domain/CardTypes';
import type { Card } from '../Domain/CardTypes';
import type { BlockDefinition, BlockID } from '../Domain/BlockTypes';
import type { LevelDefinition, Placement } from '../Domain/LevelDefinition';
import { assertPositionInvariants, bufferCapacityOf, deriveGroupState } from '../Domain/GameState';
import type {
    GamePhase,
    FanResult,
    MatchCandidate,
    MeldRecord,
    PairCleanupRecord,
    RulesPosition,
    SelectionProbe,
    TerminalState,
    UltimateSnapshot,
    UltimateTarget,
    WinningHand,
} from '../Domain/GameState';
import { chooseCandidate, enumerateCandidates } from '../Domain/CombinationResolver';
import { applyCombination, selectPairCleanupTargets } from '../Domain/HandResolver';
import { canSelect, inheritBoardExposure } from '../Domain/BoardRules';
import type { MahjongPilePose } from '../Domain/MahjongGeometry';
import { canVirtualInsert, evaluateTerminal } from '../Domain/TerminalRules';
import { calculateFan, selectUltimateTargets } from '../Domain/UltimateResolver';
import { planEndgame, planResidualRepair, settleUltimate, isSafeWinningPair } from '../Domain/EndgamePlanner';
import { initialArenaScore,awardArenaMeld,awardArenaHu,awardArenaBonus,advanceArenaCombo,resetArenaCombo,ARENA_TIMEOUT_REVIVE_SECONDS,ARENA_ZODIAC_BONUS_POINTS } from '../Domain/ArenaScoring';
import type { ArenaScore,ArenaOutcome,ArenaFinishReason } from '../Domain/ArenaScoring';
import { ZODIAC_BONUS_SECONDS } from '../Domain/SpecialTileSkin';
import { applyFaceRepairs } from '../Domain/TailRepartition';
import { validateLevel } from '../Domain/LevelValidator';
import { roundSecondsForLevel } from '../Domain/RoundTiming';

import type { BoardPoseFrame, GameCommand, RejectReason } from './GameCommand';
import type { GameEvent } from './GameEvent';
import type {
    BoardBlockSnapshot,
    BufferBlockSnapshot,
    GameSnapshot,
    GroupSnapshot,
} from './GameSnapshot';

/** 提示只显示已在小预算内证明的将牌；完整合法性仍在实际选牌时检查，避免逐张高亮进行深搜。 */
function safePairHint(position: RulesPosition, candidate: MatchCandidate): boolean {
    const exhausted = {};
    // 大桌面不可能在小提示预算内重放完整路线，尽早放弃高亮；实际选牌的安全检查不受此限制。
    let remaining = position.blocks.filter(block => block.location === 'board').length > 24 ? 8 : 192;
    try {
        return isSafeWinningPair(position, candidate, { checkpoint: () => { if (--remaining < 0) throw exhausted; } });
    } catch (error) {
        if (error === exhausted) return false;
        throw error;
    }
}

export interface SessionOptions {
    readonly mode?: 'normal' | 'arena' | 'daily';
    readonly roundId?: string;
    readonly level: LevelDefinition;
    readonly nextSessionId: () => string;
    readonly nextLevel?: (current:LevelDefinition,stats:{seconds:number;moves:number})=>LevelDefinition;
    readonly onSubscriberError?: (error: unknown) => void;
    /** 仅旧版审计回归夹具启用；正式擂台局只保存结算分。 */
    readonly recordArenaTrace?: boolean;
    /** 由平台装配注入；只用于洗牌工作预算，不参与规则/胜负。 */
    readonly nowMs?: () => number;
}

/** 给0.4秒铺桌及帧渲染留出余量；超时保持原桌，交由道具权限层退还库存。 */
export const SHUFFLE_PLANNING_BUDGET_MS = 2100;

const DAILY_TOOL_LIMITS = Object.freeze({ magnet: 2, remove: 2, shuffle: 2, flip: 2 });

export interface AcceptedCommand {
    readonly accepted: true;
    readonly snapshot: GameSnapshot;
    readonly events: readonly GameEvent[];
}

export interface RejectedCommand {
    readonly accepted: false;
    readonly reason: RejectReason;
    readonly sessionId: string;
    readonly revision: number;
}

export type CommandResult = AcceptedCommand | RejectedCommand;

type PayloadOf<K extends GameEvent['kind']> = Extract<GameEvent, { readonly kind: K }>['payload'];

function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
}

function copyCard(card: Card): Card {
    return { suit: card.suit, rank: card.rank };
}

function copyDefinition(definition: BlockDefinition): BlockDefinition {
    if (definition.kind === 'single') {
        return {
            id: definition.id,
            groupId: definition.groupId,
            kind: 'single',
            cards: [copyCard(definition.cards[0])],
        };
    }
    return {
        id: definition.id,
        groupId: definition.groupId,
        kind: definition.kind,
        cards: [copyCard(definition.cards[0]), copyCard(definition.cards[1])],
    };
}

function copyPlacement(placement: Placement): Placement {
    return {
        blockId: placement.blockId,
        x: placement.x,
        y: placement.y,
        layer: placement.layer,
        blockedBy: Array.from(placement.blockedBy),
        ...(placement.pile?{pile:{...placement.pile,...(placement.pile.rotation?{rotation:[placement.pile.rotation[0],placement.pile.rotation[1],placement.pile.rotation[2],placement.pile.rotation[3]] as const}:{})}}:{}),
        ...(placement.coveredBy!==undefined?{coveredBy:Array.from(placement.coveredBy)}:{}),
    };
}

function samePilePose(previous: MahjongPilePose | undefined, next: MahjongPilePose): boolean {
    if (previous === next) return true;
    if (!previous || !Object.is(previous.x, next.x) || !Object.is(previous.y, next.y)
        || !Object.is(previous.depth, next.depth) || !Object.is(previous.angle, next.angle)
        || !Object.is(previous.tilt, next.tilt) || !Object.is(previous.width, next.width)
        || previous.joined !== next.joined || ('joined' in previous) !== ('joined' in next)) return false;
    const a = previous.rotation, b = next.rotation;
    return a && b ? a.every((value, index) => Object.is(value, b[index]))
        : a === b && ('rotation' in previous) === ('rotation' in next);
}

function copyMeld(meld: MeldRecord): MeldRecord {
    return {
        meldId: meld.meldId,
        kind: meld.kind,
        blockIds: [meld.blockIds[0], meld.blockIds[1]],
        cards: Array.from(meld.cards, copyCard),
    };
}

function copyHand(hand: WinningHand): WinningHand {
    const melds = hand.melds.map(copyMeld);
    return {
        melds: [melds[0], melds[1], melds[2], melds[3]],
        pair: hand.pair.pairKind === 'doubleBlock'
            ? {
                pairKind: 'doubleBlock',
                blockIds: [hand.pair.blockIds[0]],
                cards: [copyCard(hand.pair.cards[0]), copyCard(hand.pair.cards[1])],
            }
            : {
                pairKind: 'twoSingles',
                blockIds: [hand.pair.blockIds[0], hand.pair.blockIds[1]],
                cards: [copyCard(hand.pair.cards[0]), copyCard(hand.pair.cards[1])],
            },
    };
}

function copyTarget(target: UltimateTarget): UltimateTarget {
    return {
        groupId: target.groupId,
        layer: target.layer,
        blocks: [
            { definition: copyDefinition(target.blocks[0].definition), placement: copyPlacement(target.blocks[0].placement) },
            { definition: copyDefinition(target.blocks[1].definition), placement: copyPlacement(target.blocks[1].placement) },
        ],
    };
}

function copyPairCleanup(entry: PairCleanupRecord): PairCleanupRecord {
    return {
        sourceGroupId: entry.sourceGroupId,
        blockId: entry.blockId,
        previousLocation: entry.previousLocation,
        cards: Array.from(entry.cards, copyCard),
    };
}

function copyTerminal(terminal: NonNullable<TerminalState>): NonNullable<TerminalState> {
    return { ...terminal };
}

function cloneLevel(level: LevelDefinition): LevelDefinition {
    return {
        id: level.id,
        contentVersion: level.contentVersion,
        generation:level.generation?{...level.generation,profile:level.generation.profile?{...level.generation.profile}:undefined}:undefined,
        ensureSolvableAfterWin: level.ensureSolvableAfterWin,
        closedUnits: level.closedUnits,
        concealedBlocks: level.concealedBlocks ? {...level.concealedBlocks} : undefined,
        blocks: level.blocks.map(copyDefinition),
        groups: level.groups.map(group => ({
            id: group.id,
            blockIds: [group.blockIds[0], group.blockIds[1]],
        })),
        placements: level.placements.map(copyPlacement),
    };
}

function createInitialPosition(level: LevelDefinition): RulesPosition {
    const placementByBlock = new Map<string, Placement>();
    for (const placement of level.placements) placementByBlock.set(placement.blockId, placement);
    return {
        phase: 'Collecting',
        closedUnits: level.closedUnits,
        bufferCapacity: 6,
        ...(level.generation?{inventory:{blockIds:level.blocks.map(b=>b.id),groupIds:level.groups.map(g=>g.id),totalTiles:level.generation.tileCount,maxCopies:level.generation.deckCount*4}}:{}),
        blocks: level.blocks.map(definition => {
            const placement = placementByBlock.get(definition.id);
            if (!placement) throw new Error(`Level is missing placement for ${definition.id}`);
            return {
                definition,
                placement,
                location: 'board',
                enterOrder: null,
            };
        }),
        groups: level.groups.map(group => ({
            definition: group,
            integrity: 'intact',
            everBroken: false,
        })),
        bufferIds: [],
        melds: [],
        logicalLocks: [],
    };
}

function occupiedSlots(position: RulesPosition): number {
    const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
    let total = 0;
    for (const blockId of position.bufferIds) total += blockById.get(blockId)?.definition.cards.length ?? 0;
    return total;
}

function maxEnterOrder(position: RulesPosition): number {
    let maximum = 0;
    for (const block of position.blocks) {
        if (block.enterOrder !== null && block.enterOrder > maximum) maximum = block.enterOrder;
    }
    return maximum;
}

function recomputeGroups(position: RulesPosition): RulesPosition {
    const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
    return {
        ...position,
        groups: position.groups.map(group => deriveGroupState(group, blockById)),
    };
}

function beginSelect(position: RulesPosition, blockId: BlockID): RulesPosition {
    const enterOrder = maxEnterOrder(position) + 1;
    const blocks = position.blocks.map(block => block.definition.id === blockId
        ? { ...block, location: 'buffer' as const, enterOrder }
        : block);
    return recomputeGroups({
        ...position,
        blocks,
        bufferIds: position.bufferIds.concat(blockId),
    });
}

/** 磁铁可抽取被压住／倒扣的整块，仍须遵守终局、逻辑锁与完整占格。手动点击不走此探针。 */
function canMagnetInsert(position: RulesPosition, blockId: BlockID): SelectionProbe {
    if (position.phase === 'Won' || position.phase === 'Lost') return {legal:false,reason:'terminal'};
    const block = position.blocks.find(b => b.definition.id === blockId);
    if (!block) return {legal:false,reason:'unknown-block'};
    if (block.location !== 'board') return {legal:false,reason:'not-on-board'};
    if (position.logicalLocks.includes(blockId)) return {legal:false,reason:'locked'};
    return occupiedSlots(position) + block.definition.cards.length <= bufferCapacityOf(position)
        ? {legal:true} : {legal:false,reason:'insufficient-space'};
}

function removeMeldAndPairBlocks(position: RulesPosition): RulesPosition {
    const blocks = position.blocks.map(block => (
        block.location === 'meld' || block.location === 'pair'
            ? { ...block, location: 'removed' as const }
            : block
    ));
    return recomputeGroups({ ...position, blocks, melds: [] });
}

function transientMeld(candidate: MatchCandidate, tag: string): MeldRecord {
    if (candidate.kind === 'pair') throw new Error('Pair is not a meld');
    return {
        meldId: tag,
        kind: candidate.kind,
        blockIds: [candidate.blockIds[0], candidate.blockIds[1]],
        cards: Array.from(candidate.cards, copyCard),
    };
}

function eventDisabledReason(probe: SelectionProbe): 'blocked' | 'locked' | 'terminal' | null {
    if (probe.legal) return null;
    if (probe.reason === 'blocked' || probe.reason === 'locked' || probe.reason === 'terminal') return probe.reason;
    return 'blocked';
}

/** 游戏会话；构造参数见 SessionOptions。 */
export class GameSession {
    private level: LevelDefinition;
    private readonly nextLevelFactory?:SessionOptions['nextLevel'];
    private remainingMs: number;
    private context: {mode:'normal'|'arena'|'daily';roundId:string;roundSeconds:number};
    private arenaScore:ArenaScore|null=null;
    private arenaOutcome:ArenaOutcome|null=null;
    private elapsedMs=0;
    private readonly nextSessionId: () => string;
    private readonly recordArenaTrace:boolean;
    private readonly nowMs?: () => number;
    readonly nextLevel?: (current:LevelDefinition,stats:{seconds:number;moves:number})=>LevelDefinition;
    private readonly onSubscriberError?: (error: unknown) => void;
    private readonly listeners = new Set<(result: AcceptedCommand) => void>();
    private sessionId: string;
    private revision = 0;
    private moveCount=0;
    private position: RulesPosition;
    private snapshot: GameSnapshot;
    private busy = false;
    private disposed = false;
    private effectSequence = 0;
    private awaitingDealPose: boolean;
    private clearedFlowerRanks = new Set<number>();
    private blessingSetTriggered = false;
    private zodiacBonusAwarded = false;

    constructor(options: SessionOptions) {
        if (!options || typeof options !== 'object') throw new Error('GameSession requires options');
        if (typeof options.nextSessionId !== 'function') throw new Error('GameSession requires nextSessionId');
        const issues = validateLevel(options.level);
        if(options.mode==='daily'&&(options.level.generation?.challenge!=='daily'||![72,132,190].includes(options.level.generation.tileCount)))throw Error('Daily requires certified tier tiles');
        if(options.mode!=='daily'&&options.level.generation?.challenge==='daily')throw Error('Daily level mode mismatch');
        if(options.mode==='arena'&&options.level.generation?.tileCount!==180)throw new Error('Arena requires 180 tiles');
        if (issues.length > 0) {
            throw new Error('Invalid level: ' + issues.map(issue => issue.code + '@' + issue.path).join(', '));
        }
        this.level = deepFreeze(cloneLevel(options.level));
        this.nextSessionId = options.nextSessionId;
        this.nowMs = options.nowMs;
        this.recordArenaTrace=options.recordArenaTrace===true;
        this.nextLevelFactory=options.nextLevel;
        this.onSubscriberError = options.onSubscriberError;
        this.sessionId = this.allocateSessionId('');
        this.context = {mode:options.mode ?? 'normal',roundId:options.roundId ?? this.sessionId,roundSeconds:roundSecondsForLevel(this.level,options.mode)};
        this.remainingMs = this.context.roundSeconds * 1000;
        this.arenaScore=this.context.mode==='arena'?initialArenaScore():null;
        this.position = createInitialPosition(this.level);
        this.awaitingDealPose = !!this.level.generation;
        assertPositionInvariants(this.position, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        this.snapshot = this.buildSnapshot(this.position, this.sessionId, 0);
    }

    getSnapshot(): GameSnapshot {
        return this.snapshot;
    }

    subscribe(listener: (result: AcceptedCommand) => void): () => void {
        if (this.disposed) throw new Error('GameSession is disposed');
        if (typeof listener !== 'function') throw new Error('Subscriber must be a function');
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    private cloudTrace: GameCommand[] = [];
    /** 仅旧版兼容夹具使用；正式对局不逐帧复制命令。 */
    getArenaTrace(): readonly GameCommand[] { return this.cloudTrace.map(c => JSON.parse(JSON.stringify(c)) as GameCommand); }
    dispatch(command: GameCommand): CommandResult {
        const result = this.applyCommand(command);
        if (this.recordArenaTrace&&result.accepted) {
            if (command.kind === 'start-round' || command.kind === 'restart' || command.kind === 'next-level') this.cloudTrace = [];
            else if (this.context.mode === 'arena') this.cloudTrace.push(JSON.parse(JSON.stringify(command)) as GameCommand);
        }
        return result;
    }
    private applyCommand(command: GameCommand): CommandResult {
        if (this.disposed) throw new Error('GameSession is disposed');
        if (this.busy) return this.reject('busy');
        if (!command || typeof command !== 'object' || command.sessionId !== this.sessionId) {
            return this.reject('stale-session');
        }
        this.busy = true;
        try {
            if (command.kind === 'restart') return this.context.mode==='daily'?this.reject('busy'):this.restart(command.sessionId);
            if (command.kind === 'start-round') {
                if (!['normal', 'arena', 'daily'].includes(command.mode) || !command.roundId) return this.reject('busy');
                if(command.mode==='daily'&&(command.level.generation?.challenge!=='daily'||![72,132,190].includes(command.level.generation.tileCount)))return this.reject('busy');
                if(command.mode!=='daily'&&command.level.generation?.challenge==='daily')return this.reject('busy');
                if (command.mode === 'arena' && command.level.generation?.tileCount !== 180) return this.reject('busy');
                return this.restart(command.sessionId, command.level, {mode:command.mode,roundId:command.roundId,roundSeconds:roundSecondsForLevel(command.level,command.mode)});
            }
            if (command.kind === 'revive') return this.revive(command.failureRevision);
            if (command.kind === 'expand-buffer') return this.expandBuffer(command.expectedCapacity);
            if(command.kind==='advance-time')return this.advanceTime(command.elapsedMs,command.comboElapsedMs);
            if(command.kind==='finish-arena')return this.finishArena(command.reason);
            if(command.kind==='next-level'){
                if(this.context.mode!=='normal'||this.position.phase!=='Won'||!this.nextLevelFactory)return this.reject('busy');
                const level=this.nextLevelFactory(this.level,{seconds:this.elapsedMs/1000,moves:this.moveCount});
                return this.restart(command.sessionId,level);
            }
            if(command.kind==='settle-layout')return this.settleLayout(command);
            if (command.kind === 'select') {
                if(this.position.phase==='Lost'||this.position.phase==='Won')return this.reject('terminal');
                const position=command.movingFrame?this.positionWithFrame(command.movingFrame):this.position;
                return position?this.select(command.blockId,position):this.reject('busy');
            }
            if (command.kind === 'use-tool') {
                if (this.position.phase === 'Lost' || this.position.phase === 'Won') return this.reject('terminal');
                if (this.snapshot.dailyToolRemaining?.[command.tool] === 0) return this.reject('daily-tool-exhausted');
                const position = command.movingFrame ? this.positionWithFrame(command.movingFrame) : this.position;
                return position ? this.useTool(command.tool, position) : this.reject('busy');
            }
            throw new Error('Unknown GameCommand kind');
        } finally {
            this.busy = false;
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.listeners.clear();
    }

    private reject(reason: RejectReason): RejectedCommand {
        return {
            accepted: false,
            reason,
            sessionId: this.sessionId,
            revision: this.revision,
        };
    }

    private allocateSessionId(previous: string): string {
        const next = this.nextSessionId();
        if (typeof next !== 'string' || next.length === 0) {
            throw new Error('nextSessionId must return a non-empty string');
        }
        if (next === previous) throw new Error('nextSessionId must not reuse a session id');
        return next;
    }

    private advanceTime(elapsedMs:number,comboElapsedMs=elapsedMs):CommandResult{
        if(this.position.phase==='Won'||this.position.phase==='Lost')return this.reject('terminal');
        if(!Number.isFinite(elapsedMs)||elapsedMs<=0||elapsedMs>this.context.roundSeconds*1000
            ||!Number.isFinite(comboElapsedMs)||comboElapsedMs<0||comboElapsedMs>elapsedMs)return this.reject('busy');
        const remaining=Math.max(0,this.remainingMs-elapsedMs),seconds=Math.ceil(remaining/1000);
        const spent=this.elapsedMs+Math.min(elapsedMs,this.remainingMs);
        const score=this.arenaScore?advanceArenaCombo(this.arenaScore,comboElapsedMs):null;
        const comboChanged=Math.ceil((score?.comboRemainingMs??0)/100)!==Math.ceil((this.snapshot.arenaScore?.comboRemainingMs??0)/100);
        if(remaining>0&&seconds===Math.ceil(this.remainingMs/1000)&&!comboChanged){this.remainingMs=remaining;this.elapsedMs=spent;this.arenaScore=score;return{accepted:true,snapshot:this.snapshot,events:[]};}
        const position=remaining===0?{...this.position,timedOut:true,phase:'Lost' as const,logicalLocks:[]}:this.position;
        if(remaining===0)assertPositionInvariants(position, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        const finalScore=score&&remaining===0?resetArenaCombo(score):score;
        const revision=this.revision+1,snapshot=remaining===0?this.buildSnapshot(position,this.sessionId,revision,this.moveCount,this.level,remaining,this.context,finalScore,this.arenaOutcome,spent):deepFreeze({...this.snapshot,revision,remainingSeconds:seconds,elapsedSeconds:Math.floor(spent/1000),arenaScore:finalScore});
        const events:GameEvent[]=remaining===0?[{kind:'session-ended',sessionId:this.sessionId,revision,eventId:this.sessionId+':'+revision+':timeout',payload:{outcome:'Lost',reason:'time-expired'}}]:[];
        this.remainingMs=remaining;this.elapsedMs=spent;this.arenaScore=finalScore;this.position=position;this.revision=revision;this.snapshot=snapshot;
        const result=deepFreeze<AcceptedCommand>({accepted:true,snapshot,events});this.notify(result);return result;
    }

    private finishArena(reason:ArenaFinishReason):CommandResult {
        if(this.context.mode!=='arena'||!this.arenaScore||this.arenaOutcome)return this.reject('busy');
        const terminal=this.snapshot.terminal;
        if(!(reason==='cleared'&&terminal?.outcome==='Won'
            ||reason==='declined-revive'&&(terminal?.reason==='full-buffer-stable'||terminal?.reason==='no-legal-moves')
            ||reason==='time-expired'&&terminal?.reason==='time-expired'))return this.reject('busy');
        const outcome:ArenaOutcome={outcome:'won',reason},revision=this.revision+1;
        const snapshot=deepFreeze({...this.snapshot,revision,arenaOutcome:outcome});
        const event:GameEvent={kind:'arena-finished',sessionId:this.sessionId,revision,eventId:this.sessionId+':'+revision+':arena-finish',payload:{...outcome,score:this.arenaScore}};
        const result=deepFreeze<AcceptedCommand>({accepted:true,snapshot,events:[event]});
        this.arenaOutcome=outcome;this.revision=revision;this.snapshot=snapshot;this.notify(result);return result;
    }

    private restart(oldSessionId: string,level=this.level,context=this.context): CommandResult {
        const issues=validateLevel(level);if(issues.length)throw Error('Invalid next level: '+issues.map(i=>i.code).join(','));
        level=deepFreeze(cloneLevel(level));
        context={...context,roundSeconds:roundSecondsForLevel(level,context.mode)};
        const nextSessionId = this.allocateSessionId(oldSessionId);
        const position = createInitialPosition(level);
        assertPositionInvariants(position, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        const arenaScore=context.mode==='arena'?initialArenaScore():null;
        const snapshot = this.buildSnapshot(position, nextSessionId, 0,0,level,context.roundSeconds*1000,context,arenaScore,null,0);
        const event = {
            sessionId: nextSessionId,
            revision: 0,
            eventId: nextSessionId + ':0:1',
            kind: 'session-restarted',
            payload: { oldSessionId, newSessionId: nextSessionId },
        } as GameEvent;
        const result = deepFreeze<AcceptedCommand>({
            accepted: true,
            snapshot,
            events: [event],
        });
        this.level=level;this.context=context;this.remainingMs=context.roundSeconds*1000;
        this.arenaScore=arenaScore;this.arenaOutcome=null;
        this.elapsedMs=0;
        this.sessionId = nextSessionId;
        this.revision = 0;this.moveCount=0;
        this.position = position;
        this.snapshot = snapshot;
        this.effectSequence = 0;
        this.awaitingDealPose = !!level.generation;
        this.clearedFlowerRanks = new Set<number>();
        this.blessingSetTriggered = false;
        this.zodiacBonusAwarded = false;
        this.notify(result);
        return result;
    }

    private positionWithFrame(frame:BoardPoseFrame):RulesPosition|null {
        if(frame.baseRevision!==this.revision)return null;
        const board=this.position.blocks.filter(b=>b.location==='board');
        if(frame.tiles.length!==board.length)return null;
        const poses=new Map(frame.tiles.map(t=>[t.id,t.pose]));
        if(poses.size!==board.length)return null;
        const changed = new Map<BlockID, Placement>();
        for(const b of board){
            const p=poses.get(b.definition.id);
            if(!p||![p.x,p.y,p.depth,p.angle,p.tilt,p.width].every(Number.isFinite)||p.x< -100||p.x>820||p.y<0||p.y>1280||p.depth< -100||p.depth>4096||p.width!==86)return null;
            if(p.rotation&&(!Array.isArray(p.rotation)||p.rotation.length!==4||!p.rotation.every(Number.isFinite)||Math.abs(p.rotation.reduce((n,v)=>n+v*v,0)-1)>.001))return null;
            if (!samePilePose(b.placement.pile, p)) changed.set(b.definition.id, copyPlacement({ ...b.placement, pile: p }));
        }
        if (!changed.size) return this.position;
        const sampled = { ...this.position, blocks: this.position.blocks.map(block => {
            const placement = changed.get(block.definition.id);
            return placement ? { ...block, placement } : block;
        }) };
        // 落稳同步有自己的最终桌面事务，首轮发牌不需要为尚未发布的姿态预热遮挡。
        if (!this.awaitingDealPose) inheritBoardExposure(this.position, sampled);
        return sampled;
    }

    private settleLayout(command:Extract<GameCommand,{kind:'settle-layout'}>):CommandResult {
        if(this.position.phase==='Lost'||this.position.phase==='Won')return this.reject('terminal');
        const sampled=this.positionWithFrame(command);if(!sampled)return this.reject('busy');
        if(this.level.generation){
            if(hasTileIntersections(sampled.blocks.filter(b=>b.location==='board').map(b=>({id:b.definition.id,count:b.definition.cards.length as 1|2,pose:b.placement.pile!}))))return this.reject('busy');
        }
        const prepared = this.awaitingDealPose && !this.level.generation?.tutorial ? ensureDealBackTile(sampled, this.level.concealedBlocks) : null;
        const next = prepared?.next ?? sampled;
        assertPositionInvariants(next, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);const revision=this.revision+1,snapshot=this.buildSnapshot(next,this.sessionId,revision);
        const events: GameEvent[] = prepared ? [{ kind: 'deal-back-placed', sessionId: this.sessionId, revision,
            eventId: this.sessionId + ':' + revision + ':deal-back', payload: { blockIds: prepared.blockIds } }] : [];
        this.awaitingDealPose = false;
        this.position=next;this.revision=revision;this.snapshot=snapshot;
        const result=deepFreeze<AcceptedCommand>({accepted:true,snapshot,events});this.notify(result);return result;
    }

    private useTool(tool: BoardTool, position: RulesPosition): CommandResult {
        if (tool === 'magnet') {
            if (!position.bufferIds.length) return this.reject('empty-magnet-buffer');
            const byId = new Map(position.blocks.map(block => [block.definition.id, block]));
            const faces = position.bufferIds.flatMap(id => byId.get(id)!.definition.cards);
            const sameBase = new Set(faces.slice(1).filter((card, index) => cardsEqual(card, faces[index])).map(cardKey));
            let first: { id: BlockID; priority: number } | undefined;
            let needsSpace = false;
            const exhausted = {};
            let pairWork = 2048;
            const acceptPair = this.level.ensureSolvableAfterWin ? (state: RulesPosition, pair: MatchCandidate): boolean => {
                if (pairWork <= 0) return false;
                try { return isSafeWinningPair(state, pair, { checkpoint: () => { if (--pairWork < 0) throw exhausted; } }); }
                catch (error) { if (error === exhausted) return false; throw error; }
            } : undefined;
            for (const block of position.blocks) {
                const id = block.definition.id;
                if (block.location !== 'board' || position.logicalLocks.includes(id)) continue;
                const prospective = beginSelect(position, id);
                // 不可能参与任何配方的牌不做深搜；只在实际搭配候选上验证将牌安全。
                if (!enumerateCandidates(prospective).some(candidate => candidate.blockIds.includes(id))) continue;
                const candidate = chooseCandidate(prospective, id, sameBase, acceptPair);
                if (!candidate?.blockIds.includes(id)) continue;
                if (!canMagnetInsert(position, id).legal) { needsSpace = true; continue; }
                const heldPair = candidate.kind === 'pair' && candidate.blockIds.some(b => position.bufferIds.includes(b));
                const priority = heldPair ? 2 : Number(candidate.kind !== 'chi' && sameBase.has(cardKey(candidate.cards[0])));
                if (!first || priority > first.priority) first = { id, priority };
                if (priority === 2) break;
            }
            return first ? this.select(first.id, position, sameBase)
                : this.reject(needsSpace ? 'insufficient-space' : 'no-magnet-match');
        }
        if (tool !== 'remove' && tool !== 'flip' && tool !== 'shuffle') throw new Error('Unknown board tool');
        const start = tool === 'shuffle' ? this.nowMs?.() : undefined;
        const change = tool === 'remove' ? returnBufferToTop(position, this.returnSeed())
            : tool === 'flip' ? flipExposed(position, this.level.concealedBlocks)
            : redealBoard(position, (this.level.generation?.seed ?? 888) ^ Math.imul(this.revision + 1, 2654435761), this.level.concealedBlocks,
                start === undefined ? undefined : () => this.nowMs!() - start < SHUFFLE_PLANNING_BUDGET_MS);
        if (!change) return this.reject(tool === 'remove' ? (position.bufferIds.length ? 'no-table-space' : 'empty-buffer')
            : tool === 'flip' ? 'no-back-tile' : 'shuffle-unavailable');
        assertPositionInvariants(change.next, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        const revision = this.revision + 1;
        const snapshot = this.withDailyToolUsed(this.buildSnapshot(change.next, this.sessionId, revision), tool);
        const event: GameEvent = { kind: 'tool-used', eventId: this.sessionId + ':' + revision + ':1',
            sessionId: this.sessionId, revision, payload: { tool, blockIds: change.blockIds,
                ...(tool === 'shuffle' ? { clearingRoute: change.clearingRoute } : {}) } };
        const result = deepFreeze<AcceptedCommand>({ accepted: true, snapshot, events: [event] });
        this.position = change.next;
        this.revision = revision;
        this.snapshot = snapshot;
        // 洗牌已连同暗牌姿态完成证明，落稳后不能再补翻另一张牌破坏层序。
        if (tool === 'shuffle') this.awaitingDealPose = false;
        this.notify(result);
        return result;
    }

    private returnSeed(): number {
        return (this.level.generation?.seed ?? 888) ^ Math.imul(this.revision + 1, 2654435761);
    }

    private expandBuffer(expectedCapacity: number): CommandResult {
        const from = bufferCapacityOf(this.position);
        if (this.position.phase === 'Lost' || this.position.phase === 'Won') return this.reject('terminal');
        if (expectedCapacity !== from || from >= 8) return this.reject('busy');
        const next = { ...this.position, bufferCapacity: (from + 1) as 7 | 8 };
        assertPositionInvariants(next, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        const revision = this.revision + 1, snapshot = this.buildSnapshot(next, this.sessionId, revision);
        const event: GameEvent = { kind: 'buffer-expanded', sessionId: this.sessionId, revision,
            eventId: this.sessionId + ':' + revision + ':expand', payload: { from, to: from + 1 } };
        const result = deepFreeze<AcceptedCommand>({ accepted: true, snapshot, events: [event] });
        this.position = next; this.revision = revision; this.snapshot = snapshot; this.notify(result);
        return result;
    }

    private revive(failureRevision: number): CommandResult {
        const timeout=this.context.mode==='arena'&&this.snapshot.terminal?.reason==='time-expired';
        if (this.arenaOutcome || failureRevision !== this.revision || !timeout&&this.snapshot.terminal?.reason !== 'full-buffer-stable') return this.reject('busy');
        const phase:GamePhase = this.position.melds.length === 4 ? 'Tenpai' : 'Collecting';
        const revived:RulesPosition={ ...this.position, phase,timedOut:false };
        const change = this.position.bufferIds.length?returnBufferToTop(revived, this.returnSeed())
            :timeout?{next:revived,blockIds:[]}:null;
        if (!change) return this.reject('no-table-space');
        assertPositionInvariants(change.next, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        const remaining=timeout?ARENA_TIMEOUT_REVIVE_SECONDS*1000:this.remainingMs;
        const revision = this.revision + 1, snapshot = this.buildSnapshot(change.next, this.sessionId, revision,this.moveCount,this.level,remaining);
        const events: GameEvent[] = [
            { kind: 'tool-used', sessionId: this.sessionId, revision, eventId: this.sessionId + ':' + revision + ':return',
                payload: { tool: 'remove', blockIds: change.blockIds } },
            { kind: 'session-revived', sessionId: this.sessionId, revision, eventId: this.sessionId + ':' + revision + ':revive',
                payload: { reason: timeout?'time-expired':'full-buffer-stable', returnedBlockIds: change.blockIds } },
        ];
        const result = deepFreeze<AcceptedCommand>({ accepted: true, snapshot, events });
        this.position = change.next; this.remainingMs=remaining;this.revision = revision; this.snapshot = snapshot;
        this.notify(result);
        return result;
    }

    private select(blockId: BlockID, position: RulesPosition, magnetBase?: ReadonlySet<string>): CommandResult {
        // 中文注释：运动采样与选牌同一事务；瞬间接触不挡别处选牌，正式落稳仍严格验交。
        const probe = magnetBase ? canMagnetInsert(position, blockId) : canVirtualInsert(position, blockId);
        if (!probe.legal) return this.reject(probe.reason);

        const selected = position.blocks.find(block => block.definition.id === blockId);
        if (!selected) throw new Error('Selected block is missing from position');
        const nextRevision = this.revision + 1;
        const virtualInsert = false; // 中文注释：严格已解锁容量；保留旧事件字段，永不虚拟超额入槽。
        const from = copyPlacement(selected.placement);
        const beforeSelectable = this.selectableBoardIds(position);
        const events: GameEvent[] = [];
        let eventSequence = 1;
        const pushEvent = <K extends GameEvent['kind']>(kind: K, payload: PayloadOf<K>): void => {
            eventSequence++;
            events.push({
                sessionId: this.sessionId,
                revision: nextRevision,
                eventId: this.sessionId + ':' + nextRevision + ':' + eventSequence,
                kind,
                payload,
            } as GameEvent);
        };
        if (magnetBase) pushEvent('tool-used', { tool: 'magnet', blockIds: [blockId] });

        let currentPhase: GamePhase = position.phase;
        const notePhase = (next: GamePhase): void => {
            if (next === currentPhase) return;
            const previous = currentPhase;
            currentPhase = next;
            pushEvent('phase-changed', { from: previous, to: next });
        };

        let working = beginSelect(position, blockId);
        let pendingNewBlock: BlockID | null = blockId;
        let effectSequence = this.effectSequence;
        let repairChecked = false;
        let faceRepaired = false;
        const acceptPair = this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined;

        while (working.phase !== 'Won' && working.phase !== 'Lost') {
            const candidate = chooseCandidate(working, pendingNewBlock, pendingNewBlock ? magnetBase : undefined, acceptPair);
            pendingNewBlock = null;
            if (!candidate) {
                if (this.level.generation && !working.closedUnits && !repairChecked) {
                    repairChecked = true;
                    const pending = evaluateTerminal(working, true, acceptPair);
                    const remaining = working.blocks.reduce((total, block) =>
                        block.location === 'board' || block.location === 'buffer' ? total + block.definition.cards.length : total, 0);
                    const canRepair = !pending.terminal || pending.terminal.reason === 'no-legal-moves';
                    const repair = canRepair && (pending.stalled || pending.terminal?.reason === 'no-legal-moves' || remaining <= 12)
                        ? planResidualRepair(working) : null;
                    if (repair) {
                        working = applyFaceRepairs(working, repair.changes);
                        faceRepaired = true;
                        pushEvent('endgame-planned', { changes: repair.changes, route: repair.route, visited: repair.visited, retained: [] });
                        // 修的是底槽牌时，重新走同一条配方结算链。
                        continue;
                    }
                }
                break;
            }
            const step = applyCombination(working, candidate, acceptPair);
            if (candidate.kind !== 'pair') {
                const meld = step.counted
                    ? step.next.melds[step.next.melds.length - 1]
                    : transientMeld(candidate, 'TX-' + nextRevision + '-' + events.length);
                pushEvent('combination-resolved', { meld: copyMeld(meld), counted: step.counted });
            }
            working = step.next;
            notePhase(working.phase);

            if (step.winningHand) {
                const fan = calculateFan(step.winningHand);
                let targets = selectUltimateTargets(working, fan.power);
                let pairCleanup = selectPairCleanupTargets(working, step.winningHand.pair);
                // 先验证虚拟清除后的完整残局，再一次性提交；失败不污染旧快照。
                const plan: ReturnType<typeof planEndgame> = this.level.ensureSolvableAfterWin
                    ? planEndgame(working, targets, pairCleanup, true)
                        ?? planEndgame(working, [], pairCleanup, true) : null;
                repairChecked = true;
                faceRepaired = faceRepaired || !!plan?.changes.length;
                // 搜索预算耗尽不等于操作非法；玩家合法选牌与胡牌必须正常提交。
                if (plan) { targets = plan.targets; pairCleanup = plan.cleanup; }
                else if (this.level.ensureSolvableAfterWin) {
                    // 将牌伙伴同样可能是其余牌唯一的搭档；未证明安全时两类额外消牌都取消。
                    targets = [];
                    pairCleanup = [];
                }
                effectSequence++;
                const effectId = 'fx-' + this.sessionId + '-' + effectSequence;
                const ultimate = this.makeUltimateSnapshot(
                    fan,
                    effectId,
                    step.winningHand,
                    targets,
                    pairCleanup,
                    nextRevision,
                );
                // 规划只做原位牌面调整，交换时同步更新已移除牌的库存账面。
                working = applyFaceRepairs(settleUltimate(working, targets, pairCleanup), plan?.changes ?? []);
                notePhase(working.phase);
                pushEvent('ultimate-resolved', ultimate);
                if (plan && !plan.structureProof) pushEvent('endgame-planned', { changes: plan.changes, route: plan.route, visited: plan.visited, retained: plan.retained });
            }
        }

        inheritBoardExposure(position, working);
        const evaluation = evaluateTerminal(working, true, acceptPair);
        if (evaluation.terminal?.outcome === 'Won') {
            working = removeMeldAndPairBlocks(working);
            working = { ...working, phase: 'Won', logicalLocks: [] };
            notePhase('Won');
        } else if (evaluation.terminal?.outcome === 'Lost') {
            working = { ...working, phase: 'Lost' };
            notePhase('Lost');
        }

        const afterSelectable = this.selectableBoardIds(working);
        const newlySelectable = Array.from(afterSelectable)
            .filter(id => !beforeSelectable.has(id))
            .sort();
        if (newlySelectable.length > 0) {
            pushEvent('board-unlocked', { newlySelectable });
        }
        const terminal = evaluateTerminal(working, true, acceptPair).terminal;
        if (terminal) pushEvent('session-ended', copyTerminal(terminal));

        const finalLocation = working.blocks.find(block => block.definition.id === blockId)?.location;
        const finalRegion = finalLocation === 'buffer' ? 'buffer' : finalLocation === 'meld' ? 'meld' : 'removed';
        events.unshift({
            sessionId: this.sessionId,
            revision: nextRevision,
            eventId: this.sessionId + ':' + nextRevision + ':1',
            kind: 'block-selected',
            payload: { blockId, from, finalRegion, virtualInsert },
        } as GameEvent);

        assertPositionInvariants(working, this.level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        let score = this.arenaScore;
        let nextRemainingMs = this.remainingMs;
        const nextClearedFlowers = new Set(this.clearedFlowerRanks);
        let nextBlessingTriggered = this.blessingSetTriggered;
        let nextZodiacAwarded = this.zodiacBonusAwarded;
        const noteSpecialCards = (cards: readonly Card[]): void => {
            for (const card of cards) {
                if (card.suit === 'zodiac' && !nextZodiacAwarded) {
                    nextZodiacAwarded = true;
                    if (score) {
                        score = awardArenaBonus(score, ARENA_ZODIAC_BONUS_POINTS);
                        pushEvent('special-bonus-triggered', {
                            kind: 'zodiac-sheep',
                            bonusPoints: ARENA_ZODIAC_BONUS_POINTS,
                            label: '剪纸羊年彩蛋 · 积分 +' + ARENA_ZODIAC_BONUS_POINTS,
                        });
                    } else {
                        nextRemainingMs += ZODIAC_BONUS_SECONDS * 1000;
                        pushEvent('special-bonus-triggered', {
                            kind: 'zodiac-sheep',
                            bonusSeconds: ZODIAC_BONUS_SECONDS,
                            label: '剪纸羊年彩蛋 · 倒计时 +' + ZODIAC_BONUS_SECONDS + '秒',
                        });
                    }
                } else if (card.suit === 'hua') {
                    nextClearedFlowers.add(card.rank);
                    if (!nextBlessingTriggered && nextClearedFlowers.size === 4) {
                        nextBlessingTriggered = true;
                        pushEvent('special-bonus-triggered', {
                            kind: 'blessing-set',
                            label: '四花齐消 · 吉运加持',
                        });
                    }
                }
            }
        };
        const baseEvents = events.slice();
        for (const event of baseEvents) {
            if (event.kind === 'combination-resolved') {
                if (score) score = awardArenaMeld(score, event.payload.meld.kind);
                noteSpecialCards(event.payload.meld.cards);
            } else if (event.kind === 'ultimate-resolved') {
                if (score) score = awardArenaHu(score, event.payload.fan);
                noteSpecialCards(event.payload.hand.pair.cards);
                for (const cleanup of event.payload.pairCleanup) noteSpecialCards(cleanup.cards);
                for (const target of event.payload.targets) {
                    for (const block of target.blocks) noteSpecialCards(block.definition.cards);
                }
            }
        }
        if (score && working.phase === 'Lost') score = resetArenaCombo(score);
        const nextSnapshot = this.buildSnapshot(working, this.sessionId, nextRevision, this.moveCount + 1, this.level, nextRemainingMs, this.context, score);
        const snapshot = magnetBase ? this.withDailyToolUsed(nextSnapshot, 'magnet') : nextSnapshot;
        const result = deepFreeze<AcceptedCommand>({
            accepted: true,
            snapshot,
            events,
        });

        this.position = working;
        this.remainingMs = nextRemainingMs;
        this.clearedFlowerRanks = nextClearedFlowers;
        this.blessingSetTriggered = nextBlessingTriggered;
        this.zodiacBonusAwarded = nextZodiacAwarded;
        this.arenaScore = score;
        this.revision = nextRevision;this.moveCount++;
        this.snapshot = snapshot;
        this.effectSequence = effectSequence;
        this.notify(result);
        return result;
    }

    private selectableBoardIds(position: RulesPosition): Set<BlockID> {
        const ids = new Set<BlockID>();
        for (const block of position.blocks) {
            if (block.location === 'board' && canSelect(position, block.definition.id).legal) {
                ids.add(block.definition.id);
            }
        }
        return ids;
    }

    private makeUltimateSnapshot(
        result: FanResult,
        effectId: string,
        hand: WinningHand,
        targets: readonly UltimateTarget[],
        pairCleanup: readonly PairCleanupRecord[],
        revision: number,
    ): UltimateSnapshot {
        const base = {
            effectId,
            sessionId: this.sessionId,
            revision,
            hand: copyHand(hand),
            targets: targets.map(copyTarget),
            pairCleanup: pairCleanup.map(copyPairCleanup),
        };
        return { ...base, ...result };
    }

    private withDailyToolUsed(snapshot: GameSnapshot, tool: BoardTool): GameSnapshot {
        const remaining = snapshot.dailyToolRemaining;
        return remaining ? { ...snapshot, dailyToolRemaining: { ...remaining, [tool]: remaining[tool] - 1 } } : snapshot;
    }

    private buildSnapshot(position: RulesPosition, sessionId: string, revision: number,moveCount=this.moveCount,level=this.level,remainingMs=this.remainingMs,context=this.context,arenaScore=this.arenaScore,arenaOutcome=this.arenaOutcome,elapsedMs=this.elapsedMs): GameSnapshot {
        const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
        const boardBlockIds = new Set(position.blocks.filter(block => block.location === 'board').map(block => block.definition.id));
        const bufferSingles = position.bufferIds
            .map(id => blockById.get(id))
            .filter(block => block !== undefined && block.definition.kind === 'single');

        const board: BoardBlockSnapshot[] = position.blocks
            .filter(block => block.location === 'board')
            .sort((a, b) => a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0)
            .map(block => {
                const probe = canSelect(position, block.definition.id);
                const selectable = probe.legal;
                const concealed = concealedOnBoard(position, block, level.concealedBlocks);
                let highlight: BoardBlockSnapshot['highlight'] = 'none';
                if (selectable && !concealed) {
                    const single = block.definition.kind === 'single';
                    let tenpaiMatch = position.phase === 'Tenpai' && single && bufferSingles.some(bufferBlock =>
                        bufferBlock !== undefined && bufferBlock.definition.kind === 'single' &&
                        cardsEqual(bufferBlock.definition.cards[0], block.definition.cards[0]));
                    let winningPair = position.phase === 'Tenpai' && block.definition.kind === 'identicalPair';
                    if ((tenpaiMatch || winningPair) && level.ensureSolvableAfterWin) {
                        const safe = canVirtualInsert(position, block.definition.id).legal
                            && chooseCandidate(beginSelect(position, block.definition.id), block.definition.id, undefined, safePairHint)?.kind === 'pair';
                        tenpaiMatch = tenpaiMatch && safe;
                        winningPair = winningPair && safe;
                    }
                    highlight = winningPair ? 'winning-pair' : tenpaiMatch ? 'tenpai-match' : 'normal';
                }
                return {
                    definition: copyDefinition(block.definition),
                    concealed,
                    placement: copyPlacement(block.placement),
                    selectable,
                    disabledReason: eventDisabledReason(probe),
                    highlight,
                };
            });

        const buffer: BufferBlockSnapshot[] = [];
        let startSlot = 0;
        for (const blockId of position.bufferIds) {
            const block = blockById.get(blockId);
            if (!block) throw new Error('Snapshot buffer references missing block ' + blockId);
            const slotCount = block.definition.cards.length === 2 ? 2 : 1;
            buffer.push({
                blockId,
                cards: Array.from(block.definition.cards, copyCard),
                startSlot,
                slotCount,
            });
            startSlot += slotCount;
        }

        const groups: GroupSnapshot[] = position.groups
            .slice()
            .sort((a, b) => a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0)
            .map(group => ({
                groupId: group.definition.id,
                integrity: group.integrity,
                everBroken: group.everBroken,
                remainingBoardBlockIds: group.definition.blockIds
                    .filter(id => boardBlockIds.has(id))
                    .sort(),
            }));

        const evaluation = evaluateTerminal(position, true, level.ensureSolvableAfterWin ? isSafeWinningPair : undefined);
        const auditBlocks = position.blocks
            .slice()
            .sort((a, b) => a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0)
            .map(block => ({
                blockId: block.definition.id,
                ...(block.retired?{retired:true,tileCount:0}:{}),
                location: block.location,
                enterOrder: block.enterOrder,
            }));

        return deepFreeze<GameSnapshot>({
            arenaScore,arenaOutcome,
            elapsedSeconds:Math.floor(elapsedMs/1000),
            mode: context.mode,
            ...(context.mode === 'daily' ? {
                dailyToolRemaining: (sessionId === this.sessionId ? this.snapshot?.dailyToolRemaining : undefined) ?? DAILY_TOOL_LIMITS,
            } : {}),
            roundId: context.roundId,
            roundSeconds: context.roundSeconds,
            sessionId,
            revision,moveCount,
            levelId: level.id,
            levelNumber:level.generation?.levelNumber,
            generation:level.generation?{...level.generation,profile:level.generation.profile?{...level.generation.profile}:undefined}:undefined,
            remainingSeconds:Math.ceil(remainingMs/1000),
            contentVersion: level.contentVersion,
            phase: position.phase,
            board,
            buffer,
            occupiedSlots: startSlot,
            bufferCapacity: bufferCapacityOf(position),
            melds: position.melds.map(copyMeld),
            groups,
            terminal: evaluation.terminal === null ? null : copyTerminal(evaluation.terminal),
            stalled: evaluation.stalled,
            deferredWinningPair: position.phase === 'Tenpai' && !evaluation.terminal
                && enumerateCandidates(position).some(candidate => candidate.kind === 'pair'),
            audit: {
                totalTileCount: position.blocks.reduce((total, block) => total + (block.retired?0:block.definition.cards.length), 0),
                blocks: auditBlocks,
            },
        });
    }

    private notify(result: AcceptedCommand): void {
        for (const listener of Array.from(this.listeners)) {
            try {
                listener(result);
            } catch (error) {
                try {
                    this.onSubscriberError?.(error);
                } catch {
                    // Diagnostics injection must not break an already committed transaction.
                }
            }
        }
    }
}

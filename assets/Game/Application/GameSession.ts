import {hasTileIntersections} from '../Domain/MahjongContacts';
/**
 * 唯一局状态写入者。一次命令一次同步事务；提交前失败不改变状态和 revision。
 * 仅依赖 Domain，不依赖 cc、Framework、Presentation、随机、网络或存储。
 */

import { concealedOnBoard, ensureDealBackTile, flipFirstBack, redealBoard, removeRightmost } from '../Domain/BoardTools';
import type { BoardTool } from '../Domain/BoardTools';
import { cardKey, cardsEqual } from '../Domain/CardTypes';
import type { Card } from '../Domain/CardTypes';
import type { BlockDefinition, BlockID } from '../Domain/BlockTypes';
import type { LevelDefinition, Placement } from '../Domain/LevelDefinition';
import { assertPositionInvariants, deriveGroupState } from '../Domain/GameState';
import type {
    GamePhase,
    FanResult,
    MatchCandidate,
    MeldRecord,
    PairCleanupRecord,
    RulesPosition,
    TerminalState,
    UltimateSnapshot,
    UltimateTarget,
    WinningHand,
} from '../Domain/GameState';
import { chooseCandidate } from '../Domain/CombinationResolver';
import { applyCombination, selectPairCleanupTargets } from '../Domain/HandResolver';
import { canSelect } from '../Domain/BoardRules';
import { canVirtualInsert, evaluateTerminal } from '../Domain/TerminalRules';
import { calculateFan, selectUltimateTargets } from '../Domain/UltimateResolver';
import { planEndgame, planResidualRepair, settleUltimate } from '../Domain/EndgamePlanner';
import { applySingleFaceRepair } from '../Domain/TailRepartition';
import { validateLevel } from '../Domain/LevelValidator';
import type { BoardPoseFrame, GameCommand, RejectReason } from './GameCommand';
import type { GameEvent } from './GameEvent';
import type {
    BoardBlockSnapshot,
    BufferBlockSnapshot,
    GameSnapshot,
    GroupSnapshot,
} from './GameSnapshot';

export interface SessionOptions {
    readonly level: LevelDefinition;
    readonly nextSessionId: () => string;
    readonly nextLevel?: (current:LevelDefinition,stats:{seconds:number;moves:number})=>LevelDefinition;
    readonly onSubscriberError?: (error: unknown) => void;
}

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

const BUFFER_CAPACITY = 7;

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
        bufferIds: Array.from(position.bufferIds).concat(blockId),
    });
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

function eventDisabledReason(position: RulesPosition, blockId: BlockID): 'blocked' | 'locked' | 'terminal' | null {
    const probe = canSelect(position, blockId);
    if (probe.legal) return null;
    if (probe.reason === 'blocked' || probe.reason === 'locked' || probe.reason === 'terminal') return probe.reason;
    return 'blocked';
}

/** 游戏会话；构造参数见 SessionOptions。 */
export class GameSession {
    private level: LevelDefinition;
    private readonly nextLevelFactory?:SessionOptions['nextLevel'];
    private remainingMs=360000;
    private readonly nextSessionId: () => string;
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

    constructor(options: SessionOptions) {
        if (!options || typeof options !== 'object') throw new Error('GameSession requires options');
        if (typeof options.nextSessionId !== 'function') throw new Error('GameSession requires nextSessionId');
        const issues = validateLevel(options.level);
        if (issues.length > 0) {
            throw new Error('Invalid level: ' + issues.map(issue => issue.code + '@' + issue.path).join(', '));
        }
        this.level = deepFreeze(cloneLevel(options.level));
        this.nextSessionId = options.nextSessionId;
        this.nextLevelFactory=options.nextLevel;
        this.onSubscriberError = options.onSubscriberError;
        this.sessionId = this.allocateSessionId('');
        this.position = createInitialPosition(this.level);
        this.awaitingDealPose = !!this.level.generation;
        assertPositionInvariants(this.position);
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

    dispatch(command: GameCommand): CommandResult {
        if (this.disposed) throw new Error('GameSession is disposed');
        if (this.busy) return this.reject('busy');
        if (!command || typeof command !== 'object' || command.sessionId !== this.sessionId) {
            return this.reject('stale-session');
        }
        this.busy = true;
        try {
            if (command.kind === 'restart') return this.restart(command.sessionId);
            if(command.kind==='advance-time')return this.advanceTime(command.elapsedMs);
            if(command.kind==='next-level'){
                if(this.position.phase!=='Won'||!this.nextLevelFactory)return this.reject('busy');
                const level=this.nextLevelFactory(this.level,{seconds:(360000-this.remainingMs)/1000,moves:this.moveCount});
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

    private advanceTime(elapsedMs:number):CommandResult{
        if(this.position.phase==='Won'||this.position.phase==='Lost')return this.reject('terminal');
        if(!Number.isFinite(elapsedMs)||elapsedMs<=0||elapsedMs>360000)return this.reject('busy');
        const remaining=Math.max(0,this.remainingMs-elapsedMs),seconds=Math.ceil(remaining/1000);
        if(remaining>0&&seconds===Math.ceil(this.remainingMs/1000)){this.remainingMs=remaining;return{accepted:true,snapshot:this.snapshot,events:[]};}
        const position=remaining===0?{...this.position,timedOut:true,phase:'Lost' as const,logicalLocks:[]}:this.position;
        if(remaining===0)assertPositionInvariants(position);
        const revision=this.revision+1,snapshot=remaining===0?this.buildSnapshot(position,this.sessionId,revision,this.moveCount,this.level,remaining):deepFreeze({...this.snapshot,revision,remainingSeconds:seconds});
        const events:GameEvent[]=remaining===0?[{kind:'session-ended',sessionId:this.sessionId,revision,eventId:this.sessionId+':'+revision+':timeout',payload:{outcome:'Lost',reason:'time-expired'}}]:[];
        this.remainingMs=remaining;this.position=position;this.revision=revision;this.snapshot=snapshot;
        const result=deepFreeze<AcceptedCommand>({accepted:true,snapshot,events});this.notify(result);return result;
    }

    private restart(oldSessionId: string,level=this.level): CommandResult {
        const issues=validateLevel(level);if(issues.length)throw Error('Invalid next level: '+issues.map(i=>i.code).join(','));
        level=deepFreeze(cloneLevel(level));
        const nextSessionId = this.allocateSessionId(oldSessionId);
        const position = createInitialPosition(level);
        assertPositionInvariants(position);
        const snapshot = this.buildSnapshot(position, nextSessionId, 0,0,level,360000);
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
        this.level=level;this.remainingMs=360000;
        this.sessionId = nextSessionId;
        this.revision = 0;this.moveCount=0;
        this.position = position;
        this.snapshot = snapshot;
        this.effectSequence = 0;
        this.awaitingDealPose = !!level.generation;
        this.notify(result);
        return result;
    }

    private positionWithFrame(frame:BoardPoseFrame):RulesPosition|null {
        if(frame.baseRevision!==this.revision)return null;
        const board=this.position.blocks.filter(b=>b.location==='board');
        if(frame.tiles.length!==board.length||new Set(frame.tiles.map(t=>t.id)).size!==board.length)return null;
        const poses=new Map(frame.tiles.map(t=>[t.id,t.pose]));
        for(const b of board){
            const p=poses.get(b.definition.id);
            if(!p||![p.x,p.y,p.depth,p.angle,p.tilt,p.width].every(Number.isFinite)||p.x< -100||p.x>820||p.y<0||p.y>1280||p.depth< -100||p.depth>4096||p.width!==86)return null;
            if(p.rotation&&(!Array.isArray(p.rotation)||p.rotation.length!==4||!p.rotation.every(Number.isFinite)||Math.abs(p.rotation.reduce((n,v)=>n+v*v,0)-1)>.001))return null;
        }
        return {...this.position,blocks:this.position.blocks.map(b=>b.location==='board'?{...b,placement:copyPlacement({...b.placement,pile:poses.get(b.definition.id)!})}:b)};
    }

    private settleLayout(command:Extract<GameCommand,{kind:'settle-layout'}>):CommandResult {
        if(this.position.phase==='Lost'||this.position.phase==='Won')return this.reject('terminal');
        const sampled=this.positionWithFrame(command);if(!sampled)return this.reject('busy');
        if(this.level.generation){
            if(hasTileIntersections(sampled.blocks.filter(b=>b.location==='board').map(b=>({id:b.definition.id,count:b.definition.cards.length as 1|2,pose:b.placement.pile!}))))return this.reject('busy');
        }
        const prepared = this.awaitingDealPose ? ensureDealBackTile(sampled, this.level.concealedBlocks) : null;
        const next = prepared?.next ?? sampled;
        assertPositionInvariants(next);const revision=this.revision+1,snapshot=this.buildSnapshot(next,this.sessionId,revision);
        const events: GameEvent[] = prepared ? [{ kind: 'deal-back-placed', sessionId: this.sessionId, revision,
            eventId: this.sessionId + ':' + revision + ':deal-back', payload: { blockIds: prepared.blockIds } }] : [];
        this.awaitingDealPose = false;
        this.position=next;this.revision=revision;this.snapshot=snapshot;
        const result=deepFreeze<AcceptedCommand>({accepted:true,snapshot,events});this.notify(result);return result;
    }

    private useTool(tool: BoardTool, position: RulesPosition): CommandResult {
        if (tool === 'magnet') {
            const byId = new Map(position.blocks.map(block => [block.definition.id, block]));
            const faces = position.bufferIds.flatMap(id => byId.get(id)!.definition.cards);
            const sameBase = new Set(faces.slice(1).filter((card, index) => cardsEqual(card, faces[index])).map(cardKey));
            let first: BlockID | undefined;
            for (const block of position.blocks) {
                const id = block.definition.id;
                if (block.location !== 'board' || concealedOnBoard(position, block, this.level.concealedBlocks)
                    || !canVirtualInsert(position, id).legal) continue;
                const candidate = chooseCandidate(beginSelect(position, id), id, sameBase);
                if (!candidate?.blockIds.includes(id)) continue;
                if (candidate.kind !== 'chi' && sameBase.has(cardKey(candidate.cards[0]))) return this.select(id, position, sameBase);
                first ??= id;
            }
            return first ? this.select(first, position, sameBase) : this.reject('no-magnet-match');
        }
        if (tool !== 'remove' && tool !== 'flip' && tool !== 'shuffle') throw new Error('Unknown board tool');
        const change = tool === 'remove' ? removeRightmost(position)
            : tool === 'flip' ? flipFirstBack(position, this.level.concealedBlocks)
            : redealBoard(position, (this.level.generation?.seed ?? 888) ^ Math.imul(this.revision + 1, 2654435761), this.level.concealedBlocks);
        if (!change) return this.reject(tool === 'remove' ? (position.bufferIds.length ? 'no-table-space' : 'empty-buffer')
            : tool === 'flip' ? 'no-back-tile' : 'shuffle-unavailable');
        assertPositionInvariants(change.next);
        const revision = this.revision + 1;
        const snapshot = this.buildSnapshot(change.next, this.sessionId, revision);
        const event: GameEvent = { kind: 'tool-used', eventId: this.sessionId + ':' + revision + ':1',
            sessionId: this.sessionId, revision, payload: { tool, blockIds: change.blockIds } };
        const result = deepFreeze<AcceptedCommand>({ accepted: true, snapshot, events: [event] });
        this.position = change.next;
        this.revision = revision;
        this.snapshot = snapshot;
        if (tool === 'shuffle') this.awaitingDealPose = true;
        this.notify(result);
        return result;
    }

    private select(blockId: BlockID, position: RulesPosition, magnetBase?: ReadonlySet<string>): CommandResult {
        // 中文注释：运动采样与选牌同一事务；瞬间接触不挡别处选牌，正式落稳仍严格验交。
        const probe = canVirtualInsert(position, blockId);
        if (!probe.legal) return this.reject(probe.reason);

        const selected = position.blocks.find(block => block.definition.id === blockId);
        if (!selected) throw new Error('Selected block is missing from position');
        const nextRevision = this.revision + 1;
        const virtualInsert = false; // 中文注释：严格七格；保留旧事件字段，永不产生虚拟超额入槽。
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

        while (working.phase !== 'Won' && working.phase !== 'Lost') {
            const candidate = chooseCandidate(working, pendingNewBlock, pendingNewBlock ? magnetBase : undefined);
            pendingNewBlock = null;
            if (!candidate) {
                if (this.level.generation && !repairChecked) {
                    repairChecked = true;
                    const pending = evaluateTerminal(working);
                    const remaining = working.blocks.reduce((total, block) =>
                        block.location === 'board' || block.location === 'buffer' ? total + block.definition.cards.length : total, 0);
                    const repair = !pending.terminal && (pending.stalled || remaining <= 12) ? planResidualRepair(working) : null;
                    if (repair) {
                        working = applySingleFaceRepair(working, repair.changes[0]);
                        faceRepaired = true;
                        pushEvent('endgame-planned', { changes: repair.changes, route: repair.route, visited: repair.visited, retained: [] });
                        // 修的是底槽牌时，重新走同一条配方结算链。
                        continue;
                    }
                }
                break;
            }
            const step = applyCombination(working, candidate);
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
                const plan: ReturnType<typeof planEndgame> = this.level.ensureSolvableAfterWin && !faceRepaired
                    ? planEndgame(working, targets, pairCleanup, true) : null;
                repairChecked = true;
                faceRepaired = faceRepaired || !!plan?.changes.length;
                // 找不到单张解法时仍正常结算胡牌，原样保留幸存牌。
                if (plan) { targets = plan.targets; pairCleanup = plan.cleanup; }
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
                // 规划只给目标与一张修复的差异。按正式清除逻辑提交，保留幸存实体及其姿态。
                working = applySingleFaceRepair(settleUltimate(working, targets, pairCleanup), plan?.changes[0]);
                notePhase(working.phase);
                pushEvent('ultimate-resolved', ultimate);
                if (plan) pushEvent('endgame-planned', { changes: plan.changes, route: plan.route, visited: plan.visited, retained: plan.retained });
            }
        }

        const evaluation = evaluateTerminal(working);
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
        const terminal = evaluateTerminal(working).terminal;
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

        assertPositionInvariants(working);
        const snapshot = this.buildSnapshot(working, this.sessionId, nextRevision,this.moveCount+1);
        const result = deepFreeze<AcceptedCommand>({
            accepted: true,
            snapshot,
            events,
        });

        this.position = working;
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

    private buildSnapshot(position: RulesPosition, sessionId: string, revision: number,moveCount=this.moveCount,level=this.level,remainingMs=this.remainingMs): GameSnapshot {
        const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
        const boardBlockIds = new Set(position.blocks.filter(block => block.location === 'board').map(block => block.definition.id));
        const bufferSingles = position.bufferIds
            .map(id => blockById.get(id))
            .filter(block => block !== undefined && block.definition.kind === 'single');

        const board: BoardBlockSnapshot[] = position.blocks
            .filter(block => block.location === 'board')
            .sort((a, b) => a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0)
            .map(block => {
                const selectable = canSelect(position, block.definition.id).legal;
                const concealed = concealedOnBoard(position, block, level.concealedBlocks);
                let highlight: BoardBlockSnapshot['highlight'] = 'none';
                if (selectable && !concealed) {
                    const single = block.definition.kind === 'single';
                    const tenpaiMatch = position.phase === 'Tenpai' && single && bufferSingles.some(bufferBlock =>
                        bufferBlock !== undefined && bufferBlock.definition.kind === 'single' &&
                        cardsEqual(bufferBlock.definition.cards[0], block.definition.cards[0]));
                    const winningPair = position.phase === 'Tenpai' && block.definition.kind === 'identicalPair';
                    highlight = winningPair ? 'winning-pair' : tenpaiMatch ? 'tenpai-match' : 'normal';
                }
                return {
                    definition: copyDefinition(block.definition),
                    concealed,
                    placement: copyPlacement(block.placement),
                    selectable,
                    disabledReason: eventDisabledReason(position, block.definition.id),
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

        const evaluation = evaluateTerminal(position);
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
            melds: position.melds.map(copyMeld),
            groups,
            terminal: evaluation.terminal === null ? null : copyTerminal(evaluation.terminal),
            stalled: evaluation.stalled,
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

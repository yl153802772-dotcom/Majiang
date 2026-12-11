// Generated pure rules bundle; no third-party bundler.
const path=require("path").posix;const modules={"Game/Application/GameCommand":function(module,exports,require){
"use strict";
/** 输入命令与拒绝原因。属于 Application，不依赖引擎。 */
Object.defineProperty(exports, "__esModule", { value: true });

},
"Game/Application/GameEvent":function(module,exports,require){
"use strict";
/**
 * 已提交事实事件。事件只描述规则事务结果，不含 Node、Vec3 或回调。
 * 与 MVP_V2_CONTRACTS.md §4.1 对齐。
 */
Object.defineProperty(exports, "__esModule", { value: true });

},
"Game/Application/GameReplay":function(module,exports,require){
"use strict";
/**
 * 内存回放：固定局号分配器、逐命令结果与规范化摘要。
 * 不写磁盘、不依赖引擎；任何物理/动画轨迹都不会进入摘要。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.replay = replay;
const GameSession_1 = require("./GameSession");
function cardText(card) {
    return card.suit + ':' + card.rank;
}
function summarize(snapshot) {
    return {
        arenaScore: snapshot.arenaScore, arenaOutcome: snapshot.arenaOutcome,
        elapsedSeconds: snapshot.elapsedSeconds,
        mode: snapshot.mode, roundId: snapshot.roundId,
        levelId: snapshot.levelId, contentVersion: snapshot.contentVersion, levelNumber: snapshot.levelNumber,
        sessionId: snapshot.sessionId,
        revision: snapshot.revision,
        phase: snapshot.phase,
        remainingSeconds: snapshot.remainingSeconds,
        boardBlockIds: snapshot.board.map(block => block.definition.id).sort(),
        boardCards: snapshot.board.map(b => ({ blockId: b.definition.id, cards: b.definition.cards.map(cardText) })),
        layout: snapshot.board.filter(b => b.placement.pile).map(b => ({ id: b.definition.id, pose: b.placement.pile })),
        selectableBlockIds: snapshot.board.filter(block => block.selectable).map(block => block.definition.id).sort(),
        buffer: snapshot.buffer.map(block => ({
            blockId: block.blockId,
            startSlot: block.startSlot,
            slotCount: block.slotCount,
            cards: block.cards.map(cardText),
        })),
        occupiedSlots: snapshot.occupiedSlots,
        bufferCapacity: snapshot.bufferCapacity,
        melds: snapshot.melds.map(meld => ({
            meldId: meld.meldId,
            kind: meld.kind,
            blockIds: [meld.blockIds[0], meld.blockIds[1]],
            cards: meld.cards.map(cardText),
        })),
        groups: snapshot.groups.map(group => ({
            groupId: group.groupId,
            integrity: group.integrity,
            everBroken: group.everBroken,
            remainingBoardBlockIds: Array.from(group.remainingBoardBlockIds),
        })),
        terminal: snapshot.terminal?.outcome ?? null,
        stalled: snapshot.stalled,
        totalTileCount: snapshot.audit.totalTileCount,
    };
}
function ultimateSummary(events) {
    for (const event of events) {
        if (event.kind !== 'ultimate-resolved')
            continue;
        const pair = event.payload.hand.pair;
        const pairBlockIds = Array.from(pair.blockIds);
        const handBlockIds = event.payload.hand.melds
            .flatMap(meld => Array.from(meld.blockIds))
            .concat(pairBlockIds);
        const pairCleanupBlockIds = event.payload.pairCleanup.map(entry => entry.blockId);
        const pairCleanupTileCount = event.payload.pairCleanup
            .reduce((total, entry) => total + entry.cards.length, 0);
        return {
            fan: event.payload.fan,
            power: event.payload.power,
            targetGroupIds: event.payload.targets.map(target => target.groupId),
            pairKind: pair.pairKind,
            pairBlockIds,
            handBlockIds,
            pairCleanupBlockIds,
            pairCleanupTileCount,
        };
    }
    return null;
}
/** 使用固定 `replay-1`、`replay-2`… 局号执行命令并返回可序列化摘要。 */
function replay(level, input) {
    if (level.id !== input.levelId) {
        throw new Error('Replay levelId does not match level: ' + input.levelId + '/' + level.id);
    }
    if (level.contentVersion !== input.contentVersion) {
        throw new Error('Replay contentVersion does not match level: ' + input.contentVersion + '/' + level.contentVersion);
    }
    let sequence = 0;
    const session = new GameSession_1.GameSession({
        level,
        nextSessionId: () => 'replay-' + (++sequence),
        nextLevel: current => { const id = 'level-' + ((current.generation?.levelNumber ?? 0) + 1); const registered = input.levels?.filter(l => l.id === id) ?? []; if (registered.length !== 1)
            throw Error('Replay next-level requires one explicit configuration: ' + id); return registered[0]; },
    });
    try {
        const steps = [];
        for (let index = 0; index < input.commands.length; index++) {
            const command = input.commands[index];
            const result = session.dispatch(command);
            const snapshot = result.accepted ? result.snapshot : session.getSnapshot();
            steps.push({
                index,
                command,
                accepted: result.accepted,
                reason: result.accepted ? null : result.reason,
                snapshot: summarize(snapshot),
                ultimate: result.accepted ? ultimateSummary(result.events) : null,
                eventKinds: result.accepted ? result.events.map(event => event.kind) : [],
            });
        }
        return {
            levelId: level.id,
            contentVersion: level.contentVersion,
            steps,
            final: summarize(session.getSnapshot()),
        };
    }
    finally {
        session.dispose();
    }
}

},
"Game/Application/GameSession":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GameSession = void 0;
const MahjongContacts_1 = require("../Domain/MahjongContacts");
/**
 * 唯一局状态写入者。一次命令一次同步事务；提交前失败不改变状态和 revision。
 * 仅依赖 Domain，不依赖 cc、Framework、Presentation、随机、网络或存储。
 */
const BoardTools_1 = require("../Domain/BoardTools");
const CardTypes_1 = require("../Domain/CardTypes");
const GameState_1 = require("../Domain/GameState");
const CombinationResolver_1 = require("../Domain/CombinationResolver");
const HandResolver_1 = require("../Domain/HandResolver");
const BoardRules_1 = require("../Domain/BoardRules");
const TerminalRules_1 = require("../Domain/TerminalRules");
const UltimateResolver_1 = require("../Domain/UltimateResolver");
const EndgamePlanner_1 = require("../Domain/EndgamePlanner");
const ArenaScoring_1 = require("../Domain/ArenaScoring");
const TailRepartition_1 = require("../Domain/TailRepartition");
const LevelValidator_1 = require("../Domain/LevelValidator");
function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value))
            deepFreeze(child);
    }
    return value;
}
function copyCard(card) {
    return { suit: card.suit, rank: card.rank };
}
function copyDefinition(definition) {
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
function copyPlacement(placement) {
    return {
        blockId: placement.blockId,
        x: placement.x,
        y: placement.y,
        layer: placement.layer,
        blockedBy: Array.from(placement.blockedBy),
        ...(placement.pile ? { pile: { ...placement.pile, ...(placement.pile.rotation ? { rotation: [placement.pile.rotation[0], placement.pile.rotation[1], placement.pile.rotation[2], placement.pile.rotation[3]] } : {}) } } : {}),
        ...(placement.coveredBy !== undefined ? { coveredBy: Array.from(placement.coveredBy) } : {}),
    };
}
function copyMeld(meld) {
    return {
        meldId: meld.meldId,
        kind: meld.kind,
        blockIds: [meld.blockIds[0], meld.blockIds[1]],
        cards: Array.from(meld.cards, copyCard),
    };
}
function copyHand(hand) {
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
function copyTarget(target) {
    return {
        groupId: target.groupId,
        layer: target.layer,
        blocks: [
            { definition: copyDefinition(target.blocks[0].definition), placement: copyPlacement(target.blocks[0].placement) },
            { definition: copyDefinition(target.blocks[1].definition), placement: copyPlacement(target.blocks[1].placement) },
        ],
    };
}
function copyPairCleanup(entry) {
    return {
        sourceGroupId: entry.sourceGroupId,
        blockId: entry.blockId,
        previousLocation: entry.previousLocation,
        cards: Array.from(entry.cards, copyCard),
    };
}
function copyTerminal(terminal) {
    return { ...terminal };
}
function cloneLevel(level) {
    return {
        id: level.id,
        contentVersion: level.contentVersion,
        generation: level.generation ? { ...level.generation, profile: level.generation.profile ? { ...level.generation.profile } : undefined } : undefined,
        ensureSolvableAfterWin: level.ensureSolvableAfterWin,
        concealedBlocks: level.concealedBlocks ? { ...level.concealedBlocks } : undefined,
        blocks: level.blocks.map(copyDefinition),
        groups: level.groups.map(group => ({
            id: group.id,
            blockIds: [group.blockIds[0], group.blockIds[1]],
        })),
        placements: level.placements.map(copyPlacement),
    };
}
function createInitialPosition(level) {
    const placementByBlock = new Map();
    for (const placement of level.placements)
        placementByBlock.set(placement.blockId, placement);
    return {
        phase: 'Collecting',
        bufferCapacity: 6,
        ...(level.generation ? { inventory: { blockIds: level.blocks.map(b => b.id), groupIds: level.groups.map(g => g.id), totalTiles: level.generation.tileCount, maxCopies: level.generation.deckCount * 4 } } : {}),
        blocks: level.blocks.map(definition => {
            const placement = placementByBlock.get(definition.id);
            if (!placement)
                throw new Error(`Level is missing placement for ${definition.id}`);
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
function occupiedSlots(position) {
    const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
    let total = 0;
    for (const blockId of position.bufferIds)
        total += blockById.get(blockId)?.definition.cards.length ?? 0;
    return total;
}
function maxEnterOrder(position) {
    let maximum = 0;
    for (const block of position.blocks) {
        if (block.enterOrder !== null && block.enterOrder > maximum)
            maximum = block.enterOrder;
    }
    return maximum;
}
function recomputeGroups(position) {
    const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
    return {
        ...position,
        groups: position.groups.map(group => (0, GameState_1.deriveGroupState)(group, blockById)),
    };
}
function beginSelect(position, blockId, bufferIndex = position.bufferIds.length) {
    const enterOrder = maxEnterOrder(position) + 1;
    const blocks = position.blocks.map(block => block.definition.id === blockId
        ? { ...block, location: 'buffer', enterOrder }
        : block);
    return recomputeGroups({
        ...position,
        blocks,
        bufferIds: position.bufferIds.slice(0, bufferIndex).concat(blockId, position.bufferIds.slice(bufferIndex)),
    });
}
/** 磁铁可抽取被压住／倒扣的整块，仍须遵守终局、逻辑锁与完整占格。手动点击不走此探针。 */
function canMagnetInsert(position, blockId) {
    if (position.phase === 'Won' || position.phase === 'Lost')
        return { legal: false, reason: 'terminal' };
    const block = position.blocks.find(b => b.definition.id === blockId);
    if (!block)
        return { legal: false, reason: 'unknown-block' };
    if (block.location !== 'board')
        return { legal: false, reason: 'not-on-board' };
    if (position.logicalLocks.includes(blockId))
        return { legal: false, reason: 'locked' };
    return occupiedSlots(position) + block.definition.cards.length <= (0, GameState_1.bufferCapacityOf)(position)
        ? { legal: true } : { legal: false, reason: 'insufficient-space' };
}
function removeMeldAndPairBlocks(position) {
    const blocks = position.blocks.map(block => (block.location === 'meld' || block.location === 'pair'
        ? { ...block, location: 'removed' }
        : block));
    return recomputeGroups({ ...position, blocks, melds: [] });
}
function transientMeld(candidate, tag) {
    if (candidate.kind === 'pair')
        throw new Error('Pair is not a meld');
    return {
        meldId: tag,
        kind: candidate.kind,
        blockIds: [candidate.blockIds[0], candidate.blockIds[1]],
        cards: Array.from(candidate.cards, copyCard),
    };
}
function eventDisabledReason(position, blockId) {
    const probe = (0, BoardRules_1.canSelect)(position, blockId);
    if (probe.legal)
        return null;
    if (probe.reason === 'blocked' || probe.reason === 'locked' || probe.reason === 'terminal')
        return probe.reason;
    return 'blocked';
}
/** 游戏会话；构造参数见 SessionOptions。 */
class GameSession {
    constructor(options) {
        this.remainingMs = 360000;
        this.context = { mode: 'normal', roundId: '', roundSeconds: 360 };
        this.arenaScore = null;
        this.arenaOutcome = null;
        this.elapsedMs = 0;
        this.listeners = new Set();
        this.revision = 0;
        this.moveCount = 0;
        this.busy = false;
        this.disposed = false;
        this.effectSequence = 0;
        this.cloudTrace = [];
        if (!options || typeof options !== 'object')
            throw new Error('GameSession requires options');
        if (typeof options.nextSessionId !== 'function')
            throw new Error('GameSession requires nextSessionId');
        const issues = (0, LevelValidator_1.validateLevel)(options.level);
        if (options.mode === 'arena' && options.level.generation?.tileCount !== 180)
            throw new Error('Arena requires 180 tiles');
        if (issues.length > 0) {
            throw new Error('Invalid level: ' + issues.map(issue => issue.code + '@' + issue.path).join(', '));
        }
        this.level = deepFreeze(cloneLevel(options.level));
        this.nextSessionId = options.nextSessionId;
        this.recordArenaTrace = options.recordArenaTrace === true;
        this.nextLevelFactory = options.nextLevel;
        this.onSubscriberError = options.onSubscriberError;
        this.sessionId = this.allocateSessionId('');
        this.context = { mode: options.mode ?? 'normal', roundId: options.roundId ?? this.sessionId, roundSeconds: options.mode === 'arena' ? 600 : 360 };
        this.remainingMs = this.context.roundSeconds * 1000;
        this.arenaScore = this.context.mode === 'arena' ? (0, ArenaScoring_1.initialArenaScore)() : null;
        this.position = createInitialPosition(this.level);
        this.awaitingDealPose = !!this.level.generation;
        (0, GameState_1.assertPositionInvariants)(this.position);
        this.snapshot = this.buildSnapshot(this.position, this.sessionId, 0);
    }
    getSnapshot() {
        return this.snapshot;
    }
    subscribe(listener) {
        if (this.disposed)
            throw new Error('GameSession is disposed');
        if (typeof listener !== 'function')
            throw new Error('Subscriber must be a function');
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }
    /** 仅旧版兼容夹具使用；正式对局不逐帧复制命令。 */
    getArenaTrace() { return this.cloudTrace.map(c => JSON.parse(JSON.stringify(c))); }
    dispatch(command) {
        const result = this.applyCommand(command);
        if (this.recordArenaTrace && result.accepted) {
            if (command.kind === 'start-round' || command.kind === 'restart' || command.kind === 'next-level')
                this.cloudTrace = [];
            else if (this.context.mode === 'arena')
                this.cloudTrace.push(JSON.parse(JSON.stringify(command)));
        }
        return result;
    }
    applyCommand(command) {
        if (this.disposed)
            throw new Error('GameSession is disposed');
        if (this.busy)
            return this.reject('busy');
        if (!command || typeof command !== 'object' || command.sessionId !== this.sessionId) {
            return this.reject('stale-session');
        }
        this.busy = true;
        try {
            if (command.kind === 'restart')
                return this.restart(command.sessionId);
            if (command.kind === 'start-round') {
                if (!['normal', 'arena'].includes(command.mode) || !command.roundId)
                    return this.reject('busy');
                if (command.mode === 'arena' && command.level.generation?.tileCount !== 180)
                    return this.reject('busy');
                return this.restart(command.sessionId, command.level, { mode: command.mode, roundId: command.roundId, roundSeconds: command.mode === 'arena' ? 600 : 360 });
            }
            if (command.kind === 'revive')
                return this.revive(command.failureRevision);
            if (command.kind === 'expand-buffer')
                return this.expandBuffer(command.expectedCapacity);
            if (command.kind === 'advance-time')
                return this.advanceTime(command.elapsedMs, command.comboElapsedMs);
            if (command.kind === 'finish-arena')
                return this.finishArena(command.reason);
            if (command.kind === 'next-level') {
                if (this.context.mode === 'arena' || this.position.phase !== 'Won' || !this.nextLevelFactory)
                    return this.reject('busy');
                const level = this.nextLevelFactory(this.level, { seconds: (this.context.roundSeconds * 1000 - this.remainingMs) / 1000, moves: this.moveCount });
                return this.restart(command.sessionId, level);
            }
            if (command.kind === 'settle-layout')
                return this.settleLayout(command);
            if (command.kind === 'select') {
                if (this.position.phase === 'Lost' || this.position.phase === 'Won')
                    return this.reject('terminal');
                const position = command.movingFrame ? this.positionWithFrame(command.movingFrame) : this.position;
                return position ? this.select(command.blockId, position) : this.reject('busy');
            }
            if (command.kind === 'use-tool') {
                if (this.position.phase === 'Lost' || this.position.phase === 'Won')
                    return this.reject('terminal');
                const position = command.movingFrame ? this.positionWithFrame(command.movingFrame) : this.position;
                return position ? this.useTool(command.tool, position) : this.reject('busy');
            }
            throw new Error('Unknown GameCommand kind');
        }
        finally {
            this.busy = false;
        }
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.listeners.clear();
    }
    reject(reason) {
        return {
            accepted: false,
            reason,
            sessionId: this.sessionId,
            revision: this.revision,
        };
    }
    allocateSessionId(previous) {
        const next = this.nextSessionId();
        if (typeof next !== 'string' || next.length === 0) {
            throw new Error('nextSessionId must return a non-empty string');
        }
        if (next === previous)
            throw new Error('nextSessionId must not reuse a session id');
        return next;
    }
    advanceTime(elapsedMs, comboElapsedMs = elapsedMs) {
        if (this.position.phase === 'Won' || this.position.phase === 'Lost')
            return this.reject('terminal');
        if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || elapsedMs > this.context.roundSeconds * 1000
            || !Number.isFinite(comboElapsedMs) || comboElapsedMs < 0 || comboElapsedMs > elapsedMs)
            return this.reject('busy');
        const remaining = Math.max(0, this.remainingMs - elapsedMs), seconds = Math.ceil(remaining / 1000);
        const spent = this.elapsedMs + Math.min(elapsedMs, this.remainingMs);
        const score = this.arenaScore ? (0, ArenaScoring_1.advanceArenaCombo)(this.arenaScore, comboElapsedMs) : null;
        const comboChanged = Math.ceil((score?.comboRemainingMs ?? 0) / 100) !== Math.ceil((this.snapshot.arenaScore?.comboRemainingMs ?? 0) / 100);
        if (remaining > 0 && seconds === Math.ceil(this.remainingMs / 1000) && !comboChanged) {
            this.remainingMs = remaining;
            this.elapsedMs = spent;
            this.arenaScore = score;
            return { accepted: true, snapshot: this.snapshot, events: [] };
        }
        const position = remaining === 0 ? { ...this.position, timedOut: true, phase: 'Lost', logicalLocks: [] } : this.position;
        if (remaining === 0)
            (0, GameState_1.assertPositionInvariants)(position);
        const finalScore = score && remaining === 0 ? (0, ArenaScoring_1.resetArenaCombo)(score) : score;
        const revision = this.revision + 1, snapshot = remaining === 0 ? this.buildSnapshot(position, this.sessionId, revision, this.moveCount, this.level, remaining, this.context, finalScore, this.arenaOutcome, spent) : deepFreeze({ ...this.snapshot, revision, remainingSeconds: seconds, elapsedSeconds: Math.floor(spent / 1000), arenaScore: finalScore });
        const events = remaining === 0 ? [{ kind: 'session-ended', sessionId: this.sessionId, revision, eventId: this.sessionId + ':' + revision + ':timeout', payload: { outcome: 'Lost', reason: 'time-expired' } }] : [];
        this.remainingMs = remaining;
        this.elapsedMs = spent;
        this.arenaScore = finalScore;
        this.position = position;
        this.revision = revision;
        this.snapshot = snapshot;
        const result = deepFreeze({ accepted: true, snapshot, events });
        this.notify(result);
        return result;
    }
    finishArena(reason) {
        if (this.context.mode !== 'arena' || !this.arenaScore || this.arenaOutcome)
            return this.reject('busy');
        const terminal = this.snapshot.terminal;
        if (!(reason === 'cleared' && terminal?.outcome === 'Won'
            || reason === 'declined-revive' && terminal?.reason === 'full-buffer-stable'
            || reason === 'time-expired' && terminal?.reason === 'time-expired'))
            return this.reject('busy');
        const outcome = { outcome: 'won', reason }, revision = this.revision + 1;
        const snapshot = deepFreeze({ ...this.snapshot, revision, arenaOutcome: outcome });
        const event = { kind: 'arena-finished', sessionId: this.sessionId, revision, eventId: this.sessionId + ':' + revision + ':arena-finish', payload: { ...outcome, score: this.arenaScore } };
        const result = deepFreeze({ accepted: true, snapshot, events: [event] });
        this.arenaOutcome = outcome;
        this.revision = revision;
        this.snapshot = snapshot;
        this.notify(result);
        return result;
    }
    restart(oldSessionId, level = this.level, context = this.context) {
        const issues = (0, LevelValidator_1.validateLevel)(level);
        if (issues.length)
            throw Error('Invalid next level: ' + issues.map(i => i.code).join(','));
        level = deepFreeze(cloneLevel(level));
        const nextSessionId = this.allocateSessionId(oldSessionId);
        const position = createInitialPosition(level);
        (0, GameState_1.assertPositionInvariants)(position);
        const arenaScore = context.mode === 'arena' ? (0, ArenaScoring_1.initialArenaScore)() : null;
        const snapshot = this.buildSnapshot(position, nextSessionId, 0, 0, level, context.roundSeconds * 1000, context, arenaScore, null, 0);
        const event = {
            sessionId: nextSessionId,
            revision: 0,
            eventId: nextSessionId + ':0:1',
            kind: 'session-restarted',
            payload: { oldSessionId, newSessionId: nextSessionId },
        };
        const result = deepFreeze({
            accepted: true,
            snapshot,
            events: [event],
        });
        this.level = level;
        this.context = context;
        this.remainingMs = context.roundSeconds * 1000;
        this.arenaScore = arenaScore;
        this.arenaOutcome = null;
        this.elapsedMs = 0;
        this.sessionId = nextSessionId;
        this.revision = 0;
        this.moveCount = 0;
        this.position = position;
        this.snapshot = snapshot;
        this.effectSequence = 0;
        this.awaitingDealPose = !!level.generation;
        this.notify(result);
        return result;
    }
    positionWithFrame(frame) {
        if (frame.baseRevision !== this.revision)
            return null;
        const board = this.position.blocks.filter(b => b.location === 'board');
        if (frame.tiles.length !== board.length || new Set(frame.tiles.map(t => t.id)).size !== board.length)
            return null;
        const poses = new Map(frame.tiles.map(t => [t.id, t.pose]));
        for (const b of board) {
            const p = poses.get(b.definition.id);
            if (!p || ![p.x, p.y, p.depth, p.angle, p.tilt, p.width].every(Number.isFinite) || p.x < -100 || p.x > 820 || p.y < 0 || p.y > 1280 || p.depth < -100 || p.depth > 4096 || p.width !== 86)
                return null;
            if (p.rotation && (!Array.isArray(p.rotation) || p.rotation.length !== 4 || !p.rotation.every(Number.isFinite) || Math.abs(p.rotation.reduce((n, v) => n + v * v, 0) - 1) > .001))
                return null;
        }
        return { ...this.position, blocks: this.position.blocks.map(b => b.location === 'board' ? { ...b, placement: copyPlacement({ ...b.placement, pile: poses.get(b.definition.id) }) } : b) };
    }
    settleLayout(command) {
        if (this.position.phase === 'Lost' || this.position.phase === 'Won')
            return this.reject('terminal');
        const sampled = this.positionWithFrame(command);
        if (!sampled)
            return this.reject('busy');
        if (this.level.generation) {
            if ((0, MahjongContacts_1.hasTileIntersections)(sampled.blocks.filter(b => b.location === 'board').map(b => ({ id: b.definition.id, count: b.definition.cards.length, pose: b.placement.pile }))))
                return this.reject('busy');
        }
        const prepared = this.awaitingDealPose && !this.level.generation?.tutorial ? (0, BoardTools_1.ensureDealBackTile)(sampled, this.level.concealedBlocks) : null;
        const next = prepared?.next ?? sampled;
        (0, GameState_1.assertPositionInvariants)(next);
        const revision = this.revision + 1, snapshot = this.buildSnapshot(next, this.sessionId, revision);
        const events = prepared ? [{ kind: 'deal-back-placed', sessionId: this.sessionId, revision,
                eventId: this.sessionId + ':' + revision + ':deal-back', payload: { blockIds: prepared.blockIds } }] : [];
        this.awaitingDealPose = false;
        this.position = next;
        this.revision = revision;
        this.snapshot = snapshot;
        const result = deepFreeze({ accepted: true, snapshot, events });
        this.notify(result);
        return result;
    }
    useTool(tool, position) {
        if (tool === 'magnet') {
            if (!position.bufferIds.length)
                return this.reject('empty-magnet-buffer');
            const byId = new Map(position.blocks.map(block => [block.definition.id, block]));
            const faces = position.bufferIds.flatMap(id => byId.get(id).definition.cards);
            const sameBase = new Set(faces.slice(1).filter((card, index) => (0, CardTypes_1.cardsEqual)(card, faces[index])).map(CardTypes_1.cardKey));
            let first;
            let needsSpace = false;
            for (const block of position.blocks) {
                const id = block.definition.id;
                if (block.location !== 'board' || position.logicalLocks.includes(id))
                    continue;
                // 默认先试末尾；再试与已有块相邻的插入位，避免前面的吃牌被尾部无关牌隔断。
                const indices = [position.bufferIds.length, ...position.bufferIds.map((_, index) => index)];
                for (const index of indices) {
                    const candidate = (0, CombinationResolver_1.chooseCandidate)(beginSelect(position, id, index), id, sameBase);
                    if (!candidate?.blockIds.includes(id))
                        continue;
                    if (!canMagnetInsert(position, id).legal) {
                        needsSpace = true;
                        break;
                    }
                    const heldPair = candidate.kind === 'pair' && candidate.blockIds.some(b => position.bufferIds.includes(b));
                    const priority = heldPair ? 2 : Number(candidate.kind !== 'chi' && sameBase.has((0, CardTypes_1.cardKey)(candidate.cards[0])));
                    if (!first || priority > first.priority)
                        first = { id, index, priority };
                    break;
                }
            }
            return first ? this.select(first.id, position, sameBase, first.index)
                : this.reject(needsSpace ? 'insufficient-space' : 'no-magnet-match');
        }
        if (tool !== 'remove' && tool !== 'flip' && tool !== 'shuffle')
            throw new Error('Unknown board tool');
        const change = tool === 'remove' ? (0, BoardTools_1.returnBufferToTop)(position, this.returnSeed())
            : tool === 'flip' ? (0, BoardTools_1.flipExposed)(position, this.level.concealedBlocks)
                : (0, BoardTools_1.redealBoard)(position, (this.level.generation?.seed ?? 888) ^ Math.imul(this.revision + 1, 2654435761), this.level.concealedBlocks);
        if (!change)
            return this.reject(tool === 'remove' ? (position.bufferIds.length ? 'no-table-space' : 'empty-buffer')
                : tool === 'flip' ? 'no-back-tile' : 'shuffle-unavailable');
        (0, GameState_1.assertPositionInvariants)(change.next);
        const revision = this.revision + 1;
        const snapshot = this.buildSnapshot(change.next, this.sessionId, revision);
        const event = { kind: 'tool-used', eventId: this.sessionId + ':' + revision + ':1',
            sessionId: this.sessionId, revision, payload: { tool, blockIds: change.blockIds,
                ...(tool === 'shuffle' ? { clearingRoute: change.clearingRoute } : {}) } };
        const result = deepFreeze({ accepted: true, snapshot, events: [event] });
        this.position = change.next;
        this.revision = revision;
        this.snapshot = snapshot;
        // 洗牌已连同暗牌姿态完成证明，落稳后不能再补翻另一张牌破坏层序。
        if (tool === 'shuffle')
            this.awaitingDealPose = false;
        this.notify(result);
        return result;
    }
    returnSeed() {
        return (this.level.generation?.seed ?? 888) ^ Math.imul(this.revision + 1, 2654435761);
    }
    expandBuffer(expectedCapacity) {
        const from = (0, GameState_1.bufferCapacityOf)(this.position);
        if (this.position.phase === 'Lost' || this.position.phase === 'Won')
            return this.reject('terminal');
        if (expectedCapacity !== from || from >= 8)
            return this.reject('busy');
        const next = { ...this.position, bufferCapacity: (from + 1) };
        (0, GameState_1.assertPositionInvariants)(next);
        const revision = this.revision + 1, snapshot = this.buildSnapshot(next, this.sessionId, revision);
        const event = { kind: 'buffer-expanded', sessionId: this.sessionId, revision,
            eventId: this.sessionId + ':' + revision + ':expand', payload: { from, to: from + 1 } };
        const result = deepFreeze({ accepted: true, snapshot, events: [event] });
        this.position = next;
        this.revision = revision;
        this.snapshot = snapshot;
        this.notify(result);
        return result;
    }
    revive(failureRevision) {
        const timeout = this.context.mode === 'arena' && this.snapshot.terminal?.reason === 'time-expired';
        if (this.arenaOutcome || failureRevision !== this.revision || !timeout && this.snapshot.terminal?.reason !== 'full-buffer-stable')
            return this.reject('busy');
        const phase = this.position.melds.length === 4 ? 'Tenpai' : 'Collecting';
        const revived = { ...this.position, phase, timedOut: false };
        const change = this.position.bufferIds.length ? (0, BoardTools_1.returnBufferToTop)(revived, this.returnSeed())
            : timeout ? { next: revived, blockIds: [] } : null;
        if (!change)
            return this.reject('no-table-space');
        (0, GameState_1.assertPositionInvariants)(change.next);
        const remaining = timeout ? ArenaScoring_1.ARENA_TIMEOUT_REVIVE_SECONDS * 1000 : this.remainingMs;
        const revision = this.revision + 1, snapshot = this.buildSnapshot(change.next, this.sessionId, revision, this.moveCount, this.level, remaining);
        const events = [
            { kind: 'tool-used', sessionId: this.sessionId, revision, eventId: this.sessionId + ':' + revision + ':return',
                payload: { tool: 'remove', blockIds: change.blockIds } },
            { kind: 'session-revived', sessionId: this.sessionId, revision, eventId: this.sessionId + ':' + revision + ':revive',
                payload: { reason: timeout ? 'time-expired' : 'full-buffer-stable', returnedBlockIds: change.blockIds } },
        ];
        const result = deepFreeze({ accepted: true, snapshot, events });
        this.position = change.next;
        this.remainingMs = remaining;
        this.revision = revision;
        this.snapshot = snapshot;
        this.notify(result);
        return result;
    }
    select(blockId, position, magnetBase, bufferIndex = position.bufferIds.length) {
        // 中文注释：运动采样与选牌同一事务；瞬间接触不挡别处选牌，正式落稳仍严格验交。
        const probe = magnetBase ? canMagnetInsert(position, blockId) : (0, TerminalRules_1.canVirtualInsert)(position, blockId);
        if (!probe.legal)
            return this.reject(probe.reason);
        const selected = position.blocks.find(block => block.definition.id === blockId);
        if (!selected)
            throw new Error('Selected block is missing from position');
        const nextRevision = this.revision + 1;
        const virtualInsert = false; // 中文注释：严格已解锁容量；保留旧事件字段，永不虚拟超额入槽。
        const from = copyPlacement(selected.placement);
        const beforeSelectable = this.selectableBoardIds(position);
        const events = [];
        let eventSequence = 1;
        const pushEvent = (kind, payload) => {
            eventSequence++;
            events.push({
                sessionId: this.sessionId,
                revision: nextRevision,
                eventId: this.sessionId + ':' + nextRevision + ':' + eventSequence,
                kind,
                payload,
            });
        };
        if (magnetBase)
            pushEvent('tool-used', { tool: 'magnet', blockIds: [blockId] });
        let currentPhase = position.phase;
        const notePhase = (next) => {
            if (next === currentPhase)
                return;
            const previous = currentPhase;
            currentPhase = next;
            pushEvent('phase-changed', { from: previous, to: next });
        };
        let working = beginSelect(position, blockId, bufferIndex);
        let pendingNewBlock = blockId;
        let effectSequence = this.effectSequence;
        let repairChecked = false;
        let faceRepaired = false;
        while (working.phase !== 'Won' && working.phase !== 'Lost') {
            const candidate = (0, CombinationResolver_1.chooseCandidate)(working, pendingNewBlock, pendingNewBlock ? magnetBase : undefined);
            pendingNewBlock = null;
            if (!candidate) {
                if (this.level.generation && !repairChecked) {
                    repairChecked = true;
                    const pending = (0, TerminalRules_1.evaluateTerminal)(working);
                    const remaining = working.blocks.reduce((total, block) => block.location === 'board' || block.location === 'buffer' ? total + block.definition.cards.length : total, 0);
                    const repair = !pending.terminal && (pending.stalled || remaining <= 12) ? (0, EndgamePlanner_1.planResidualRepair)(working) : null;
                    if (repair) {
                        working = (0, TailRepartition_1.applySingleFaceRepair)(working, repair.changes[0]);
                        faceRepaired = true;
                        pushEvent('endgame-planned', { changes: repair.changes, route: repair.route, visited: repair.visited, retained: [] });
                        // 修的是底槽牌时，重新走同一条配方结算链。
                        continue;
                    }
                }
                break;
            }
            const step = (0, HandResolver_1.applyCombination)(working, candidate);
            if (candidate.kind !== 'pair') {
                const meld = step.counted
                    ? step.next.melds[step.next.melds.length - 1]
                    : transientMeld(candidate, 'TX-' + nextRevision + '-' + events.length);
                pushEvent('combination-resolved', { meld: copyMeld(meld), counted: step.counted });
            }
            working = step.next;
            notePhase(working.phase);
            if (step.winningHand) {
                const fan = (0, UltimateResolver_1.calculateFan)(step.winningHand);
                let targets = (0, UltimateResolver_1.selectUltimateTargets)(working, fan.power);
                let pairCleanup = (0, HandResolver_1.selectPairCleanupTargets)(working, step.winningHand.pair);
                // 先验证虚拟清除后的完整残局，再一次性提交；失败不污染旧快照。
                const plan = this.level.ensureSolvableAfterWin
                    ? (0, EndgamePlanner_1.planEndgame)(working, targets, pairCleanup, true) : null;
                repairChecked = true;
                faceRepaired = faceRepaired || !!plan?.changes.length;
                // 搜索预算耗尽不等于操作非法；玩家合法选牌与胡牌必须正常提交。
                if (plan) {
                    targets = plan.targets;
                    pairCleanup = plan.cleanup;
                }
                effectSequence++;
                const effectId = 'fx-' + this.sessionId + '-' + effectSequence;
                const ultimate = this.makeUltimateSnapshot(fan, effectId, step.winningHand, targets, pairCleanup, nextRevision);
                // 规划只给目标与一张修复的差异。按正式清除逻辑提交，保留幸存实体及其姿态。
                working = (0, TailRepartition_1.applySingleFaceRepair)((0, EndgamePlanner_1.settleUltimate)(working, targets, pairCleanup), plan?.changes[0]);
                notePhase(working.phase);
                pushEvent('ultimate-resolved', ultimate);
                if (plan)
                    pushEvent('endgame-planned', { changes: plan.changes, route: plan.route, visited: plan.visited, retained: plan.retained });
            }
        }
        const evaluation = (0, TerminalRules_1.evaluateTerminal)(working);
        if (evaluation.terminal?.outcome === 'Won') {
            working = removeMeldAndPairBlocks(working);
            working = { ...working, phase: 'Won', logicalLocks: [] };
            notePhase('Won');
        }
        else if (evaluation.terminal?.outcome === 'Lost') {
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
        const terminal = (0, TerminalRules_1.evaluateTerminal)(working).terminal;
        if (terminal)
            pushEvent('session-ended', copyTerminal(terminal));
        const finalLocation = working.blocks.find(block => block.definition.id === blockId)?.location;
        const finalRegion = finalLocation === 'buffer' ? 'buffer' : finalLocation === 'meld' ? 'meld' : 'removed';
        events.unshift({
            sessionId: this.sessionId,
            revision: nextRevision,
            eventId: this.sessionId + ':' + nextRevision + ':1',
            kind: 'block-selected',
            payload: { blockId, from, finalRegion, virtualInsert,
                ...(bufferIndex !== position.bufferIds.length ? { bufferIndex } : {}) },
        });
        (0, GameState_1.assertPositionInvariants)(working);
        let score = this.arenaScore;
        if (score) {
            for (const event of events) {
                if (event.kind === 'combination-resolved')
                    score = (0, ArenaScoring_1.awardArenaMeld)(score, event.payload.meld.kind);
                if (event.kind === 'ultimate-resolved')
                    score = (0, ArenaScoring_1.awardArenaHu)(score, event.payload.fan);
            }
            if (working.phase === 'Lost')
                score = (0, ArenaScoring_1.resetArenaCombo)(score);
        }
        const snapshot = this.buildSnapshot(working, this.sessionId, nextRevision, this.moveCount + 1, this.level, this.remainingMs, this.context, score);
        const result = deepFreeze({
            accepted: true,
            snapshot,
            events,
        });
        this.position = working;
        this.arenaScore = score;
        this.revision = nextRevision;
        this.moveCount++;
        this.snapshot = snapshot;
        this.effectSequence = effectSequence;
        this.notify(result);
        return result;
    }
    selectableBoardIds(position) {
        const ids = new Set();
        for (const block of position.blocks) {
            if (block.location === 'board' && (0, BoardRules_1.canSelect)(position, block.definition.id).legal) {
                ids.add(block.definition.id);
            }
        }
        return ids;
    }
    makeUltimateSnapshot(result, effectId, hand, targets, pairCleanup, revision) {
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
    buildSnapshot(position, sessionId, revision, moveCount = this.moveCount, level = this.level, remainingMs = this.remainingMs, context = this.context, arenaScore = this.arenaScore, arenaOutcome = this.arenaOutcome, elapsedMs = this.elapsedMs) {
        const blockById = new Map(position.blocks.map(block => [block.definition.id, block]));
        const boardBlockIds = new Set(position.blocks.filter(block => block.location === 'board').map(block => block.definition.id));
        const bufferSingles = position.bufferIds
            .map(id => blockById.get(id))
            .filter(block => block !== undefined && block.definition.kind === 'single');
        const board = position.blocks
            .filter(block => block.location === 'board')
            .sort((a, b) => a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0)
            .map(block => {
            const selectable = (0, BoardRules_1.canSelect)(position, block.definition.id).legal;
            const concealed = (0, BoardTools_1.concealedOnBoard)(position, block, level.concealedBlocks);
            let highlight = 'none';
            if (selectable && !concealed) {
                const single = block.definition.kind === 'single';
                const tenpaiMatch = position.phase === 'Tenpai' && single && bufferSingles.some(bufferBlock => bufferBlock !== undefined && bufferBlock.definition.kind === 'single' &&
                    (0, CardTypes_1.cardsEqual)(bufferBlock.definition.cards[0], block.definition.cards[0]));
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
        const buffer = [];
        let startSlot = 0;
        for (const blockId of position.bufferIds) {
            const block = blockById.get(blockId);
            if (!block)
                throw new Error('Snapshot buffer references missing block ' + blockId);
            const slotCount = block.definition.cards.length === 2 ? 2 : 1;
            buffer.push({
                blockId,
                cards: Array.from(block.definition.cards, copyCard),
                startSlot,
                slotCount,
            });
            startSlot += slotCount;
        }
        const groups = position.groups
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
        const evaluation = (0, TerminalRules_1.evaluateTerminal)(position);
        const auditBlocks = position.blocks
            .slice()
            .sort((a, b) => a.definition.id < b.definition.id ? -1 : a.definition.id > b.definition.id ? 1 : 0)
            .map(block => ({
            blockId: block.definition.id,
            ...(block.retired ? { retired: true, tileCount: 0 } : {}),
            location: block.location,
            enterOrder: block.enterOrder,
        }));
        return deepFreeze({
            arenaScore, arenaOutcome,
            elapsedSeconds: Math.floor(elapsedMs / 1000),
            mode: context.mode,
            roundId: context.roundId,
            roundSeconds: context.roundSeconds,
            sessionId,
            revision, moveCount,
            levelId: level.id,
            levelNumber: level.generation?.levelNumber,
            generation: level.generation ? { ...level.generation, profile: level.generation.profile ? { ...level.generation.profile } : undefined } : undefined,
            remainingSeconds: Math.ceil(remainingMs / 1000),
            contentVersion: level.contentVersion,
            phase: position.phase,
            board,
            buffer,
            occupiedSlots: startSlot,
            bufferCapacity: (0, GameState_1.bufferCapacityOf)(position),
            melds: position.melds.map(copyMeld),
            groups,
            terminal: evaluation.terminal === null ? null : copyTerminal(evaluation.terminal),
            stalled: evaluation.stalled,
            audit: {
                totalTileCount: position.blocks.reduce((total, block) => total + (block.retired ? 0 : block.definition.cards.length), 0),
                blocks: auditBlocks,
            },
        });
    }
    notify(result) {
        for (const listener of Array.from(this.listeners)) {
            try {
                listener(result);
            }
            catch (error) {
                try {
                    this.onSubscriberError?.(error);
                }
                catch {
                    // Diagnostics injection must not break an already committed transaction.
                }
            }
        }
    }
}
exports.GameSession = GameSession;

},
"Game/Application/GameSnapshot":function(module,exports,require){
"use strict";
/**
 * 对外只读快照 DTO 类型。属于 Application，不反向暴露 Domain 内部可变状态。
 * 与 MVP_V2_CONTRACTS.md §4.1 对齐。
 */
Object.defineProperty(exports, "__esModule", { value: true });

},
"Game/Application/PlayerAccount":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlayerAccount = exports.ARENA_RETRY_COST = exports.MAX_STARS = void 0;
const ArenaRewards_1 = require("../Domain/ArenaRewards");
const EnergyPolicy_1 = require("../Domain/EnergyPolicy");
const INTERVAL = EnergyPolicy_1.ENERGY_POLICY.recoveryMs;
const LEGACY_INTERVAL = 15 * 60 * 1000;
exports.MAX_STARS = 5;
function checkClock(now) { if (!Number.isFinite(now) || now < 0)
    throw new Error('Invalid account clock'); }
function rewardDay(now) {
    checkClock(now);
    const day = Math.floor((now + 8 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));
    if (!Number.isSafeInteger(day))
        throw Error('Invalid reward day');
    return day;
}
exports.ARENA_RETRY_COST = Object.freeze({ stars: 1, energy: 1 });
function entryCost(payment) {
    if (payment === 'retry-resources')
        return exports.ARENA_RETRY_COST;
    if (payment === 'retry-ad')
        return { stars: 0, energy: 0 };
    if (payment === 'entry')
        return { stars: 0, energy: 1 };
    throw Error('Invalid arena entry payment');
}
function refundEntry(state, ticket, now) {
    const cost = entryCost(ticket.payment ?? 'entry');
    const stars = Math.min(exports.MAX_STARS, state.balance.stars + cost.stars);
    if (!Number.isSafeInteger(stars))
        throw Error('Invalid refund balance');
    return changedBalance(state, { stars, energy: Math.min(EnergyPolicy_1.ENERGY_POLICY.max, state.balance.energy + cost.energy) }, now);
}
function validBalance(b) {
    return !!b && Number.isSafeInteger(b.stars) && b.stars >= 0 && Number.isSafeInteger(b.energy) && b.energy >= 0 && b.energy <= EnergyPolicy_1.ENERGY_POLICY.max;
}
function freeze(state) {
    return Object.freeze({ ...state, balance: Object.freeze({ ...state.balance }),
        toolInventory: Object.freeze({ ...state.toolInventory }), arenaDefenseRewards: Object.freeze(Object.fromEntries(Object.entries(state.arenaDefenseRewards).map(([id, reward]) => [id, Object.freeze({ ...reward })]))),
        arenaChallengeSettlements: Object.freeze(Object.fromEntries(Object.entries(state.arenaChallengeSettlements).map(([id, receipt]) => [id, Object.freeze({ ...receipt })]))),
        activeArena: state.activeArena ? Object.freeze({ ...state.activeArena }) : null });
}
function recovered(state, now) {
    if (state.balance.energy >= EnergyPolicy_1.ENERGY_POLICY.max || state.energyRecoveryAt === null || now < state.energyRecoveryAt)
        return state;
    const gain = Math.min(EnergyPolicy_1.ENERGY_POLICY.max - state.balance.energy, 1 + Math.floor((now - state.energyRecoveryAt) / INTERVAL));
    const energy = state.balance.energy + gain;
    return { ...state, balance: { ...state.balance, energy }, energyRecoveryAt: energy === EnergyPolicy_1.ENERGY_POLICY.max ? null : state.energyRecoveryAt + gain * INTERVAL };
}
function changedBalance(state, balance, now) {
    return { ...state, balance, energyRecoveryAt: balance.energy === EnergyPolicy_1.ENERGY_POLICY.max ? null
            : state.energyRecoveryAt ?? now + INTERVAL };
}
/** 本地钱包与擂台入场流水共用一次写入；墙钟只接受调用方显式传值。 */
class PlayerAccount {
    constructor(ports) {
        this.ports = ports;
        this.state = null;
        this.writing = false;
        this.tail = Promise.resolve();
        this.active = true;
    }
    get snapshot() { return this.state; }
    get balance() { return this.state?.balance ?? null; }
    get busy() { return this.writing; }
    secondsToEnergy(now) {
        return this.state?.energyRecoveryAt == null ? null : Math.max(0, Math.ceil((this.state.energyRecoveryAt - now) / 1000));
    }
    async init(now, completedNormalLevel = 0) {
        checkClock(now);
        if (!Number.isSafeInteger(completedNormalLevel) || completedNormalLevel < 0)
            throw Error('Invalid normal progress');
        const raw = await this.ports.load();
        const balance = raw?.balance ?? { stars: 0, energy: EnergyPolicy_1.ENERGY_POLICY.max };
        if (!validBalance(balance) || raw && raw.version !== 2 && raw.version !== 1)
            throw new Error('Invalid player account');
        if (raw?.energyRecoveryIntervalMs !== undefined && raw.energyRecoveryIntervalMs !== INTERVAL)
            throw Error('Invalid energy policy');
        let next = raw?.version === 2 ? { ...raw, energyRecoveryIntervalMs: INTERVAL, arenaIntroPlayed: raw.arenaIntroPlayed ?? ((raw.arenaStarts ?? 0) > (raw.activeArena?.status === 'loading' ? 1 : 0)), dailyNormalMeldDay: raw.dailyNormalMeldDay ?? null, rewardedNormalLevel: raw.rewardedNormalLevel ?? completedNormalLevel, arenaPoints: raw.arenaPoints ?? 0, arenaChallengeSettlements: raw.arenaChallengeSettlements ?? {}, toolInventory: raw.toolInventory ?? (0, ArenaRewards_1.emptyArenaToolInventory)(), arenaDefenseRewards: raw.arenaDefenseRewards ?? {} } : {
            version: 2, balance, energyRecoveryAt: balance.energy < EnergyPolicy_1.ENERGY_POLICY.max ? now + INTERVAL : null, energyRecoveryIntervalMs: INTERVAL,
            arenaIntroPlayed: false, dailyNormalMeldDay: null, rewardedNormalLevel: completedNormalLevel, arenaStarts: 0, arenaWins: 0, arenaPoints: 0, arenaChallengeSettlements: {}, toolInventory: (0, ArenaRewards_1.emptyArenaToolInventory)(), arenaDefenseRewards: {}, activeArena: null,
        };
        if (next.balance.stars > exports.MAX_STARS)
            next = { ...next, balance: { ...next.balance, stars: exports.MAX_STARS } };
        if (raw?.version === 2 && raw.energyRecoveryIntervalMs === undefined) {
            // 旧5点钱包每15分钟恢复：保留已等待时间，并让原满5点开始补第6点。
            const oldAt = next.energyRecoveryAt;
            next = { ...next, energyRecoveryAt: balance.energy >= EnergyPolicy_1.ENERGY_POLICY.max ? null
                    : oldAt === null ? now + INTERVAL : Math.max(0, oldAt - (LEGACY_INTERVAL - INTERVAL)) };
        }
        if (next.balance.energy < EnergyPolicy_1.ENERGY_POLICY.max && next.energyRecoveryAt === null)
            next = { ...next, energyRecoveryAt: now + INTERVAL };
        if (next.balance.energy === EnergyPolicy_1.ENERGY_POLICY.max && next.energyRecoveryAt !== null)
            next = { ...next, energyRecoveryAt: null };
        if (typeof next.arenaIntroPlayed !== 'boolean' || next.dailyNormalMeldDay !== null && (!Number.isSafeInteger(next.dailyNormalMeldDay) || next.dailyNormalMeldDay < 0)
            || ![next.rewardedNormalLevel, next.arenaStarts, next.arenaWins, next.arenaPoints].every(n => Number.isSafeInteger(n) && n >= 0)
            || next.arenaWins > next.arenaStarts || next.energyRecoveryAt !== null && (!Number.isFinite(next.energyRecoveryAt) || next.energyRecoveryAt < 0))
            throw new Error('Invalid arena account');
        if (!ArenaRewards_1.ARENA_REWARD_TOOLS.every(tool => Number.isSafeInteger(next.toolInventory[tool]) && next.toolInventory[tool] >= 0)
            || Object.values(next.arenaDefenseRewards).some(reward => !reward || !ArenaRewards_1.ARENA_REWARD_TOOLS.includes(reward.tool) || reward.count !== 1))
            throw Error('Invalid arena reward inventory');
        if (!next.arenaChallengeSettlements || typeof next.arenaChallengeSettlements !== 'object' || Object.entries(next.arenaChallengeSettlements).some(([id, receipt]) => !/^arena-\d+$/.test(id) || !receipt || !Number.isSafeInteger(receipt.points) || receipt.points < 0 || !['won', 'lost'].includes(receipt.outcome)))
            throw Error('Invalid challenge settlements');
        const ticket = next.activeArena;
        if (ticket && (typeof ticket.id !== 'string' || !/^arena-\d+$/.test(ticket.id) || !Number.isInteger(ticket.seed) || !['loading', 'playing'].includes(ticket.status)
            || ticket.payment !== undefined && !['entry', 'retry-resources', 'retry-ad'].includes(ticket.payment)))
            throw new Error('Invalid arena ticket');
        // 加载失败/崩溃在开局前退款；已经开始的局断开也不退入场体力。
        if (ticket) {
            if (ticket.status === 'loading')
                next = refundEntry(next, ticket, now);
            next = { ...next, activeArena: null };
        }
        if (raw?.version === 2 && raw.rewardedNormalLevel !== undefined && completedNormalLevel > next.rewardedNormalLevel) {
            // 新版钱包已有领取游标：进度先写成功而奖励写失败时，重启后补齐未到账的新关奖励。
            const gain = Math.min(exports.MAX_STARS - next.balance.stars, completedNormalLevel - next.rewardedNormalLevel);
            next = { ...next, rewardedNormalLevel: completedNormalLevel, balance: { ...next.balance, stars: next.balance.stars + gain } };
        }
        next = recovered(next, now);
        if (!this.active)
            return;
        await this.ports.save(next);
        if (this.active)
            this.state = freeze(next);
    }
    async update(change) {
        const task = this.tail.then(async () => {
            if (!this.active || !this.state)
                return false;
            const next = change(this.state);
            if (!next)
                return false;
            this.writing = true;
            try {
                await this.ports.save(next);
                if (!this.active)
                    return false;
                this.state = freeze(next);
                return true;
            }
            finally {
                this.writing = false;
            }
        });
        this.tail = task.then(() => { }, () => { });
        return task;
    }
    async setBalance(balance, expected, now) {
        checkClock(now);
        if (!validBalance(balance) || balance.stars > exports.MAX_STARS)
            throw new Error('Invalid balance mutation');
        const ok = await this.update(state => {
            if (expected && (expected.stars !== state.balance.stars || expected.energy !== state.balance.energy)) {
                // 退费与自然恢复并发时合并恢复量；同一笔星星已经退回则拒绝重复退款。
                if (balance.stars === expected.stars + 1 && balance.energy === expected.energy + 1 && state.balance.stars === expected.stars)
                    return changedBalance(state, { stars: Math.min(exports.MAX_STARS, balance.stars), energy: Math.min(EnergyPolicy_1.ENERGY_POLICY.max, state.balance.energy + 1) }, now);
                // 扣费后获得一颗星星：余额已到退款目标，只补回尚未退还的体力。
                if (balance.stars === expected.stars + 1 && balance.energy === expected.energy + 1
                    && state.balance.stars === balance.stars && state.balance.energy === expected.energy)
                    return changedBalance(state, { stars: state.balance.stars, energy: Math.min(EnergyPolicy_1.ENERGY_POLICY.max, state.balance.energy + 1) }, now);
                return null;
            }
            return changedBalance(state, balance, now);
        });
        if (!ok)
            throw new Error('Account busy or balance changed');
    }
    recover(now) {
        checkClock(now);
        return this.update(state => { const next = recovered(state, now); return next === state ? null : next; });
    }
    pauseRecovery(elapsed) {
        return this.update(state => state.energyRecoveryAt === null || !Number.isFinite(elapsed) || elapsed <= 0 ? null
            : { ...state, energyRecoveryAt: state.energyRecoveryAt + elapsed });
    }
    addAdEnergy(now) {
        checkClock(now);
        return this.update(state => state.balance.energy >= EnergyPolicy_1.ENERGY_POLICY.max ? null : changedBalance(state, { ...state.balance, energy: state.balance.energy + 1 }, now));
    }
    grantNormalDailyMeld(now) {
        const day = rewardDay(now);
        let result = 'duplicate';
        return this.update(state => {
            if (state.dailyNormalMeldDay !== null && day <= state.dailyNormalMeldDay)
                return null;
            result = state.balance.stars >= exports.MAX_STARS ? 'capped' : 'awarded';
            return { ...state, dailyNormalMeldDay: day, balance: { ...state.balance, stars: Math.min(exports.MAX_STARS, state.balance.stars + 1) } };
        }).then(() => result);
    }
    grantNormalClear(level) {
        if (!Number.isSafeInteger(level) || level < 1)
            return Promise.reject(Error('Invalid normal level'));
        let result = 'duplicate';
        return this.update(state => {
            if (level <= state.rewardedNormalLevel)
                return null;
            result = state.balance.stars >= exports.MAX_STARS ? 'capped' : 'awarded';
            return { ...state, rewardedNormalLevel: level, balance: { ...state.balance, stars: Math.min(exports.MAX_STARS, state.balance.stars + 1) } };
        }).then(() => result);
    }
    async reserveArena(seed, now, payment = 'entry') {
        checkClock(now);
        if (!Number.isInteger(seed))
            throw new Error('Invalid arena seed');
        const cost = entryCost(payment);
        let ticket = null;
        const ok = await this.update(current => {
            const state = recovered(current, now);
            // 首局优惠只在真正开局后消耗；回大厅、暂停重开或重启应用都不能再用 entry 绕过星星。
            if (payment === 'entry' && state.arenaIntroPlayed || state.balance.energy < cost.energy || state.balance.stars < cost.stars || state.activeArena || state.arenaStarts >= Number.MAX_SAFE_INTEGER)
                return null;
            ticket = { id: 'arena-' + (state.arenaStarts + 1), seed, status: 'loading', ...(payment === 'entry' ? {} : { payment }) };
            return { ...changedBalance(state, { stars: state.balance.stars - cost.stars, energy: state.balance.energy - cost.energy }, now), arenaStarts: state.arenaStarts + 1, activeArena: ticket };
        });
        return ok ? ticket : null;
    }
    confirmArena(id) {
        return this.update(state => state.activeArena?.id === id && state.activeArena.status === 'loading'
            ? { ...state, arenaIntroPlayed: true, activeArena: { ...state.activeArena, status: 'playing' } } : null);
    }
    cancelLoading(id, now) {
        checkClock(now);
        return this.update(state => state.activeArena?.id === id && state.activeArena.status === 'loading'
            ? { ...refundEntry(state, state.activeArena, now), activeArena: null } : null);
    }
    finishArena(id, won, points = 0, awardPointsOnLoss = false) {
        if (!Number.isSafeInteger(points) || points < 0)
            return Promise.reject(Error('Invalid arena points'));
        return this.update(state => {
            if (state.activeArena?.id !== id || state.activeArena.status !== 'playing')
                return null;
            const earned = won || awardPointsOnLoss ? points : 0;
            if (!Number.isSafeInteger(state.arenaPoints + earned))
                throw Error('Arena points overflow');
            return { ...state, activeArena: null, arenaWins: state.arenaWins + (won ? 1 : 0), arenaPoints: state.arenaPoints + earned };
        });
    }
    /** 云端凭据可晚于离开结算页到达；按本地局号去重补记，避免重试时重复加分或胜场。 */
    applyVerifiedChallenge(id, points, outcome) {
        if (!/^arena-\d+$/.test(id) || !Number.isSafeInteger(points) || points < 0 || !['won', 'lost'].includes(outcome))
            return Promise.reject(Error('Invalid challenge receipt'));
        return this.update(state => {
            const prior = state.arenaChallengeSettlements[id];
            if (prior) {
                if (prior.points !== points || prior.outcome !== outcome)
                    throw Error('Challenge receipt changed');
                return null;
            }
            const total = state.arenaPoints + points, wins = state.arenaWins + (outcome === 'won' ? 1 : 0);
            if (!Number.isSafeInteger(total) || !Number.isSafeInteger(wins) || wins > state.arenaStarts)
                throw Error('Challenge account overflow');
            return { ...state, activeArena: state.activeArena?.id === id ? null : state.activeArena, arenaPoints: total, arenaWins: wins,
                arenaChallengeSettlements: { ...state.arenaChallengeSettlements, [id]: { points, outcome } } };
        });
    }
    /** 每个守擂胜利结算编号只入库一次；首摆/挑战者胜利/守擂失败都不发。 */
    async grantArenaDefenseReward(settlement) {
        if (settlement.role !== 'defender' || settlement.outcome !== 'won')
            return null;
        if (!settlement.settlementId.trim() || settlement.settlementId.length > 160)
            throw Error('Invalid defense settlement id');
        const tool = (0, ArenaRewards_1.arenaRewardTool)(settlement.rewardSeed), id = settlement.settlementId;
        const reward = { tool, count: 1 };
        const applied = await this.update(state => {
            if (Object.prototype.hasOwnProperty.call(state.arenaDefenseRewards, id))
                return null;
            const count = state.toolInventory[tool] + 1;
            if (!Number.isSafeInteger(count))
                throw Error('Tool inventory overflow');
            return { ...state, toolInventory: { ...state.toolInventory, [tool]: count }, arenaDefenseRewards: { ...state.arenaDefenseRewards, [id]: reward } };
        });
        return applied ? Object.freeze(reward) : null;
    }
    dispose() { this.active = false; }
}
exports.PlayerAccount = PlayerAccount;

},
"Game/Application/RevivalFlow":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RevivalFlow = void 0;
/** 复活结算编排：纯接口注入，广告和存档由平台适配器负责。 */
const EnergyPolicy_1 = require("../Domain/EnergyPolicy");
class RevivalFlow {
    constructor(ports) {
        this.ports = ports;
        this.balanceValue = null;
        this.pending = false;
        this.active = true;
        this.locked = false;
    }
    get balance() { return this.locked ? null : this.ports.balance ? this.ports.balance() : this.balanceValue; }
    get usesResources() { const balance = this.balance; return !!balance && balance.stars >= 1 && balance.energy >= 1; }
    async init() {
        const value = await this.ports.load() ?? { stars: 0, energy: EnergyPolicy_1.ENERGY_POLICY.max };
        if (!Number.isSafeInteger(value.stars) || value.stars < 0 || !Number.isSafeInteger(value.energy)
            || value.energy < 0 || value.energy > EnergyPolicy_1.ENERGY_POLICY.max)
            throw new Error('Invalid revival wallet');
        if (this.active) {
            this.balanceValue = Object.freeze({ ...value });
            this.locked = false;
        }
    }
    async attempt(target) {
        if (this.pending)
            return 'busy';
        if (!this.active || !target.isCurrent())
            return 'stale';
        if (!this.balance)
            return 'unavailable';
        this.pending = true;
        try {
            if (!this.usesResources) {
                let ad;
                try {
                    ad = await this.ports.showAd();
                }
                catch {
                    return 'failed';
                }
                if (!this.active || !target.isCurrent())
                    return 'stale';
                if (ad.status !== 'completed')
                    return ad.status === 'requested' ? 'failed' : ad.status;
                try {
                    return target.commit() ? 'revived-ad' : 'rejected';
                }
                catch {
                    return 'rejected';
                }
            }
            const before = this.balance;
            const charged = Object.freeze({ stars: before.stars - 1, energy: before.energy - 1 });
            // 先保存单笔1+1，再提交同一次失败；拒绝/换局时退回完整原余额。
            try {
                await this.ports.save(charged, before);
            }
            catch {
                return 'save-failed';
            }
            let result = 'stale';
            try {
                if (this.active && target.isCurrent())
                    result = target.commit() ? 'revived-resources' : 'rejected';
            }
            catch {
                result = 'rejected';
            }
            if (result === 'revived-resources') {
                this.balanceValue = charged;
                return result;
            }
            try {
                await this.ports.save(before, charged);
            }
            catch {
                // 避免按旧余额再次消费；必须重新载入/修复存档后才能继续资源路径。
                this.balanceValue = null;
                this.locked = true;
                return 'refund-failed';
            }
            return result;
        }
        finally {
            this.pending = false;
        }
    }
    dispose() { this.active = false; }
}
exports.RevivalFlow = RevivalFlow;

},
"Game/Application/RewardedActionFlow":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RewardedActionFlow = void 0;
/** 扩槽、翻面共用奖励凭据；完成视频后才提交一次，回调不携带游戏状态。 */
class RewardedActionFlow {
    constructor(showAd) {
        this.showAd = showAd;
        this.pending = false;
        this.active = true;
    }
    async attempt(placement, target) {
        if (this.pending)
            return 'busy';
        if (!this.active || !target.isCurrent())
            return 'stale';
        this.pending = true;
        try {
            let result;
            try {
                result = await this.showAd(placement);
            }
            catch {
                return 'failed';
            }
            if (!this.active || !target.isCurrent())
                return 'stale';
            if (result.status !== 'completed')
                return result.status === 'requested' ? 'failed' : result.status;
            try {
                return target.commit() ? 'applied' : 'rejected';
            }
            catch {
                return 'rejected';
            }
        }
        finally {
            this.pending = false;
        }
    }
    dispose() { this.active = false; }
}
exports.RewardedActionFlow = RewardedActionFlow;

},
"Game/Domain/ArenaRewards":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ARENA_REWARD_TOOLS = void 0;
exports.emptyArenaToolInventory = emptyArenaToolInventory;
exports.arenaRewardTool = arenaRewardTool;
exports.ARENA_REWARD_TOOLS = Object.freeze(['magnet', 'remove', 'shuffle', 'flip']);
function emptyArenaToolInventory() { return { magnet: 0, remove: 0, shuffle: 0, flip: 0 }; }
/** 奖励结算的随机种子决定一个道具，页面不执行抽取；实际发放由奖励结算事件提交。 */
function arenaRewardTool(seed) {
    if (!Number.isInteger(seed))
        throw Error('Invalid arena reward seed');
    let mixed = seed >>> 0;
    mixed ^= mixed >>> 16;
    mixed = Math.imul(mixed, 0x7feb352d);
    mixed ^= mixed >>> 15;
    mixed = Math.imul(mixed, 0x846ca68b);
    mixed ^= mixed >>> 16;
    return exports.ARENA_REWARD_TOOLS[(mixed >>> 0) % exports.ARENA_REWARD_TOOLS.length];
}

},
"Game/Domain/ArenaScoring":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ARENA_HU_POINTS = exports.ARENA_TIMEOUT_REVIVE_SECONDS = exports.ARENA_COMBO_WINDOW_MS = exports.ARENA_BASE_POINTS = void 0;
exports.initialArenaScore = initialArenaScore;
exports.comboBonus = comboBonus;
exports.awardArenaMeld = awardArenaMeld;
exports.awardArenaHu = awardArenaHu;
exports.resetArenaCombo = resetArenaCombo;
exports.advanceArenaCombo = advanceArenaCombo;
exports.ARENA_BASE_POINTS = { peng: 6, chi: 7, kong: 7 };
exports.ARENA_COMBO_WINDOW_MS = 8000;
/** 测试包候选补时值，待负责人最终确认；规则集中配置，禁止UI自行决定时长。 */
exports.ARENA_TIMEOUT_REVIVE_SECONDS = 120;
/** 胡牌八型分值尚未定稿：显式空配置，不把暂缺规则冒充平胡0分正式规则。 */
exports.ARENA_HU_POINTS = Object.freeze({});
function initialArenaScore() {
    return Object.freeze({ basePoints: 0, comboPoints: 0, totalPoints: 0, comboCount: 0, comboRemainingMs: 0, bestCombo: 0, combinations: 0 });
}
function comboBonus(count) { return count >= 30 ? 5 : count >= 20 ? 3 : count >= 10 ? 1 : 0; }
function awardArenaMeld(score, kind) {
    const count = score.comboRemainingMs > 0 ? score.comboCount + 1 : 1;
    const base = score.basePoints + exports.ARENA_BASE_POINTS[kind], bonus = score.comboPoints + comboBonus(count);
    return Object.freeze({ basePoints: base, comboPoints: bonus, totalPoints: base + bonus, comboCount: count,
        comboRemainingMs: exports.ARENA_COMBO_WINDOW_MS, bestCombo: Math.max(score.bestCombo, count), combinations: score.combinations + 1 });
}
function awardArenaHu(score, fan) {
    const points = exports.ARENA_HU_POINTS[fan];
    if (points === undefined)
        return score;
    return Object.freeze({ ...score, basePoints: score.basePoints + points, totalPoints: score.totalPoints + points });
}
function resetArenaCombo(score) {
    return score.comboCount === 0 && score.comboRemainingMs === 0 ? score : Object.freeze({ ...score, comboCount: 0, comboRemainingMs: 0 });
}
function advanceArenaCombo(score, elapsedMs) {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0)
        throw Error('Invalid combo elapsed time');
    if (!elapsedMs || !score.comboRemainingMs)
        return score;
    const remaining = Math.max(0, score.comboRemainingMs - elapsedMs);
    return remaining === 0 ? resetArenaCombo(score) : Object.freeze({ ...score, comboRemainingMs: remaining });
}

},
"Game/Domain/BlockTypes":function(module,exports,require){
"use strict";
/**
 * Block（桌面牌块）类型。
 * MVP_FINAL §3.2：单块 1 张、同牌双块 2 张相同、顺子双块 2 张同花色连续牌。
 * 双块整体不可拆分，占据连续 2 格。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBlockCardCount = getBlockCardCount;
exports.isBlockId = isBlockId;
exports.isGroupId = isGroupId;
/** 双块占 2 格，单块占 1 格。 */
function getBlockCardCount(block) {
    return block.kind === 'single' ? 1 : 2;
}
/** 运行时判定 BlockID 格式。 */
function isBlockId(value) {
    return typeof value === 'string' && /^B(?:\d{2}|[1-9]\d{2})$/.test(value);
}
/** 运行时判定 GroupID 格式。 */
function isGroupId(value) {
    return typeof value === 'string' && /^G(?:\d{2}|[1-9]\d{2})$/.test(value);
}

},
"Game/Domain/BoardRules":function(module,exports,require){
"use strict";
/**
 * 桌面可选性规则。
 * 当前输入以固定几何生成的coveredBy直接块图判定；undefined仅供历史组锁回归，不读取动画/物理轨迹。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.canSelect = canSelect;
const MahjongGeometry_1 = require("./MahjongGeometry");
function blockMapOf(position) {
    const blockById = new Map();
    for (const block of position.blocks)
        blockById.set(block.definition.id, block);
    return blockById;
}
/** 阻挡组的两块都离开桌面才算移除；缺组/缺块按未满足处理。 */
function isGroupRemoved(position, groupId, blockById) {
    const group = position.groups.find(entry => entry.definition.id === groupId);
    if (!group)
        return false;
    for (const blockId of group.definition.blockIds) {
        const block = blockById.get(blockId);
        if (!block || block.location === 'board')
            return false;
    }
    return true;
}
/** 终局/未知块/不在桌面/被遮挡/逻辑锁定均拒绝；不提交任何状态。 */
function canSelect(position, blockId) {
    if (position.phase === 'Won' || position.phase === 'Lost') {
        return { legal: false, reason: 'terminal' };
    }
    const prepared = prepare(position), blockById = prepared.byId;
    const block = blockById.get(blockId);
    if (!block)
        return { legal: false, reason: 'unknown-block' };
    if (block.location !== 'board')
        return { legal: false, reason: 'not-on-board' };
    if (block.placement.pile) {
        let cache = exposureCache.get(position);
        if (!cache) {
            cache = new Map();
            exposureCache.set(position, cache);
        }
        if (cache.has(blockId)) {
            if (!cache.get(blockId))
                return { legal: false, reason: 'blocked' };
        }
        else {
            const own = shape(block);
            const nearby = prepared.items.filter(o => o.depth > block.placement.pile.depth + 1e-6 && o.box.l <= own.box.r && o.box.r >= own.box.l && o.box.t <= own.box.b && o.box.b >= own.box.t).flatMap(o => o.body);
            const visible = hasExposedArea(own.face, nearby);
            cache.set(blockId, visible);
            if (!visible)
                return { legal: false, reason: 'blocked' };
        }
    }
    else if (block.placement.coveredBy !== undefined) {
        for (const coveringId of block.placement.coveredBy) {
            const covering = blockById.get(coveringId);
            if (!covering || covering.location === 'board')
                return { legal: false, reason: 'blocked' };
        }
    }
    else
        for (const groupId of block.placement.blockedBy) {
            if (!isGroupRemoved(position, groupId, blockById)) {
                return { legal: false, reason: 'blocked' };
            }
        }
    if (position.logicalLocks.includes(blockId))
        return { legal: false, reason: 'locked' };
    return { legal: true };
}
const shapes = new WeakMap();
function shape(block) { let s = shapes.get(block.placement); if (!s) {
    const pose = block.placement.pile;
    const face = (0, MahjongGeometry_1.frontCos)(pose) < .35 ? (0, MahjongGeometry_1.bodyPolygons)(pose, block.definition.cards.length) : (0, MahjongGeometry_1.pileFaces)(pose, block.definition.cards.length).map(f => f.points), points = face.flat();
    s = { face, body: (0, MahjongGeometry_1.bodyPolygons)(pose, block.definition.cards.length), box: { l: Math.min(...points.map(p => p.x)), r: Math.max(...points.map(p => p.x)), t: Math.min(...points.map(p => p.y)), b: Math.max(...points.map(p => p.y)) } };
    shapes.set(block.placement, s);
} return s; }
const exposureCache = new WeakMap();
/** 中文注释：一次规则状态构造一次实体索引；先矩形宽相位过滤，最高层先裁剪，避免324张每次命中展开全部圆角顶点。 */
const preparedPositions = new WeakMap();
function prepare(p) {
    let result = preparedPositions.get(p);
    if (result)
        return result;
    const items = p.blocks.filter(b => b.location === 'board' && b.placement.pile).map(b => { const body = shape(b).body, points = body.flat(); return { depth: b.placement.pile.depth, body, box: { l: Math.min(...points.map(p => p.x)), r: Math.max(...points.map(p => p.x)), t: Math.min(...points.map(p => p.y)), b: Math.max(...points.map(p => p.y)) } }; }).sort((a, b) => b.depth - a.depth);
    result = { byId: blockMapOf(p), items };
    preparedPositions.set(p, result);
    return result;
}
/** 中文注释：内部点露出是正面积的直接证据；单个凸遮挡完整包含也是直接证据。其余仍做精确联合差集，不用采样猜全遮挡。 */
function hasExposedArea(faces, occluders) {
    if (!occluders.length)
        return true;
    const inside = (p, poly) => (0, MahjongGeometry_1.containsPileFace)({ points: poly, depth: 0 }, p.x, p.y);
    for (const face of faces) {
        const center = { x: face.reduce((n, p) => n + p.x, 0) / face.length, y: face.reduce((n, p) => n + p.y, 0) / face.length };
        for (let i = 0; i < face.length; i += 4) {
            const point = { x: face[i].x * .97 + center.x * .03, y: face[i].y * .97 + center.y * .03 };
            if (!occluders.some(poly => inside(point, poly)))
                return true;
        }
    }
    if (faces.every(face => occluders.some(poly => face.every(point => inside(point, poly)))))
        return false;
    return (0, MahjongGeometry_1.visibleArea)(faces, occluders) > 1e-5;
}

},
"Game/Domain/BoardTools":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.concealedOnBoard = concealedOnBoard;
exports.removeRightmost = removeRightmost;
exports.returnBufferToTop = returnBufferToTop;
exports.flipFirstBack = flipFirstBack;
exports.flipExposed = flipExposed;
exports.ensureDealBackTile = ensureDealBackTile;
exports.redealBoard = redealBoard;
const CardTypes_1 = require("./CardTypes");
const BoardRules_1 = require("./BoardRules");
const GameState_1 = require("./GameState");
const EndgamePlanner_1 = require("./EndgamePlanner");
const MahjongGeometry_1 = require("./MahjongGeometry");
const MahjongContacts_1 = require("./MahjongContacts");
const AREA = { left: 28, right: 622, top: 184, bottom: 978 };
const SEATS = [267, 425, 582, 739, 896].flatMap(y => [126, 325, 524].map(x => ({ x, y })));
function concealedOnBoard(position, block, concealed) {
    if (position.revealedBoardIds?.includes(block.definition.id))
        return undefined;
    const cosine = block.placement.pile ? (0, MahjongGeometry_1.frontCos)(block.placement.pile) : 1;
    return concealed?.[block.definition.id] ?? (cosine < 0 ? 'back' : cosine < .35 ? 'edge' : undefined);
}
function upright(x, y, angle, count, tilt = 0) {
    return { x, y, width: 86, depth: 0, angle, tilt, rotation: (0, MahjongContacts_1.tableRotation)(angle, tilt), joined: count === 2 };
}
function placeOne(position, block, base, minimumDepth, onTop = false) {
    const count = block.definition.cards.length;
    const pose = (0, MahjongGeometry_1.containPilePose)(base, count, AREA);
    const tile = { id: block.definition.id, count, pose };
    const placed = (0, MahjongContacts_1.tileBoxWithSkin)(tile, MahjongContacts_1.TABLE_COLLIDER_SKIN);
    const tilt = MahjongContacts_1.TABLE_VIEW_TILT * Math.PI / 180;
    const normalY = -Math.sin(tilt), normalZ = Math.cos(tilt);
    const floor = -(pose.y - AREA.top) * Math.tan(tilt);
    const radius = placed.half.reduce((total, half, index) => total + half
        * Math.abs(placed.axes[index][1] * normalY + placed.axes[index][2] * normalZ), 0);
    let depth = Math.max(minimumDepth, floor + radius / normalZ + 1);
    const windows = [];
    for (const other of position.blocks) {
        const otherPose = other.placement.pile;
        if (other === block || other.location !== 'board' || !otherPose)
            continue;
        const obstacle = (0, MahjongContacts_1.tileBoxWithSkin)({ id: other.definition.id, pose: otherPose, count: other.definition.cards.length }, MahjongContacts_1.TABLE_COLLIDER_SKIN);
        if (Math.abs(otherPose.x - pose.x) >= obstacle.radius[0] + placed.radius[0]
            || Math.abs(otherPose.y - pose.y) >= obstacle.radius[1] + placed.radius[1])
            continue;
        const window = (0, MahjongContacts_1.verticalContactWindow)(obstacle, placed);
        if (window)
            windows.push({ low: otherPose.depth + window[0], high: otherPose.depth + window[1] });
    }
    for (const { low, high } of windows.sort((a, b) => a.low - b.low)) {
        if (onTop)
            depth = Math.max(depth, high + .15);
        else if (depth > low - .15 && depth < high + .15)
            depth = high + .15;
    }
    return depth <= 4096 ? { ...pose, depth } : null;
}
function setFaceUp(position, block, pose) {
    const id = block.definition.id;
    const returned = block.location === 'buffer';
    const blocks = position.blocks.map(b => b === block ? {
        ...b, location: 'board', enterOrder: null, placement: { ...b.placement, pile: pose },
    } : b);
    const ids = position.revealedBoardIds ?? [];
    const next = { ...position, blocks, revealedBoardIds: ids.includes(id) ? ids : [...ids, id] };
    if (!returned)
        return next;
    const byId = new Map(blocks.map(b => [b.definition.id, b]));
    return {
        ...next, bufferIds: position.bufferIds.filter(bufferId => bufferId !== id),
        groups: position.groups.map(g => {
            if (g.definition.id !== block.definition.groupId)
                return g;
            // 曾经拆开的组回桌后继续保留破组记录。
            return (0, GameState_1.deriveGroupState)({ ...g, reassembled: true }, byId);
        }),
    };
}
function removeRightmost(position) {
    const id = position.bufferIds[position.bufferIds.length - 1];
    const block = position.blocks.find(b => b.definition.id === id && b.location === 'buffer');
    if (!block)
        return null;
    const old = block.placement.pile;
    const count = block.definition.cards.length;
    const seats = old ? [{ x: old.x, y: old.y }, ...SEATS] : SEATS;
    // 优先使用桌面空位。密集牌局允许放在可点击的牌堆表层。
    const candidates = seats.map(({ x, y }) => placeOne(position, block, upright(x, y, old?.angle ?? 0, count), -Infinity))
        .filter((pose) => pose !== null)
        .sort((a, b) => {
        const slope = Math.tan(MahjongContacts_1.TABLE_VIEW_TILT * Math.PI / 180);
        return a.depth + a.y * slope - (b.depth + b.y * slope);
    });
    for (const pose of candidates) {
        const next = setFaceUp(position, block, pose);
        if ((0, BoardRules_1.canSelect)(next, id).legal)
            return { next, blockIds: [id] };
    }
    return null;
}
/** 整槽移回桌面表层；种子由调用方提供，不修改幸存牌的牌面和位置。 */
function returnBufferToTop(position, seed) {
    if (!position.bufferIds.length)
        return null;
    let state = seed >>> 0;
    const nextNumber = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    const ids = position.bufferIds.slice().reverse();
    let next = position;
    for (const id of ids) {
        const block = next.blocks.find(b => b.definition.id === id && b.location === 'buffer');
        if (!block)
            return null;
        let returned = null;
        const seats = randomOrder(SEATS, nextNumber);
        for (const seat of seats) {
            const pose = placeOne(next, block, upright(seat.x + (nextNumber() - .5) * 56, seat.y + (nextNumber() - .5) * 52, (nextNumber() - .5) * 30, block.definition.cards.length), -Infinity, true);
            if (!pose)
                continue;
            const candidate = setFaceUp(next, block, pose);
            if ((0, BoardRules_1.canSelect)(candidate, id).legal) {
                returned = candidate;
                break;
            }
        }
        if (!returned)
            return null;
        next = returned;
    }
    return { next, blockIds: ids };
}
function backTarget(position, concealed) {
    for (const block of position.blocks) {
        const { id, kind } = block.definition;
        if (block.location !== 'board' || kind !== 'single'
            || concealedOnBoard(position, block, concealed) !== 'back' || !(0, BoardRules_1.canSelect)(position, id).legal)
            continue;
        const old = block.placement.pile;
        if (!old)
            continue;
        const pose = placeOne(position, block, upright(old.x, old.y, old.angle, 1), old.depth);
        if (pose && pose.x === old.x && pose.y === old.y)
            return { block, pose };
    }
    return null;
}
function flipFirstBack(position, concealed) {
    const target = backTarget(position, concealed);
    return target ? { next: setFaceUp(position, target.block, target.pose), blockIds: [target.block.definition.id] } : null;
}
/** 只处理开始时已经露出且可点击的目标，不连锁翻开新露出的底层牌。 */
function flipExposed(position, concealed) {
    const targets = position.blocks.filter(block => block.location === 'board'
        && !!concealedOnBoard(position, block, concealed) && (0, BoardRules_1.canSelect)(position, block.definition.id).legal);
    if (!targets.length)
        return null;
    let next = position;
    for (const target of targets) {
        const block = next.blocks.find(b => b.definition.id === target.definition.id);
        const old = block.placement.pile;
        if (!old)
            return null;
        const pose = placeOne(next, block, upright(old.x, old.y, old.angle, block.definition.cards.length), old.depth, true);
        if (!pose)
            return null;
        next = setFaceUp(next, block, pose);
    }
    return { next, blockIds: targets.map(b => b.definition.id) };
}
/** 发牌落稳时才补位。发出的暗牌全被盖住时，留出一张实际可翻的单牌。 */
function ensureDealBackTile(position, concealed) {
    if (backTarget(position, concealed))
        return null;
    for (const block of position.blocks) {
        const id = block.definition.id, old = block.placement.pile;
        if (block.location !== 'board' || block.definition.kind !== 'single' || !old
            || concealedOnBoard(position, block, concealed) || position.revealedBoardIds?.includes(id)
            || !(0, BoardRules_1.canSelect)(position, id).legal)
            continue;
        const pile = placeOne(position, block, upright(old.x, old.y, old.angle, 1, 180), old.depth);
        if (!pile || pile.x !== old.x || pile.y !== old.y)
            continue;
        const next = { ...position, blocks: position.blocks.map(b => b === block
                ? { ...b, placement: { ...b.placement, pile } } : b) };
        if (backTarget(next, concealed))
            return { next, blockIds: [id] };
    }
    return null;
}
function randomOrder(values, next) {
    const list = values.slice();
    for (let index = list.length - 1; index > 0; index--) {
        const other = Math.floor(next() * (index + 1));
        [list[index], list[other]] = [list[other], list[index]];
    }
    return list;
}
function withIdentity(target, source) {
    return { ...source, id: target.definition.id, groupId: target.definition.groupId };
}
function faceKey(definition) {
    return definition.cards.map(CardTypes_1.cardKey).join('/');
}
/** 换组牌面时成副搬运。同尺寸的牌才可交换，桌面以外的库存保留。 */
function permuteBoardFaces(position, board, next) {
    const byId = new Map(board.map(block => [block.definition.id, block]));
    const buckets = new Map();
    const definitions = new Map();
    for (const group of position.groups) {
        const blocks = group.definition.blockIds.map(id => byId.get(id)).filter((b) => !!b)
            .sort((a, b) => a.definition.cards.length - b.definition.cards.length);
        if (!blocks.length)
            continue;
        if (blocks.length !== group.definition.blockIds.length) {
            for (const block of blocks)
                definitions.set(block.definition.id, block.definition);
            continue;
        }
        const shape = blocks.map(b => b.definition.cards.length).join('/');
        const bucket = buckets.get(shape) ?? [];
        bucket.push(blocks);
        buckets.set(shape, bucket);
    }
    for (const bucket of buckets.values()) {
        const payload = randomOrder(bucket, next);
        bucket.forEach((unit, i) => unit.forEach((block, j) => definitions.set(block.definition.id, withIdentity(block, payload[i][j].definition))));
    }
    return definitions;
}
function withinStock(position, definitions) {
    const counts = new Map();
    const maxCopies = position.inventory?.maxCopies ?? 4;
    for (const block of position.blocks) {
        if (block.retired)
            continue;
        for (const card of (definitions.get(block.definition.id) ?? block.definition).cards) {
            const key = (0, CardTypes_1.cardKey)(card), n = (counts.get(key) ?? 0) + 1;
            if (n > maxCopies)
                return false;
            counts.set(key, n);
        }
    }
    return true;
}
function recolorBoard(definitions, shift, reverse) {
    const result = new Map();
    const suitOf = (suit) => CardTypes_1.SUITS[(CardTypes_1.SUITS.indexOf(suit) + shift) % CardTypes_1.SUITS.length];
    for (const [id, definition] of definitions) {
        const remap = (card) => ({
            suit: suitOf(card.suit), rank: (reverse ? 10 - card.rank : card.rank),
        });
        if (definition.kind === 'single')
            result.set(id, { ...definition, cards: [remap(definition.cards[0])] });
        else {
            const [a, b] = definition.cards.map(remap);
            result.set(id, { ...definition, cards: a.rank <= b.rank ? [a, b] : [b, a] });
        }
    }
    return result;
}
function redealCandidate(position, seed, concealed) {
    const board = position.blocks.filter(b => b.location === 'board');
    if (!board.length)
        return null;
    let state = seed >>> 0;
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    let definitions = null, bestChanged = 0;
    const boardIds = new Set(board.map(block => block.definition.id));
    const partial = position.groups.filter(group => group.definition.blockIds.some(id => !boardIds.has(id)))
        .flatMap(group => group.definition.blockIds).filter(id => boardIds.has(id));
    const originalFaces = new Map(board.map(block => [block.definition.id, block.definition]));
    for (let attempt = 0; attempt < 8 && bestChanged < board.length; attempt++) {
        const permuted = permuteBoardFaces(position, board, random);
        for (const shift of [0, 1, 2])
            for (const reverse of [false, true]) {
                const proposal = new Map(shift || reverse ? recolorBoard(permuted, shift, reverse) : permuted);
                // 另一半已在底槽/凑副/历史区的组不能被整组换色打散配方。
                for (const id of partial)
                    proposal.set(id, originalFaces.get(id));
                const changed = board.filter(b => faceKey(b.definition) !== faceKey(proposal.get(b.definition.id))).length;
                if ((!definitions || changed > bestChanged) && withinStock(position, proposal)) {
                    definitions = proposal;
                    bestChanged = changed;
                }
            }
    }
    if (!definitions)
        return null;
    // 先证明配方与当前底槽/凑副可清完，再按路线反向建堆；不是先乱堆再赌搜索。
    const logical = { ...position, blocks: position.blocks.map(block => block.location === 'board' ? {
            ...block, definition: definitions.get(block.definition.id),
            placement: { ...block.placement, pile: undefined, coveredBy: [], blockedBy: [] },
        } : block) };
    const route = (0, EndgamePlanner_1.proveClearingRoute)(logical, { remaining: 96, visited: 0 });
    if (!route)
        return null;
    const byId = new Map(board.map(block => [block.definition.id, block]));
    const routed = new Set(route);
    const ordered = randomOrder(board.filter(block => !routed.has(block.definition.id)), random)
        .concat(route.slice().reverse().map(id => byId.get(id)));
    const seats = randomOrder(SEATS, random);
    const raw = ordered.map((block, index) => {
        const seat = seats[index % seats.length], count = block.definition.cards.length;
        const hidden = concealedOnBoard(position, block, concealed);
        const tilt = hidden === 'back' ? 180 : hidden === 'edge' ? 90 : 0;
        const pose = upright(seat.x + (random() - .5) * 46, seat.y + (random() - .5) * 62, (random() - .5) * 40, count, tilt);
        return { id: block.definition.id, count, order: index, pose: (0, MahjongGeometry_1.containPilePose)({ ...pose, width: pose.width + MahjongContacts_1.TABLE_COLLIDER_SKIN }, count, AREA) };
    });
    const poses = new Map((0, MahjongContacts_1.supportPlan)(raw, false, undefined, MahjongContacts_1.TABLE_VIEW_TILT).tiles.map(tile => [tile.id, { ...tile.pose, width: 86, depth: tile.pose.depth + 1 }]));
    const next = { ...position, blocks: position.blocks.map(block => {
            const definition = definitions.get(block.definition.id), pile = poses.get(block.definition.id);
            return definition && pile ? { ...block, definition, placement: { ...block.placement, pile } } : block;
        }) };
    return { next, blockIds: board.map(b => b.definition.id), clearingRoute: route };
}
/** 候选仅在后台计算，完整路线通过才交付；搜索失败不输出半成品牌桌。 */
function redealBoard(position, seed, concealed) {
    for (let attempt = 0; attempt < 8; attempt++) {
        const candidate = redealCandidate(position, (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0, concealed);
        if (!candidate)
            continue;
        const route = candidate.clearingRoute && (0, EndgamePlanner_1.verifyClearingRoute)(candidate.next, candidate.clearingRoute)
            ? candidate.clearingRoute : (0, EndgamePlanner_1.proveClearingRoute)(candidate.next, { remaining: 32, visited: 0 });
        if (route)
            return { ...candidate, clearingRoute: route };
    }
    return null;
}

},
"Game/Domain/CardTypes":function(module,exports,require){
"use strict";
/**
 * 牌面基础类型。
 * MVP_FINAL §3.1：仅万、筒、条三种花色，点数 1～9；不使用风牌、箭牌、白板、花牌、季节牌。
 * 纯 TypeScript：不依赖 cc、wx、Framework 单例、随机、网络或存储。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RANKS = exports.SUITS = void 0;
exports.isSuit = isSuit;
exports.isRank = isRank;
exports.isCard = isCard;
exports.cardsEqual = cardsEqual;
exports.cardKey = cardKey;
/** 合法花色，顺序稳定，供校验与诊断使用。 */
exports.SUITS = ['wan', 'tong', 'tiao'];
/** 合法点数，顺序稳定，供校验与诊断使用。 */
exports.RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** 运行时判定花色；接收 unknown 以便校验外部数据。 */
function isSuit(value) {
    return value === 'wan' || value === 'tong' || value === 'tiao';
}
/** 运行时判定点数；仅接受 1～9 的整数。 */
function isRank(value) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 9;
}
/** 运行时判定完整牌面。 */
function isCard(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    return isSuit(value.suit) &&
        isRank(value.rank);
}
/** 牌面相等比较：花色与点数都相同。 */
function cardsEqual(a, b) {
    return a.suit === b.suit && a.rank === b.rank;
}
/** 稳定牌面键，用于计数或诊断，不作为游戏状态。 */
function cardKey(card) {
    return card.suit + ':' + card.rank;
}

},
"Game/Domain/CombinationResolver":function(module,exports,require){
"use strict";
/**
 * 配方枚举与唯一比较器。
 * 所有配方由真实牌面推导，不使用 GroupID、预设组类型或推荐路线。
 * 将牌支持两个相同单块，也支持一个同牌双块独立成将。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchSingleWithPair = matchSingleWithPair;
exports.enumerateCandidates = enumerateCandidates;
exports.chooseCandidate = chooseCandidate;
const CardTypes_1 = require("./CardTypes");
function copyCard(card) {
    return { suit: card.suit, rank: card.rank };
}
function matchSingleWithPair(single, pair) {
    if (pair.length !== 2)
        return null;
    if ((0, CardTypes_1.cardsEqual)(pair[0], pair[1])) {
        if (!(0, CardTypes_1.cardsEqual)(single, pair[0]))
            return null;
        return { kind: 'peng', cards: [copyCard(single), copyCard(pair[0]), copyCard(pair[1])] };
    }
    if (single.suit !== pair[0].suit || pair[0].suit !== pair[1].suit)
        return null;
    const ranks = [single.rank, pair[0].rank, pair[1].rank].sort((a, b) => a - b);
    if (ranks[0] + 1 !== ranks[1] || ranks[1] + 1 !== ranks[2])
        return null;
    const ordered = [single, pair[0], pair[1]].slice().sort((a, b) => a.rank - b.rank);
    return { kind: 'chi', cards: ordered.map(copyCard) };
}
function buildTwoBlockCandidate(position, first, second, firstIndex, secondIndex) {
    const firstCards = first.definition.cards;
    const secondCards = second.definition.cards;
    let kind = null;
    let cards = null;
    if (firstCards.length === 1 && secondCards.length === 1) {
        if (position.phase === 'Tenpai' && (0, CardTypes_1.cardsEqual)(firstCards[0], secondCards[0])) {
            kind = 'pair';
            cards = [copyCard(firstCards[0]), copyCard(secondCards[0])];
        }
    }
    else if (firstCards.length === 1 && secondCards.length === 2) {
        const matched = matchSingleWithPair(firstCards[0], secondCards);
        if (matched) {
            kind = matched.kind;
            cards = matched.cards;
        }
    }
    else if (firstCards.length === 2 && secondCards.length === 1) {
        const matched = matchSingleWithPair(secondCards[0], firstCards);
        if (matched) {
            kind = matched.kind;
            cards = matched.cards;
        }
    }
    else if (firstCards.length === 2 && secondCards.length === 2) {
        if ((0, CardTypes_1.cardsEqual)(firstCards[0], firstCards[1]) &&
            (0, CardTypes_1.cardsEqual)(secondCards[0], secondCards[1]) &&
            (0, CardTypes_1.cardsEqual)(firstCards[0], secondCards[0])) {
            kind = 'kong';
            cards = [
                copyCard(firstCards[0]), copyCard(firstCards[1]),
                copyCard(secondCards[0]), copyCard(secondCards[1]),
            ];
        }
    }
    if (kind === null || cards === null)
        return null;
    if (first.enterOrder === null || second.enterOrder === null) {
        throw new Error('enumerateCandidates: buffer blocks must have enterOrder');
    }
    if (kind === 'pair') {
        return {
            kind: 'pair',
            pairKind: 'twoSingles',
            blockIds: [first.definition.id, second.definition.id],
            bufferIndices: [firstIndex, secondIndex],
            enterOrders: [first.enterOrder, second.enterOrder],
            cards: [copyCard(cards[0]), copyCard(cards[1])],
        };
    }
    return {
        kind,
        blockIds: [first.definition.id, second.definition.id],
        bufferIndices: [firstIndex, secondIndex],
        enterOrders: [first.enterOrder, second.enterOrder],
        cards,
    };
}
function buildDoubleBlockPair(position, block, bufferIndex) {
    if (position.phase !== 'Tenpai' || block.definition.kind !== 'identicalPair')
        return null;
    if (block.enterOrder === null) {
        throw new Error('enumerateCandidates: buffer block is missing enterOrder');
    }
    const cards = block.definition.cards;
    if (!(0, CardTypes_1.cardsEqual)(cards[0], cards[1]))
        return null;
    return {
        kind: 'pair',
        pairKind: 'doubleBlock',
        blockIds: [block.definition.id],
        bufferIndices: [bufferIndex],
        enterOrders: [block.enterOrder],
        cards: [copyCard(cards[0]), copyCard(cards[1])],
    };
}
function requireBufferBlock(blockById, blockId, bufferIndex) {
    const block = blockById.get(blockId);
    if (!block) {
        throw new Error(`enumerateCandidates: bufferIds[${bufferIndex}] references missing block ${blockId}`);
    }
    if (block.location !== 'buffer') {
        throw new Error(`enumerateCandidates: bufferIds[${bufferIndex}] block ${blockId} is not in buffer`);
    }
    if (block.enterOrder === null) {
        throw new Error(`enumerateCandidates: buffer block ${blockId} is missing enterOrder`);
    }
    return block;
}
/** 返回底槽中所有合法配方；终局阶段不产生候选。 */
function enumerateCandidates(position) {
    if (position.phase === 'Won' || position.phase === 'Lost')
        return [];
    const blockById = new Map();
    for (const block of position.blocks)
        blockById.set(block.definition.id, block);
    const candidates = [];
    for (let index = 0; index < position.bufferIds.length; index++) {
        const block = requireBufferBlock(blockById, position.bufferIds[index], index);
        const doublePair = buildDoubleBlockPair(position, block, index);
        if (doublePair)
            candidates.push(doublePair);
        for (let secondIndex = index + 1; secondIndex < position.bufferIds.length; secondIndex++) {
            const second = requireBufferBlock(blockById, position.bufferIds[secondIndex], secondIndex);
            const candidate = buildTwoBlockCandidate(position, block, second, index, secondIndex);
            // 仅吃要求相邻整块；碰、杠和将可以跨过其他牌，保留唯一候选比较器。
            if (candidate && (candidate.kind !== 'chi' || secondIndex === index + 1)) {
                candidates.push(candidate);
            }
        }
    }
    return candidates;
}
function maxMin(orders) {
    if (orders.length === 1)
        return [orders[0], orders[0]];
    return [Math.max(orders[0], orders[1]), Math.min(orders[0], orders[1])];
}
function slotIndices(indices) {
    if (indices.length === 1)
        return [indices[0], indices[0]];
    return [indices[0], indices[1]];
}
function compareIdTuples(a, b) {
    const aIds = Array.from(a).sort();
    const bIds = Array.from(b).sort();
    const length = Math.min(aIds.length, bIds.length);
    for (let index = 0; index < length; index++) {
        if (aIds[index] !== bIds[index])
            return aIds[index] < bIds[index] ? -1 : 1;
    }
    return aIds.length - bIds.length;
}
/**
 * 唯一比较器：
 * 1. 听牌将牌优先；2. 含本次新块优先；3. 参与块 enterOrder (max,min) 降序；
 * 4. 槽索引排序元组升序；5. 参与 BlockID 排序元组升序。
 * 同牌双块将和两单块将共用同一比较器，不额外偏好某一种。
 */
function compareCandidates(a, b, newBlockId, sameBase) {
    const aPair = a.kind === 'pair' ? 1 : 0;
    const bPair = b.kind === 'pair' ? 1 : 0;
    if (aPair !== bPair)
        return bPair - aPair;
    if (newBlockId !== null) {
        const aNew = a.blockIds.includes(newBlockId) ? 1 : 0;
        const bNew = b.blockIds.includes(newBlockId) ? 1 : 0;
        if (aNew !== bNew)
            return bNew - aNew;
    }
    if (sameBase?.size) {
        const priority = (candidate) => Number(candidate.kind !== 'chi' && sameBase.has((0, CardTypes_1.cardKey)(candidate.cards[0])));
        const preferred = priority(b) - priority(a);
        if (preferred)
            return preferred;
    }
    const aOrders = maxMin(a.enterOrders);
    const bOrders = maxMin(b.enterOrders);
    if (aOrders[0] !== bOrders[0])
        return bOrders[0] - aOrders[0];
    if (aOrders[1] !== bOrders[1])
        return bOrders[1] - aOrders[1];
    const aIndices = slotIndices(a.bufferIndices);
    const bIndices = slotIndices(b.bufferIndices);
    if (aIndices[0] !== bIndices[0])
        return aIndices[0] - bIndices[0];
    if (aIndices[1] !== bIndices[1])
        return aIndices[1] - bIndices[1];
    return compareIdTuples(a.blockIds, b.blockIds);
}
/** 使用同一枚举器与比较器选唯一候选；newBlockId=null 表示稳定扫描。 */
function chooseCandidate(position, newBlockId, sameBase) {
    const candidates = Array.from(enumerateCandidates(position));
    if (candidates.length === 0)
        return null;
    candidates.sort((a, b) => compareCandidates(a, b, newBlockId, sameBase));
    return candidates[0];
}

},
"Game/Domain/EndgamePlanner":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.settleUltimate = settleUltimate;
exports.simulateEndgameMove = simulateEndgameMove;
exports.verifyClearingRoute = verifyClearingRoute;
exports.findClearingRoute = findClearingRoute;
exports.proveClearingRoute = proveClearingRoute;
exports.planResidualRepair = planResidualRepair;
exports.planEndgame = planEndgame;
exports.findGroupClearingRoute = findGroupClearingRoute;
const CardTypes_1 = require("./CardTypes");
const GameState_1 = require("./GameState");
const CombinationResolver_1 = require("./CombinationResolver");
const HandResolver_1 = require("./HandResolver");
const UltimateResolver_1 = require("./UltimateResolver");
const TerminalRules_1 = require("./TerminalRules");
const TailRepartition_1 = require("./TailRepartition");
function settleUltimate(position, targets, cleanup) {
    const erased = new Set(targets.flatMap(t => t.blocks.map(b => b.definition.id)).concat(cleanup.map(c => c.blockId)));
    const blocks = position.blocks.map(b => erased.has(b.definition.id)
        ? { ...b, location: 'removed', enterOrder: null }
        : b.location === 'meld' || b.location === 'pair' ? { ...b, location: 'removed' } : b);
    const bufferIds = position.bufferIds.filter(id => !erased.has(id));
    const byId = new Map(blocks.map(b => [b.definition.id, b]));
    return { ...position, blocks, bufferIds, melds: [], logicalLocks: [],
        groups: position.groups.map(g => (0, GameState_1.deriveGroupState)(g, byId)),
        phase: !bufferIds.length && blocks.every(b => b.location !== 'board') ? 'Won' : 'Collecting' };
}
/** 搜索与真实结算共用配方、容量、大招、收尾函数；不调用规划器自身。 */
function simulateEndgameMove(position, id, record) {
    if (!(0, TerminalRules_1.canVirtualInsert)(position, id).legal)
        return null;
    const order = Math.max(0, ...position.blocks.map(b => b.enterOrder ?? 0)) + 1;
    let next = { ...position, bufferIds: position.bufferIds.concat(id),
        blocks: position.blocks.map(b => b.definition.id === id ? { ...b, location: 'buffer', enterOrder: order } : b) };
    const byId = new Map(next.blocks.map(b => [b.definition.id, b]));
    next = { ...next, groups: next.groups.map(g => (0, GameState_1.deriveGroupState)(g, byId)) };
    return settleForSearch(next, id, record);
}
function settleForSearch(position, newest, record) {
    let next = position;
    while (next.phase !== 'Won' && next.phase !== 'Lost') {
        const candidate = (0, CombinationResolver_1.chooseCandidate)(next, newest);
        newest = null;
        if (!candidate)
            break;
        record?.(candidate.blockIds);
        const step = (0, HandResolver_1.applyCombination)(next, candidate);
        if (step.winningHand)
            record?.(step.winningHand.pair.blockIds);
        next = step.next;
        if (step.winningHand) {
            next = settleUltimate(next, (0, UltimateResolver_1.selectUltimateTargets)(next, (0, UltimateResolver_1.calculateFan)(step.winningHand).power), (0, HandResolver_1.selectPairCleanupTargets)(next, step.winningHand.pair));
        }
    }
    const terminal = (0, TerminalRules_1.evaluateTerminal)(next, false).terminal;
    if (terminal?.outcome === 'Won')
        return settleUltimate(next, [], []);
    if (terminal?.outcome === 'Lost')
        return { ...next, phase: 'Lost' };
    return next;
}
/** 独立重放证明：必须逐步合法且最终桌面和底槽同时清空。 */
function verifyClearingRoute(position, route) {
    let current = position;
    for (const id of route) {
        if (current.phase === 'Won')
            return true;
        const next = simulateEndgameMove(current, id);
        if (!next || next.phase === 'Lost')
            return false;
        current = next;
    }
    return current.phase === 'Won';
}
function findClearingRoute(position, budget) {
    const visited = new Set();
    const search = (p) => {
        if (p.phase === 'Won')
            return [];
        if (p.phase === 'Lost' || budget.remaining <= 0)
            return null;
        // 顺序包含于bufferIds，历史enterOrder的绝对值不影响后续比较；副牌花色影响大招，必须入键。
        const key = p.blocks.filter(b => b.location === 'board').map(b => b.definition.id).join(',') + '|' + p.bufferIds.join(',') + '|' + JSON.stringify(p.melds);
        if (visited.has(key))
            return null;
        visited.add(key);
        budget.remaining--;
        budget.visited++;
        const moves = p.blocks.filter(b => b.location === 'board').map(b => {
            const next = simulateEndgameMove(p, b.definition.id);
            return { id: b.definition.id, next };
        }).filter((m) => m.next !== null && m.next.phase !== 'Lost');
        // 先尝试实际消牌，减少微信端搜索分支；同分按BlockID，确保回放确定。
        const remaining = (p) => p.blocks.filter(b => b.location === 'board' || b.location === 'buffer').length;
        const imbalance = (p) => { const live = p.blocks.filter(b => b.location === 'board' || b.location === 'buffer'); const singles = live.filter(b => b.definition.cards.length === 1).length; return Math.max(0, singles - (live.length - singles) - (p.phase === 'Tenpai' ? 2 : 0)); };
        moves.sort((a, b) => imbalance(a.next) - imbalance(b.next) || remaining(a.next) - remaining(b.next) || a.next.bufferIds.length - b.next.bufferIds.length || a.id.localeCompare(b.id));
        for (const move of moves) {
            const rest = search(move.next);
            if (rest)
                return [move.id, ...rest];
        }
        return null;
    };
    return search(settleForSearch(position, null));
}
const REPAIR_BUDGET = 512;
function remainingBlocks(position) {
    return position.blocks.filter(b => b.location === 'board' || b.location === 'buffer');
}
function proveClearingRoute(position, budget) {
    const grouped = findGroupClearingRoute(position);
    if (grouped)
        return grouped;
    if (remainingBlocks(position).length > 24)
        return findGuidedRoute(position, budget);
    return findClearingRoute(position, budget);
}
/** 大牌量先按当前槽内配方、原组和高度试取牌。排序只影响搜索，所有步骤仍走真实规则。 */
function findGuidedRoute(position, budget) {
    let probes = budget.remaining * 3;
    const seen = new Set();
    const search = (state) => {
        if (state.phase === 'Won')
            return [];
        if (state.phase === 'Lost' || budget.remaining <= 0 || probes <= 0)
            return null;
        const board = state.blocks.filter(b => b.location === 'board');
        const byId = new Map(state.blocks.map(b => [b.definition.id, b]));
        const key = board.map(b => b.definition.id).join(',') + '|' + state.bufferIds.join(',') + '|' + JSON.stringify(state.melds);
        if (seen.has(key))
            return null;
        seen.add(key);
        budget.remaining--;
        budget.visited++;
        const buffer = state.bufferIds.map(id => byId.get(id).definition);
        const intact = new Set(state.groups.filter(g => g.integrity === 'intact').map(g => g.definition.id));
        const choices = board.map(b => {
            const def = b.definition;
            const last = buffer.length - 1;
            const eye = state.phase === 'Tenpai' && (def.kind === 'identicalPair'
                || def.kind === 'single' && buffer.some(other => other.kind === 'single' && (0, CardTypes_1.cardsEqual)(other.cards[0], def.cards[0])));
            const meld = buffer.some((other, i) => {
                if (def.kind === 'identicalPair' && other.kind === 'identicalPair')
                    return (0, CardTypes_1.cardsEqual)(def.cards[0], other.cards[0]);
                const match = def.kind === 'single' ? (0, CombinationResolver_1.matchSingleWithPair)(def.cards[0], other.cards)
                    : other.kind === 'single' ? (0, CombinationResolver_1.matchSingleWithPair)(other.cards[0], def.cards) : null;
                return match?.kind === 'peng' || match?.kind === 'chi' && i === last;
            });
            return { block: b, priority: eye ? 3 : meld ? 2 : intact.has(def.groupId) ? 1 : 0 };
        }).sort((a, b) => b.priority - a.priority
            || (b.block.placement.pile?.depth ?? 0) - (a.block.placement.pile?.depth ?? 0));
        let tried = 0;
        for (const { block } of choices) {
            if (tried >= 4 || probes-- <= 0 || budget.remaining <= 0)
                break;
            const id = block.definition.id;
            const next = simulateEndgameMove(state, id);
            if (!next || next.phase === 'Lost')
                continue;
            tried++;
            const tail = search(next);
            if (tail)
                return [id, ...tail];
        }
        return null;
    };
    return search(position);
}
/** 每个候选只改变一张实体牌。只有完整手动路线验证成功才返回新状态。 */
function proveSingleFace(position, budget) {
    for (const change of (0, TailRepartition_1.rankSingleFaceRepairs)(position).slice(0, 24)) {
        if (budget.remaining <= 0)
            break;
        const next = (0, TailRepartition_1.applySingleFaceRepair)(position, change);
        const attempt = { remaining: Math.min(40, budget.remaining), visited: 0 };
        const route = proveClearingRoute(next, attempt);
        budget.visited += attempt.visited;
        budget.remaining -= attempt.visited;
        if (route)
            return { next, changes: [change], route, visited: budget.visited };
    }
    return null;
}
/** 普通残局也只准原位修一张。调用方在临近清桌或没有行动时才运行。 */
function planResidualRepair(position) {
    if (!remainingBlocks(position).length)
        return null;
    const original = { remaining: 96, visited: 0 };
    if (proveClearingRoute(position, original))
        return null;
    return proveSingleFace(position, { remaining: REPAIR_BUDGET - original.visited, visited: original.visited });
}
function planEndgame(position, targets, cleanup, allowFewerTargets) {
    const candidates = [];
    let visited = 0;
    for (let count = targets.length; count >= (allowFewerTargets ? 0 : targets.length); count--) {
        const selected = targets.slice(0, count);
        const next = settleUltimate(position, selected, cleanup);
        candidates.push({ targets: selected, next });
        const size = remainingBlocks(next).length;
        const budget = { remaining: size <= 24 ? 128 : count === targets.length ? size + 48 : 0, visited: 0 };
        const route = proveClearingRoute(next, budget);
        visited += budget.visited;
        if (route)
            return { next, targets: selected, cleanup, changes: [], route, visited, retained: [] };
    }
    // 先尝试少清完整目标组保住原牌。原位方案都未得到证明才尝试单张修复。
    const budget = { remaining: REPAIR_BUDGET, visited };
    for (const candidate of candidates) {
        const repair = proveSingleFace(candidate.next, budget);
        if (repair)
            return { ...repair, targets: candidate.targets, cleanup, retained: [] };
    }
    return null;
}
/** 中文注释：先验证完整组的实际顺序路线；组只提供尝试顺序，配方/遮挡/胜负仍由真实规则判定。 */
function findGroupClearingRoute(position) {
    let p = position;
    const route = [];
    const byId = new Map(position.blocks.map(b => [b.definition.id, b]));
    const depth = (g) => Math.max(...g.definition.blockIds.map(id => byId.get(id)?.placement.pile?.depth ?? 0));
    const ordered = position.groups.slice().sort((a, b) => {
        return depth(b) - depth(a) || a.definition.id.localeCompare(b.definition.id);
    }).flatMap(g => Array.from(g.definition.blockIds));
    for (const id of ordered) {
        if (p.phase === 'Won')
            return route;
        if (!p.blocks.some(b => b.definition.id === id && b.location === 'board'))
            continue;
        const next = simulateEndgameMove(p, id);
        if (!next)
            return null;
        p = next;
        route.push(id);
    }
    return p.phase === 'Won' ? route : null;
}

},
"Game/Domain/EnergyPolicy":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ENERGY_POLICY = void 0;
/** 普通关复活与擂台共用同一体力钱包和恢复规则。 */
exports.ENERGY_POLICY = Object.freeze({ max: 6, recoveryMs: 6 * 60 * 1000 });

},
"Game/Domain/GameState":function(module,exports,require){
"use strict";
/**
 * 纯规则状态类型与不变量。
 * 仅属于 Domain：不依赖 cc、wx、Framework、Application、随机或存储。
 * 类型与 MVP_V2_CONTRACTS.md §4.1/§4.2 对齐；本文件不创建 GameSession 或事件系统。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FAN_RULES = void 0;
exports.deriveGroupState = deriveGroupState;
exports.meldCardsMatch = meldCardsMatch;
exports.assertPositionInvariants = assertPositionInvariants;
exports.bufferCapacityOf = bufferCapacityOf;
const CardTypes_1 = require("./CardTypes");
const BlockTypes_1 = require("./BlockTypes");
const CombinationResolver_1 = require("./CombinationResolver");
const TerminalRules_1 = require("./TerminalRules");
/** 已批准 V2.9：显示名与固定威力共用一份表；同次胡牌不叠加。 */
exports.FAN_RULES = {
    sigang: { label: '四杠', power: 5 },
    qingpeng: { label: '清碰', power: 5 },
    qingyise: { label: '清一色', power: 5 },
    quandaiyao: { label: '全带幺', power: 3 },
    yitiaolong: { label: '一条龙', power: 3 },
    pengpenghu: { label: '碰碰胡', power: 2 },
    duanyaojiu: { label: '断幺九', power: 2 },
    pinghu: { label: '平胡', power: 1 },
};
const PHASES = ['Collecting', 'Tenpai', 'Won', 'Lost'];
const LOCATIONS = ['board', 'buffer', 'meld', 'pair', 'removed'];
const INTEGRITIES = ['intact', 'broken', 'removed'];
const MELD_KINDS = ['chi', 'peng', 'kong'];
/** 固定关 888 的稳定库存；只含结构性 ID/数量，不复制牌池或布局。 */
const FIXED_BLOCK_IDS = Array.from({ length: 32 }, (_, index) => 'B' + String(index + 1).padStart(2, '0'));
const FIXED_GROUP_IDS = Array.from({ length: 16 }, (_, index) => 'G' + String(index + 1).padStart(2, '0'));
const FIXED_BLOCK_COUNT = 32;
const FIXED_GROUP_COUNT = 16;
const FIXED_TILE_COUNT = 48;
const MAX_COPIES_PER_FACE = 4;
function invariantFailure(message) {
    throw new Error('RulesPosition invariant violated: ' + message);
}
function cardKey(card) {
    return card.suit + ':' + card.rank;
}
function sortedCardKeys(cards) {
    return cards.map(cardKey).sort();
}
/** 由两块实际位置派生组状态；Domain 内部辅助，不属于 §4.2 对 Application 的公共契约。 */
function deriveGroupState(group, blockById) {
    let onBoard = 0;
    for (const blockId of group.definition.blockIds) {
        const block = blockById.get(blockId);
        if (!block) {
            throw new Error(`deriveGroupState: group ${group.definition.id} references missing block ${blockId}`);
        }
        if (block.location === 'board')
            onBoard++;
    }
    if (onBoard === 2) {
        if (group.everBroken && !group.reassembled) {
            throw new Error(`deriveGroupState: group ${group.definition.id} is intact but marked everBroken`);
        }
        return group.reassembled ? { ...group, integrity: 'broken', everBroken: true } : { definition: group.definition, integrity: 'intact', everBroken: false };
    }
    if (onBoard === 0) {
        let everBroken = group.everBroken;
        for (const blockId of group.definition.blockIds) {
            const block = blockById.get(blockId);
            if (block && block.enterOrder !== null)
                everBroken = true;
        }
        return { ...group, integrity: 'removed', everBroken };
    }
    return { ...group, integrity: 'broken', everBroken: true };
}
function validateBlockDefinition(block, path) {
    if (!block || typeof block !== 'object')
        invariantFailure(`${path} must be an object`);
    if (block.retired !== undefined && typeof block.retired !== 'boolean')
        invariantFailure(`${path}.retired must be boolean`);
    const definition = block.definition;
    if (!definition || typeof definition !== 'object')
        invariantFailure(`${path}.definition must be an object`);
    const placement = block.placement;
    if (!placement || typeof placement !== 'object')
        invariantFailure(`${path}.placement must be an object`);
    if (!(0, BlockTypes_1.isBlockId)(definition.id))
        invariantFailure(`${path}.definition.id must match /^B\\d{2}$/`);
    if (!(0, BlockTypes_1.isGroupId)(definition.groupId))
        invariantFailure(`${path}.definition.groupId must match /^G\\d{2}$/`);
    if (!Array.isArray(definition.cards))
        invariantFailure(`${path}.definition.cards must be an array`);
    for (const card of definition.cards) {
        if (!(0, CardTypes_1.isCard)(card))
            invariantFailure(`${path}.definition.cards contains an invalid card`);
    }
    if (definition.kind === 'single') {
        if (definition.cards.length !== 1)
            invariantFailure(`${path} single block must have exactly one card`);
    }
    else if (definition.kind === 'identicalPair') {
        if (definition.cards.length !== 2 || !(0, CardTypes_1.cardsEqual)(definition.cards[0], definition.cards[1])) {
            invariantFailure(`${path} identicalPair must have two identical cards`);
        }
    }
    else if (definition.kind === 'sequencePair' || definition.kind === 'gapPair') {
        if (definition.cards.length !== 2)
            invariantFailure(`${path} sequencePair must have two cards`);
        if (definition.cards[0].suit !== definition.cards[1].suit) {
            invariantFailure(`${path} sequencePair must use one suit`);
        }
        if (definition.cards[0].rank + (definition.kind === 'gapPair' ? 2 : 1) !== definition.cards[1].rank) {
            invariantFailure(`${path} sequencePair must be ascending consecutive ranks`);
        }
    }
    else {
        invariantFailure(`${path} has unknown block kind`);
    }
    if (block.placement.blockId !== definition.id) {
        invariantFailure(`${path}.placement.blockId must equal the block definition id`);
    }
    if (!Number.isInteger(block.placement.layer) || block.placement.layer < 1 || block.placement.layer > 16) {
        invariantFailure(`${path}.placement.layer must be 1, 2 or 3`);
    }
    if (!Array.isArray(block.placement.blockedBy)) {
        invariantFailure(`${path}.placement.blockedBy must be an array`);
    }
}
function validateMeld(meld, index, blockById, meldIds, usedBlockIds) {
    const path = `melds[${index}]`;
    if (!meld || typeof meld !== 'object')
        invariantFailure(`${path} must be an object`);
    if (typeof meld.meldId !== 'string' || meld.meldId.length === 0) {
        invariantFailure(`${path}.meldId must be a non-empty string`);
    }
    if (meldIds.has(meld.meldId))
        invariantFailure(`${path}.meldId is duplicated`);
    meldIds.add(meld.meldId);
    if (!MELD_KINDS.includes(meld.kind))
        invariantFailure(`${path}.kind is invalid`);
    if (!Array.isArray(meld.blockIds) || meld.blockIds.length !== 2 || meld.blockIds[0] === meld.blockIds[1]) {
        invariantFailure(`${path}.blockIds must contain two distinct ids`);
    }
    for (const blockId of meld.blockIds) {
        if (typeof blockId !== 'string' || blockId.length === 0) {
            invariantFailure(`${path}.blockIds must contain non-empty string ids`);
        }
    }
    if (!Array.isArray(meld.cards))
        invariantFailure(`${path}.cards must be an array`);
    for (const card of meld.cards) {
        if (!(0, CardTypes_1.isCard)(card))
            invariantFailure(`${path}.cards contains an invalid card`);
    }
    if (!meldCardsMatch(meld.kind, meld.cards)) {
        invariantFailure(`${path} card faces do not form a legal ${meld.kind}`);
    }
    const expectedCards = [];
    for (const blockId of meld.blockIds) {
        if (usedBlockIds.has(blockId))
            invariantFailure(`${path} reuses block ${blockId} in another meld`);
        usedBlockIds.add(blockId);
        const block = blockById.get(blockId);
        if (!block)
            invariantFailure(`${path} references missing block ${blockId}`);
        if (block.location !== 'meld')
            invariantFailure(`${path} block ${blockId} is not located in a meld`);
        for (const card of block.definition.cards)
            expectedCards.push(card);
    }
    if (sortedCardKeys(expectedCards).join('|') !== sortedCardKeys(meld.cards).join('|')) {
        invariantFailure(`${path}.cards must exactly match the two block card faces`);
    }
}
/** 副牌类型与牌面的权威校验；Domain 内部复用，不复制 Application 类型。 */
function meldCardsMatch(kind, cards) {
    if (!Array.isArray(cards))
        return false;
    for (const card of cards) {
        if (!(0, CardTypes_1.isCard)(card))
            return false;
    }
    if (kind === 'kong') {
        return cards.length === 4 && cards.every(card => (0, CardTypes_1.cardsEqual)(card, cards[0]));
    }
    if (kind === 'peng') {
        return cards.length === 3 && cards.every(card => (0, CardTypes_1.cardsEqual)(card, cards[0]));
    }
    if (kind === 'chi') {
        if (cards.length !== 3)
            return false;
        const suit = cards[0].suit;
        if (!cards.every(card => card.suit === suit))
            return false;
        const ranks = cards.map(card => card.rank).sort((a, b) => a - b);
        return ranks[0] + 1 === ranks[1] && ranks[1] + 1 === ranks[2];
    }
    return false;
}
/**
 * 固定关 888 的稳定提交点检查。
 * 除结构/去向/终局一致性外，还检查完整库存、双向组成员关系与未结算组合。
 * 非法状态抛出清晰错误，不自动修正。中间模拟或未完成稳定扫描的状态不得调用本函数。
 */
function assertPositionInvariants(position) {
    if (!position || typeof position !== 'object')
        invariantFailure('position must be an object');
    if (!PHASES.includes(position.phase))
        invariantFailure('phase is invalid');
    if (!Array.isArray(position.blocks))
        invariantFailure('blocks must be an array');
    if (!Array.isArray(position.groups))
        invariantFailure('groups must be an array');
    if (!Array.isArray(position.bufferIds))
        invariantFailure('bufferIds must be an array');
    if (!Array.isArray(position.melds))
        invariantFailure('melds must be an array');
    if (!Array.isArray(position.logicalLocks))
        invariantFailure('logicalLocks must be an array');
    if (position.melds.length > 4)
        invariantFailure('melds must not exceed four');
    const blockById = new Map();
    const usedEnterOrders = new Map();
    for (let index = 0; index < position.blocks.length; index++) {
        const block = position.blocks[index];
        const path = `blocks[${index}]`;
        validateBlockDefinition(block, path);
        if (blockById.has(block.definition.id)) {
            invariantFailure(`${path} duplicates BlockID ${block.definition.id}`);
        }
        blockById.set(block.definition.id, block);
        if (!LOCATIONS.includes(block.location))
            invariantFailure(`${path}.location is invalid`);
        if (block.enterOrder !== null &&
            (typeof block.enterOrder !== 'number' || !Number.isInteger(block.enterOrder) || block.enterOrder < 0)) {
            invariantFailure(`${path}.enterOrder must be null or a non-negative integer`);
        }
        if (block.enterOrder !== null) {
            const previous = usedEnterOrders.get(block.enterOrder);
            if (previous !== undefined) {
                invariantFailure(`${path} reuses enterOrder ${block.enterOrder} from ${previous}`);
            }
            usedEnterOrders.set(block.enterOrder, block.definition.id);
        }
        if (block.location === 'board' && block.enterOrder !== null) {
            invariantFailure(`${path} is on board but already has an enterOrder`);
        }
        if ((block.location === 'buffer' || block.location === 'meld' || block.location === 'pair') &&
            block.enterOrder === null) {
            invariantFailure(`${path} is off board but missing enterOrder`);
        }
    }
    const groupById = new Map();
    for (let index = 0; index < position.groups.length; index++) {
        const group = position.groups[index];
        const path = `groups[${index}]`;
        if (!group || typeof group !== 'object')
            invariantFailure(`${path} must be an object`);
        if (!group.definition || typeof group.definition !== 'object') {
            invariantFailure(`${path}.definition must be an object`);
        }
        if (!(0, BlockTypes_1.isGroupId)(group.definition.id))
            invariantFailure(`${path}.definition.id must match /^G\\d{2}$/`);
        if (groupById.has(group.definition.id)) {
            invariantFailure(`${path} duplicates GroupID ${group.definition.id}`);
        }
        groupById.set(group.definition.id, group);
        if (!Array.isArray(group.definition.blockIds) || group.definition.blockIds.length !== 2 ||
            group.definition.blockIds[0] === group.definition.blockIds[1]) {
            invariantFailure(`${path}.definition.blockIds must contain two distinct ids`);
        }
        for (const blockId of group.definition.blockIds) {
            const block = blockById.get(blockId);
            if (!block)
                invariantFailure(`${path} references missing block ${blockId}`);
            if (block.definition.groupId !== group.definition.id) {
                invariantFailure(`${path} references block ${blockId} owned by group ${block.definition.groupId}`);
            }
        }
        const firstBlock = blockById.get(group.definition.blockIds[0]);
        const secondBlock = blockById.get(group.definition.blockIds[1]);
        if (firstBlock && secondBlock && firstBlock.placement.layer !== secondBlock.placement.layer) {
            invariantFailure(`${path} blocks must share the same layer`);
        }
        if (!INTEGRITIES.includes(group.integrity))
            invariantFailure(`${path}.integrity is invalid`);
        if (typeof group.everBroken !== 'boolean')
            invariantFailure(`${path}.everBroken must be boolean`);
        let onBoard = 0;
        for (const blockId of group.definition.blockIds) {
            const block = blockById.get(blockId);
            if (block && block.location === 'board')
                onBoard++;
        }
        if (onBoard === 2 && group.everBroken && !group.reassembled) {
            invariantFailure(`${path} is intact but marked everBroken`);
        }
        const derived = deriveGroupState(group, blockById);
        if (group.integrity !== derived.integrity) {
            invariantFailure(`${path}.integrity is ${group.integrity}, expected ${derived.integrity}`);
        }
        if (group.everBroken !== derived.everBroken) {
            invariantFailure(`${path}.everBroken is ${String(group.everBroken)}, expected ${String(derived.everBroken)}`);
        }
    }
    for (let index = 0; index < position.blocks.length; index++) {
        const block = position.blocks[index];
        const declaredGroup = groupById.get(block.definition.groupId);
        if (!declaredGroup) {
            invariantFailure(`blocks[${index}] references missing group ${block.definition.groupId}`);
        }
        if (!declaredGroup.definition.blockIds.includes(block.definition.id)) {
            invariantFailure(`blocks[${index}] ${block.definition.id} is not a member of declared group ${block.definition.groupId}`);
        }
        const blockers = new Set();
        for (const blockerId of block.placement.blockedBy) {
            if (!(0, BlockTypes_1.isGroupId)(blockerId))
                invariantFailure(`blocks[${index}].placement.blockedBy contains an invalid id`);
            if (blockers.has(blockerId))
                invariantFailure(`blocks[${index}].placement.blockedBy repeats ${blockerId}`);
            if (!groupById.has(blockerId)) {
                invariantFailure(`blocks[${index}].placement.blockedBy references missing group ${blockerId}`);
            }
            blockers.add(blockerId);
        }
        if (block.placement.coveredBy !== undefined) {
            if (!Array.isArray(block.placement.coveredBy))
                invariantFailure(`blocks[${index}].placement.coveredBy must be an array`);
            const covers = new Set();
            for (const id of block.placement.coveredBy) {
                if (!(0, BlockTypes_1.isBlockId)(id) || !blockById.has(id) || id === block.definition.id || covers.has(id))
                    invariantFailure(`blocks[${index}].placement.coveredBy has invalid/duplicate reference`);
                covers.add(id);
            }
        }
    }
    if (position.blocks.some(b => b.placement.coveredBy !== undefined) && position.blocks.some(b => b.placement.coveredBy === undefined))
        invariantFailure('direct-cover positions cannot mix legacy group locks');
    if (position.blocks.length !== (position.inventory?.blockIds.length ?? FIXED_BLOCK_COUNT)) {
        invariantFailure(`fixed level must contain exactly ${FIXED_BLOCK_COUNT} blocks, found ${position.blocks.length}`);
    }
    if (position.groups.length !== (position.inventory?.groupIds.length ?? FIXED_GROUP_COUNT)) {
        invariantFailure(`fixed level must contain exactly ${FIXED_GROUP_COUNT} groups, found ${position.groups.length}`);
    }
    let totalTiles = 0;
    const faceCounts = new Map();
    for (const block of position.blocks) {
        if (block.retired) {
            if (block.location !== 'removed')
                invariantFailure('retired carrier must be removed');
            continue;
        }
        totalTiles += block.definition.cards.length;
        for (const card of block.definition.cards) {
            const key = cardKey(card);
            faceCounts.set(key, (faceCounts.get(key) ?? 0) + 1);
        }
    }
    if (totalTiles !== (position.inventory?.totalTiles ?? FIXED_TILE_COUNT)) {
        invariantFailure(`fixed level must conserve exactly ${FIXED_TILE_COUNT} tiles, found ${totalTiles}`);
    }
    for (const expected of position.inventory?.blockIds ?? FIXED_BLOCK_IDS) {
        if (!blockById.has(expected))
            invariantFailure(`fixed level is missing BlockID ${expected}`);
    }
    for (const actual of blockById.keys()) {
        if (!(position.inventory?.blockIds ?? FIXED_BLOCK_IDS).includes(actual))
            invariantFailure(`fixed level contains unexpected BlockID ${actual}`);
    }
    for (const expected of position.inventory?.groupIds ?? FIXED_GROUP_IDS) {
        if (!groupById.has(expected))
            invariantFailure(`fixed level is missing GroupID ${expected}`);
    }
    for (const actual of groupById.keys()) {
        if (!(position.inventory?.groupIds ?? FIXED_GROUP_IDS).includes(actual))
            invariantFailure(`fixed level contains unexpected GroupID ${actual}`);
    }
    for (const [face, count] of faceCounts) {
        if (count > (position.inventory?.maxCopies ?? MAX_COPIES_PER_FACE)) {
            invariantFailure(`tile face ${face} appears ${count} times, exceeding four`);
        }
    }
    let occupiedSlots = 0;
    let previousEnterOrder = -1;
    const bufferedIds = new Set();
    for (let index = 0; index < position.bufferIds.length; index++) {
        const blockId = position.bufferIds[index];
        if (bufferedIds.has(blockId))
            invariantFailure(`bufferIds[${index}] duplicates ${blockId}`);
        bufferedIds.add(blockId);
        const block = blockById.get(blockId);
        if (!block)
            invariantFailure(`bufferIds[${index}] references missing block ${blockId}`);
        if (block.location !== 'buffer')
            invariantFailure(`bufferIds[${index}] block ${blockId} is not located in buffer`);
        if (block.enterOrder === null || block.enterOrder <= previousEnterOrder) {
            invariantFailure(`bufferIds[${index}] must follow ascending enterOrder`);
        }
        previousEnterOrder = block.enterOrder;
        occupiedSlots += block.definition.cards.length;
    }
    const capacity = bufferCapacityOf(position);
    if (![6, 7, 8].includes(capacity))
        invariantFailure('buffer capacity must be six, seven or eight');
    if (position.bufferIds.length > capacity)
        invariantFailure('buffer has more blocks than unlocked slots');
    if (occupiedSlots > capacity)
        invariantFailure(`stable buffer occupies ${occupiedSlots} slots, exceeding ${capacity}`);
    for (const block of position.blocks) {
        if (block.location === 'buffer' && !bufferedIds.has(block.definition.id)) {
            invariantFailure(`block ${block.definition.id} is in buffer but missing from bufferIds`);
        }
    }
    const meldIds = new Set();
    const meldBlockIds = new Set();
    for (let index = 0; index < position.melds.length; index++) {
        validateMeld(position.melds[index], index, blockById, meldIds, meldBlockIds);
    }
    for (const block of position.blocks) {
        if (block.location === 'meld' && !meldBlockIds.has(block.definition.id)) {
            invariantFailure(`block ${block.definition.id} is located in meld but not referenced by any meld`);
        }
    }
    const pairBlocks = [];
    for (const block of position.blocks) {
        if (block.location === 'pair')
            pairBlocks.push(block);
    }
    if (pairBlocks.length !== 0 && pairBlocks.length !== 1 && pairBlocks.length !== 2) {
        invariantFailure('pair location must contain zero, one, or two blocks');
    }
    if (pairBlocks.length === 1) {
        const only = pairBlocks[0];
        if (only.definition.kind !== 'identicalPair' || only.definition.cards.length !== 2) {
            invariantFailure('single-block pair must be an identicalPair with two cards');
        }
        if (!(0, CardTypes_1.cardsEqual)(only.definition.cards[0], only.definition.cards[1])) {
            invariantFailure('single-block pair must contain two identical cards');
        }
    }
    if (pairBlocks.length === 2) {
        const first = pairBlocks[0];
        const second = pairBlocks[1];
        if (first.definition.kind !== 'single' || second.definition.kind !== 'single') {
            invariantFailure('two-block pair must both be single blocks');
        }
        if (!(0, CardTypes_1.cardsEqual)(first.definition.cards[0], second.definition.cards[0])) {
            invariantFailure('two-block pair must have the same card face');
        }
    }
    if ((position.phase === 'Collecting' || position.phase === 'Lost') && pairBlocks.length !== 0) {
        invariantFailure(`phase ${position.phase} must not contain pair blocks`);
    }
    if (pairBlocks.length !== 0 && position.melds.length !== 4) {
        invariantFailure('pair blocks require exactly four melds');
    }
    const lockIds = new Set();
    for (const blockId of position.logicalLocks) {
        if (lockIds.has(blockId))
            invariantFailure(`logicalLocks duplicates ${blockId}`);
        lockIds.add(blockId);
        if (!blockById.has(blockId))
            invariantFailure(`logicalLocks references missing block ${blockId}`);
    }
    if ((position.phase === 'Won' || position.phase === 'Lost') && position.logicalLocks.length !== 0) {
        invariantFailure(`terminal phase ${position.phase} must not keep logical locks`);
    }
    if (position.phase === 'Collecting' && position.melds.length >= 4) {
        invariantFailure('Collecting phase must have fewer than four melds');
    }
    if (position.phase === 'Tenpai' && position.melds.length !== 4) {
        invariantFailure('Tenpai phase must have exactly four melds');
    }
    // 用非终局 phase 复算候选与终局，避免 Lost/Won 自我确认，并拒绝未稳定扫描的中间态。
    const probe = {
        ...position,
        phase: position.melds.length === 4 ? 'Tenpai' : 'Collecting',
        blocks: position.blocks,
        groups: position.groups,
        bufferIds: position.bufferIds,
        melds: position.melds,
        logicalLocks: position.logicalLocks,
    };
    if ((0, CombinationResolver_1.enumerateCandidates)(probe).length !== 0) {
        invariantFailure('stable position still contains an unresolved combination');
    }
    const terminal = (0, TerminalRules_1.evaluateTerminal)(probe, false).terminal;
    if (position.phase === 'Won' && terminal?.outcome !== 'Won') {
        invariantFailure('Won phase does not satisfy the board-and-buffer-cleared terminal condition');
    }
    if (position.phase === 'Lost' && terminal?.outcome !== 'Lost') {
        invariantFailure('Lost phase does not satisfy the full-buffer-stable terminal condition');
    }
    if ((position.phase === 'Collecting' || position.phase === 'Tenpai') && terminal !== null) {
        invariantFailure(`terminal outcome ${terminal.outcome} is reached while phase is ${position.phase}`);
    }
}
function bufferCapacityOf(position) { return position.bufferCapacity ?? 7; }

},
"Game/Domain/HandResolver":function(module,exports,require){
"use strict";
/**
 * 单次配方结算步骤：进入计番区、听牌转态、既有将牌瞬胡、听牌就地抵消。
 * 不实现 GameSession、事件发布、大招清除或完整事务提交。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyCombination = applyCombination;
exports.selectPairCleanupTargets = selectPairCleanupTargets;
const CardTypes_1 = require("./CardTypes");
const CombinationResolver_1 = require("./CombinationResolver");
const GameState_1 = require("./GameState");
function copyCard(card) {
    return { suit: card.suit, rank: card.rank };
}
function candidateIds(candidate) {
    return Array.from(candidate.blockIds);
}
function candidateIndices(candidate) {
    return Array.from(candidate.bufferIndices);
}
function candidateOrders(candidate) {
    return Array.from(candidate.enterOrders);
}
function sameCandidate(a, b) {
    if (a.kind !== b.kind)
        return false;
    if (a.kind === 'pair' && b.kind === 'pair' && a.pairKind !== b.pairKind)
        return false;
    const aIds = candidateIds(a);
    const bIds = candidateIds(b);
    if (aIds.length !== bIds.length)
        return false;
    for (let index = 0; index < aIds.length; index++) {
        if (aIds[index] !== bIds[index])
            return false;
    }
    const aIndices = candidateIndices(a);
    const bIndices = candidateIndices(b);
    if (aIndices.length !== bIndices.length)
        return false;
    for (let index = 0; index < aIndices.length; index++) {
        if (aIndices[index] !== bIndices[index])
            return false;
    }
    const aOrders = candidateOrders(a);
    const bOrders = candidateOrders(b);
    if (aOrders.length !== bOrders.length)
        return false;
    for (let index = 0; index < aOrders.length; index++) {
        if (aOrders[index] !== bOrders[index])
            return false;
    }
    if (a.cards.length !== b.cards.length)
        return false;
    for (let index = 0; index < a.cards.length; index++) {
        if (!(0, CardTypes_1.cardsEqual)(a.cards[index], b.cards[index]))
            return false;
    }
    return true;
}
function copyMeld(meld) {
    return {
        meldId: meld.meldId,
        kind: meld.kind,
        blockIds: [meld.blockIds[0], meld.blockIds[1]],
        cards: Array.from(meld.cards, copyCard),
    };
}
function copyBlocks(blocks) {
    return blocks.map(block => ({
        ...block,
        definition: block.definition,
        placement: block.placement,
        location: block.location,
        enterOrder: block.enterOrder,
    }));
}
function withLocation(blocks, blockIds, location) {
    return blocks.map(block => blockIds.has(block.definition.id)
        ? {
            definition: block.definition,
            placement: block.placement,
            location,
            enterOrder: block.enterOrder,
        }
        : block);
}
function createMeld(candidate, meldsBefore) {
    if (candidate.kind === 'pair')
        throw new Error('createMeld: pair is not a meld');
    const kind = candidate.kind;
    return {
        meldId: 'M' + String(meldsBefore + 1).padStart(2, '0'),
        kind,
        blockIds: [candidate.blockIds[0], candidate.blockIds[1]],
        cards: Array.from(candidate.cards, copyCard),
    };
}
function createPairRecord(pair) {
    if (pair.kind !== 'pair')
        throw new Error('createPairRecord: candidate is not a pair');
    if (pair.cards.length !== 2)
        throw new Error('createPairRecord: pair must contain two cards');
    if (pair.pairKind === 'doubleBlock') {
        return {
            pairKind: 'doubleBlock',
            blockIds: [pair.blockIds[0]],
            cards: [copyCard(pair.cards[0]), copyCard(pair.cards[1])],
        };
    }
    return {
        pairKind: 'twoSingles',
        blockIds: [pair.blockIds[0], pair.blockIds[1]],
        cards: [copyCard(pair.cards[0]), copyCard(pair.cards[1])],
    };
}
function createWinningHand(melds, pair) {
    if (melds.length !== 4)
        throw new Error('createWinningHand: expected exactly four melds');
    if (pair.kind !== 'pair' || pair.cards.length !== 2) {
        throw new Error('createWinningHand: pair candidate must contain two cards');
    }
    const copiedMelds = melds.map(copyMeld);
    return {
        melds: [copiedMelds[0], copiedMelds[1], copiedMelds[2], copiedMelds[3]],
        pair: createPairRecord(pair),
    };
}
function candidateShapeValid(candidate) {
    if (!candidate || typeof candidate !== 'object' ||
        !Array.isArray(candidate.blockIds) ||
        !Array.isArray(candidate.bufferIndices) ||
        !Array.isArray(candidate.enterOrders) ||
        !Array.isArray(candidate.cards)) {
        return false;
    }
    const expectedLength = candidate.kind === 'pair' && candidate.pairKind === 'doubleBlock' ? 1 : 2;
    if (candidate.blockIds.length !== expectedLength ||
        candidate.bufferIndices.length !== expectedLength ||
        candidate.enterOrders.length !== expectedLength) {
        return false;
    }
    if (candidate.kind === 'pair') {
        if (candidate.pairKind !== 'twoSingles' && candidate.pairKind !== 'doubleBlock')
            return false;
        return candidate.cards.length === 2;
    }
    if (candidate.kind !== 'chi' && candidate.kind !== 'peng' && candidate.kind !== 'kong')
        return false;
    return candidate.cards.length === (candidate.kind === 'kong' ? 4 : 3);
}
/** 执行一次合法组合；返回新状态，不修改传入 position 或关卡定义。 */
function applyCombination(position, candidate) {
    if (position.phase === 'Won' || position.phase === 'Lost') {
        throw new Error(`applyCombination: phase ${position.phase} does not accept combinations`);
    }
    if (position.phase === 'Tenpai' && position.melds.length !== 4) {
        throw new Error('applyCombination: Tenpai requires exactly four melds');
    }
    if (position.phase === 'Collecting' && position.melds.length >= 4) {
        throw new Error('applyCombination: Collecting cannot already have four melds');
    }
    if (!candidateShapeValid(candidate))
        throw new Error('applyCombination: malformed candidate');
    const legalCandidates = Array.from((0, CombinationResolver_1.enumerateCandidates)(position));
    const legal = legalCandidates.find(entry => sameCandidate(entry, candidate));
    if (!legal)
        throw new Error('applyCombination: candidate is not legal for the current position');
    if (position.phase === 'Tenpai' && legal.kind !== 'pair' &&
        legalCandidates.some(entry => entry.kind === 'pair')) {
        throw new Error('applyCombination: a pair must take priority in Tenpai');
    }
    const involved = new Set(candidateIds(legal));
    const isPair = legal.kind === 'pair';
    const counted = position.phase === 'Collecting' && !isPair;
    const destination = isPair ? 'pair' : counted ? 'meld' : 'removed';
    let blocks = withLocation(copyBlocks(position.blocks), involved, destination);
    let bufferIds = position.bufferIds.filter(blockId => !involved.has(blockId));
    const melds = position.melds.map(copyMeld);
    let phase = position.phase;
    let winningHand = null;
    if (counted) {
        melds.push(createMeld(legal, position.melds.length));
        if (melds.length > 4)
            throw new Error('applyCombination: melds would exceed four');
        if (melds.length === 4)
            phase = 'Tenpai';
    }
    if (isPair) {
        winningHand = createWinningHand(melds, legal);
    }
    else if (position.phase === 'Collecting' && melds.length === 4) {
        // 第四副进入计番区后立即检查底槽既有合法将牌；同一比较器选择最新候选。
        const tentative = {
            phase: 'Tenpai',
            blocks,
            groups: position.groups,
            bufferIds,
            melds,
            logicalLocks: position.logicalLocks,
        };
        const latestPair = (0, CombinationResolver_1.chooseCandidate)(tentative, null);
        if (latestPair !== null && latestPair.kind === 'pair') {
            const pairIds = new Set(candidateIds(latestPair));
            blocks = withLocation(blocks, pairIds, 'pair');
            bufferIds = bufferIds.filter(blockId => !pairIds.has(blockId));
            winningHand = createWinningHand(melds, latestPair);
        }
    }
    const boardEmpty = blocks.every(block => block.location !== 'board');
    if (boardEmpty && bufferIds.length === 0)
        phase = 'Won';
    const blockById = new Map();
    for (const block of blocks)
        blockById.set(block.definition.id, block);
    const groups = position.groups.map(group => (0, GameState_1.deriveGroupState)(group, blockById));
    const next = {
        ...position,
        phase,
        blocks,
        groups,
        bufferIds,
        melds,
        logicalLocks: phase === 'Won' ? [] : Array.from(position.logicalLocks),
    };
    return { next, combination: legal, counted, winningHand };
}
/**
 * 双块将的原始同组残块：只按真实 GroupID 找同组另一个 Block。
 * 仅 board/buffer 进入清单；meld/pair/removed 或其他组不处理。
 * 该函数不修改 position，不参与番型/目标/手牌计数。
 */
function selectPairCleanupTargets(position, pair) {
    if (pair.pairKind !== 'doubleBlock')
        return [];
    const pairBlockId = pair.blockIds[0];
    const pairBlock = position.blocks.find(block => block.definition.id === pairBlockId);
    if (!pairBlock || pairBlock.location !== 'pair')
        return [];
    if (pairBlock.definition.kind !== 'identicalPair')
        return [];
    const group = position.groups.find(entry => entry.definition.id === pairBlock.definition.groupId);
    if (!group || group.definition.blockIds.length !== 2)
        return [];
    const partnerId = group.definition.blockIds.find(blockId => blockId !== pairBlockId);
    if (!partnerId)
        return [];
    const partner = position.blocks.find(block => block.definition.id === partnerId);
    if (!partner)
        return [];
    if (partner.location !== 'board' && partner.location !== 'buffer')
        return [];
    return [{
            sourceGroupId: pairBlock.definition.groupId,
            blockId: partner.definition.id,
            previousLocation: partner.location,
            cards: Array.from(partner.definition.cards, copyCard),
        }];
}

},
"Game/Domain/LevelDefinition":function(module,exports,require){
"use strict";
/**
 * 固定关静态数据结构。
 * 坐标单位：设计像素；原点为 720×1280 画布左上角，X 向右、Y 向下；
 * 坐标表示 Block 显示框中心。当前输入以coveredBy为权威；blockedBy仅供历史组锁fixture。
 */
Object.defineProperty(exports, "__esModule", { value: true });

},
"Game/Domain/LevelValidator":function(module,exports,require){
"use strict";
/**
 * 固定关静态校验。
 * 只读取配置并返回全部问题，不修改配置、不抛业务异常、不依赖引擎。
 * 空数组是唯一有效结果；发现多个问题时逐条列出。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateLevel = validateLevel;
const CardTypes_1 = require("./CardTypes");
const BlockTypes_1 = require("./BlockTypes");
/** MVP_FINAL §7.2 的设计画布与显示框尺寸，仅用于越界检查。 */
const DESIGN_WIDTH = 720;
const DESIGN_HEIGHT = 1280;
const SINGLE_WIDTH = 64;
const DOUBLE_WIDTH = 132;
const BLOCK_HEIGHT = 88;
const EXPECTED_BLOCK_IDS = Array.from({ length: 32 }, (_, index) => 'B' + String(index + 1).padStart(2, '0'));
const EXPECTED_GROUP_IDS = Array.from({ length: 16 }, (_, index) => 'G' + String(index + 1).padStart(2, '0'));
const EXPECTED_INITIAL_SELECTABLE = EXPECTED_BLOCK_IDS.slice(0, 10);
function readCards(value) {
    if (!Array.isArray(value))
        return null;
    const cards = [];
    for (const card of value) {
        if (!(0, CardTypes_1.isCard)(card))
            return null;
        cards.push(card);
    }
    return cards;
}
function classifySingleWithPair(single, first, second) {
    if (single.suit !== first.suit || first.suit !== second.suit)
        return null;
    if (!(0, CardTypes_1.cardsEqual)(first, second)) {
        const ranks = [single.rank, first.rank, second.rank].sort((a, b) => a - b);
        return ranks[0] + 1 === ranks[1] && ranks[1] + 1 === ranks[2] ? 'chi' : null;
    }
    return (0, CardTypes_1.cardsEqual)(single, first) ? 'peng' : null;
}
/** 由两块真实牌面推导组类别；无法构成合法组时返回 null。 */
function classifyGroup(first, second) {
    const a = readCards(first.cards);
    const b = readCards(second.cards);
    if (a === null || b === null)
        return null;
    if (a.length === 1 && b.length === 2)
        return classifySingleWithPair(a[0], b[0], b[1]);
    if (a.length === 2 && b.length === 1)
        return classifySingleWithPair(b[0], a[0], a[1]);
    if (a.length === 2 && b.length === 2) {
        if (!(0, CardTypes_1.cardsEqual)(a[0], a[1]) || !(0, CardTypes_1.cardsEqual)(b[0], b[1]))
            return null;
        return (0, CardTypes_1.cardsEqual)(a[0], b[0]) ? 'kong' : null;
    }
    if (a.length === 1 && b.length === 1) {
        return (0, CardTypes_1.cardsEqual)(a[0], b[0]) ? 'pair' : null;
    }
    return null;
}
/** 返回 blocking 图中检测到的环（按块 ID 序列），用于诊断。 */
function findBlockingCycles(adjacency) {
    const state = new Map();
    const stack = [];
    const found = [];
    const seen = new Set();
    const visit = (id) => {
        const current = state.get(id) ?? 0;
        if (current === 1) {
            const start = stack.indexOf(id);
            const cycle = stack.slice(start);
            const key = Array.from(new Set(cycle)).sort().join(',');
            if (!seen.has(key)) {
                seen.add(key);
                found.push(cycle);
            }
            return;
        }
        if (current === 2)
            return;
        state.set(id, 1);
        stack.push(id);
        for (const next of adjacency.get(id) ?? [])
            visit(next);
        stack.pop();
        state.set(id, 2);
    };
    for (const id of Array.from(adjacency.keys()).sort()) {
        if ((state.get(id) ?? 0) === 0)
            visit(id);
    }
    return found;
}
/** 校验固定关；返回全部静态问题，不自动修复。 */
function validateLevel(level) {
    const issues = [];
    const add = (code, path, message) => {
        issues.push({ code, path, message });
    };
    if (level.id !== '888' && !/^level-[1-9]\d*$/.test(level.id)) {
        add('level-id', 'id', '固定关 ID 必须为 888。');
    }
    if (typeof level.contentVersion !== 'string' || level.contentVersion.length === 0) {
        add('level-content-version', 'contentVersion', 'contentVersion 必须是非空字符串。');
    }
    else if (level.id === '888' && !/^888-v\d+$/.test(level.contentVersion)) {
        add('level-content-version', 'contentVersion', '888 关 contentVersion 必须形如 888-v<正整数>。');
    }
    if (level.ensureSolvableAfterWin !== undefined && typeof level.ensureSolvableAfterWin !== 'boolean')
        add('level-repair-policy', 'ensureSolvableAfterWin', '残局校验开关必须为布尔值。');
    const blocks = Array.isArray(level.blocks) ? level.blocks : [];
    const groups = Array.isArray(level.groups) ? level.groups : [];
    if (level.concealedBlocks)
        for (const [id, pose] of Object.entries(level.concealedBlocks)) {
            if (!blocks.some(b => b.id === id) || (pose !== 'back' && pose !== 'edge'))
                add('concealed-block', 'concealedBlocks.' + id, '赌牌必须引用现有Block并使用back/edge。');
        }
    const placements = Array.isArray(level.placements) ? level.placements : [];
    if (!Array.isArray(level.blocks))
        add('level-blocks', 'blocks', 'blocks 必须是数组。');
    if (!Array.isArray(level.groups))
        add('level-groups', 'groups', 'groups 必须是数组。');
    if (!Array.isArray(level.placements))
        add('level-placements', 'placements', 'placements 必须是数组。');
    const blockById = new Map();
    const groupById = new Map();
    const cardCounts = new Map();
    let totalTileCount = 0;
    for (let index = 0; index < blocks.length; index++) {
        const block = blocks[index];
        const blockPath = `blocks[${index}]`;
        if (!(0, BlockTypes_1.isBlockId)(block.id)) {
            add('block-id-format', `${blockPath}.id`, 'BlockID 必须匹配 /^B\\d{2}$/。');
        }
        if (blockById.has(block.id)) {
            add('block-id-duplicate', `${blockPath}.id`, `BlockID ${block.id} 重复。`);
        }
        else {
            blockById.set(block.id, block);
        }
        if (!(0, BlockTypes_1.isGroupId)(block.groupId)) {
            add('block-group-format', `${blockPath}.groupId`, 'GroupID 必须匹配 /^G\\d{2}$/。');
        }
        const cards = Array.isArray(block.cards) ? block.cards : [];
        if (!Array.isArray(block.cards)) {
            add('block-cards', `${blockPath}.cards`, 'cards 必须是数组。');
        }
        totalTileCount += cards.length;
        for (let cardIndex = 0; cardIndex < cards.length; cardIndex++) {
            const card = cards[cardIndex];
            const cardPath = `${blockPath}.cards[${cardIndex}]`;
            if (typeof card !== 'object' || card === null) {
                add('card-shape', cardPath, '牌面必须是对象。');
                continue;
            }
            const candidate = card;
            if (!(0, CardTypes_1.isSuit)(candidate.suit)) {
                add('card-suit', `${cardPath}.suit`, '花色必须是 wan/tong/tiao。');
            }
            if (!(0, CardTypes_1.isRank)(candidate.rank)) {
                add('card-rank', `${cardPath}.rank`, '点数必须是 1～9 的整数。');
            }
            if ((0, CardTypes_1.isCard)(card)) {
                const key = card.suit + ':' + card.rank;
                cardCounts.set(key, (cardCounts.get(key) ?? 0) + 1);
            }
        }
        const kind = block.kind;
        if (kind !== 'single' && kind !== 'identicalPair' && kind !== 'sequencePair' && kind !== 'gapPair') {
            add('block-kind', `${blockPath}.kind`, '未知 Block 类型。');
            continue;
        }
        const expectedCount = kind === 'single' ? 1 : 2;
        if (cards.length !== expectedCount) {
            add('block-card-count', `${blockPath}.cards`, `${kind} 必须恰好有 ${expectedCount} 张牌，实际 ${cards.length} 张。`);
        }
        const valid = readCards(block.cards);
        if (kind === 'identicalPair' && valid !== null && valid.length === 2 && !(0, CardTypes_1.cardsEqual)(valid[0], valid[1])) {
            add('block-pair-not-identical', `${blockPath}.cards`, '同牌双块的两张牌必须完全相同。');
        }
        if ((kind === 'sequencePair' || kind === 'gapPair') && valid !== null && valid.length === 2) {
            if (valid[0].suit !== valid[1].suit) {
                add('block-sequence-suit', `${blockPath}.cards`, '顺子双块的两张牌必须同花色。');
            }
            else if (valid[0].rank + (kind === 'gapPair' ? 2 : 1) !== valid[1].rank) {
                add('block-sequence-order', `${blockPath}.cards`, '顺子双块必须是 1-2 至 8-9 的升序连续牌。');
            }
        }
    }
    for (let index = 0; index < groups.length; index++) {
        const group = groups[index];
        const groupPath = `groups[${index}]`;
        if (!(0, BlockTypes_1.isGroupId)(group.id)) {
            add('group-id-format', `${groupPath}.id`, 'GroupID 必须匹配 /^G\\d{2}$/。');
        }
        if (groupById.has(group.id)) {
            add('group-id-duplicate', `${groupPath}.id`, `GroupID ${group.id} 重复。`);
        }
        else {
            const blockIds = Array.isArray(group.blockIds) ? group.blockIds : [];
            groupById.set(group.id, { id: group.id, blockIds });
        }
        const blockIds = Array.isArray(group.blockIds) ? group.blockIds : [];
        if (blockIds.length !== 2) {
            add('group-block-count', `${groupPath}.blockIds`, `每组必须恰有两个 Block，实际 ${blockIds.length} 个。`);
        }
        if (blockIds.length === 2 && blockIds[0] === blockIds[1]) {
            add('group-block-duplicate', `${groupPath}.blockIds`, '同一组不能重复引用同一个 Block。');
        }
        for (let memberIndex = 0; memberIndex < blockIds.length; memberIndex++) {
            const blockId = blockIds[memberIndex];
            const block = blockById.get(blockId);
            if (!block) {
                add('group-block-reference', `${groupPath}.blockIds[${memberIndex}]`, `组引用了不存在的 Block ${String(blockId)}。`);
                continue;
            }
            if (block.groupId !== group.id) {
                add('group-block-owner', `${groupPath}.blockIds[${memberIndex}]`, `Block ${blockId} 的 groupId 是 ${block.groupId}，与组 ${group.id} 不一致。`);
            }
        }
        if (blockIds.length === 2) {
            const first = blockById.get(blockIds[0]);
            const second = blockById.get(blockIds[1]);
            if (first && second && first.id !== second.id) {
                if (classifyGroup(first, second) === null) {
                    add('group-composition', `${groupPath}.blockIds`, '两块牌面不能组成合法的吃/碰/杠/将。');
                }
            }
        }
    }
    for (let index = 0; index < blocks.length; index++) {
        const block = blocks[index];
        if ((0, BlockTypes_1.isGroupId)(block.groupId) && !groupById.has(block.groupId)) {
            add('block-group-reference', `blocks[${index}].groupId`, `Block ${block.id} 引用了不存在的组 ${block.groupId}。`);
        }
    }
    const placementByBlock = new Map();
    for (let index = 0; index < placements.length; index++) {
        const placement = placements[index];
        const placementPath = `placements[${index}]`;
        const block = blockById.get(placement.blockId);
        if (!block) {
            add('placement-block-reference', `${placementPath}.blockId`, `摆放引用了不存在的 Block ${String(placement.blockId)}。`);
        }
        if (placementByBlock.has(placement.blockId)) {
            add('placement-duplicate', `${placementPath}.blockId`, `Block ${placement.blockId} 存在重复摆放。`);
        }
        else {
            placementByBlock.set(placement.blockId, placement);
        }
        if (!Number.isInteger(placement.layer) || placement.layer < 1 || placement.layer > (level.generation ? 16 : 3)) {
            add('placement-layer', `${placementPath}.layer`, 'layer 必须是 1、2 或 3。');
        }
        if (typeof placement.x !== 'number' || !Number.isFinite(placement.x) ||
            typeof placement.y !== 'number' || !Number.isFinite(placement.y)) {
            add('placement-coordinate', `${placementPath}`, '坐标必须是有限数值。');
        }
        else {
            const cardCount = block && Array.isArray(block.cards) ? block.cards.length : 1;
            const halfWidth = (cardCount === 2 ? DOUBLE_WIDTH : SINGLE_WIDTH) / 2;
            const halfHeight = BLOCK_HEIGHT / 2;
            if (placement.x - halfWidth < 0 || placement.x + halfWidth > DESIGN_WIDTH ||
                placement.y - halfHeight < 0 || placement.y + halfHeight > DESIGN_HEIGHT) {
                add('placement-out-of-bounds', `${placementPath}`, `显示框越出 ${DESIGN_WIDTH}×${DESIGN_HEIGHT} 设计画布。`);
            }
        }
        const blockedBy = Array.isArray(placement.blockedBy) ? placement.blockedBy : [];
        if (!Array.isArray(placement.blockedBy)) {
            add('blocking-shape', `${placementPath}.blockedBy`, 'blockedBy 必须是数组。');
        }
        const seenBlockers = new Set();
        for (let blockerIndex = 0; blockerIndex < blockedBy.length; blockerIndex++) {
            const groupId = blockedBy[blockerIndex];
            const blockerPath = `${placementPath}.blockedBy[${blockerIndex}]`;
            if (!(0, BlockTypes_1.isGroupId)(groupId)) {
                add('blocking-format', blockerPath, 'blockedBy 中的 GroupID 必须匹配 /^G\\d{2}$/。');
                continue;
            }
            if (seenBlockers.has(groupId)) {
                add('blocking-duplicate', blockerPath, `blockedBy 重复引用 ${groupId}。`);
            }
            seenBlockers.add(groupId);
            if (!groupById.has(groupId)) {
                add('blocking-reference', blockerPath, `blockedBy 引用了不存在的组 ${groupId}。`);
            }
            if (block && block.groupId === groupId) {
                add('blocking-self', blockerPath, `Block ${block.id} 不能依赖自己所在的组 ${groupId}。`);
            }
        }
    }
    for (let index = 0; index < blocks.length; index++) {
        if (!placementByBlock.has(blocks[index].id)) {
            add('placement-missing', `placements`, `Block ${blocks[index].id} 缺少摆放。`);
        }
    }
    const direct = placements.some(p => p.coveredBy !== undefined);
    if (direct || level.contentVersion === '888-v4') {
        const graph = new Map();
        for (let i = 0; i < placements.length; i++) {
            const p = placements[i], path = `placements[${i}].coveredBy`;
            if (!Array.isArray(p.coveredBy)) {
                add('cover-shape', path, '直接遮挡模式每块都必须提供coveredBy数组。');
                continue;
            }
            const ids = new Set();
            for (const id of p.coveredBy) {
                if (!(0, BlockTypes_1.isBlockId)(id) || !blockById.has(id))
                    add('cover-reference', path, '盖牌必须引用现有BlockID。');
                if (id === p.blockId)
                    add('cover-self', path, '不能遮挡自己。');
                if (ids.has(id))
                    add('cover-duplicate', path, '直接盖牌不能重复。');
                ids.add(id);
            }
            graph.set(p.blockId, Array.from(ids));
        }
        for (const cycle of findBlockingCycles(graph))
            add('cover-cycle', 'placements', `直接遮挡有环：${cycle.join(' -> ')}`);
    }
    for (let index = 0; index < groups.length; index++) {
        const group = groups[index];
        const blockIds = Array.isArray(group.blockIds) ? group.blockIds : [];
        if (blockIds.length !== 2)
            continue;
        const first = placementByBlock.get(blockIds[0]);
        const second = placementByBlock.get(blockIds[1]);
        if (first && second && first.layer !== second.layer) {
            add('group-layer-mismatch', `groups[${index}].blockIds`, `同组 Block ${blockIds[0]} 与 ${blockIds[1]} 必须同层，实际 ${first.layer}/${second.layer}。`);
        }
    }
    const adjacency = new Map();
    for (const [blockId, placement] of placementByBlock) {
        const next = [];
        const blockedBy = Array.isArray(placement.blockedBy) ? placement.blockedBy : [];
        for (const groupId of blockedBy) {
            if (!(0, BlockTypes_1.isGroupId)(groupId))
                continue;
            const group = groupById.get(groupId);
            if (!group)
                continue;
            for (const memberId of group.blockIds) {
                if (typeof memberId === 'string')
                    next.push(memberId);
            }
        }
        adjacency.set(blockId, next);
    }
    for (const cycle of findBlockingCycles(adjacency)) {
        add('blocking-cycle', 'placements', `遮挡图存在环：${cycle.join(' -> ')} -> ${cycle[0]}。`);
    }
    for (const key of Array.from(cardCounts.keys()).sort()) {
        const count = cardCounts.get(key) ?? 0;
        if (count > 4 * (level.generation?.deckCount ?? 1)) {
            add('card-count-exceeded', 'blocks', `牌面 ${key} 出现 ${count} 张，超过 4 张上限。`);
        }
    }
    if (level.id !== '888') {
        const g = level.generation;
        if (!g || !Number.isSafeInteger(g.levelNumber) || g.levelNumber < 1 || level.id !== 'level-' + g.levelNumber || !Number.isInteger(g.seed) || !Number.isInteger(g.difficulty) || g.difficulty < 0 || g.difficulty > 4 || !Number.isInteger(g.tileCount) || g.tileCount < 3 || g.tileCount > 324 || (g.tutorial ? g.levelNumber !== 1 || g.tileCount !== 14 : g.tileCount % 3 !== 0) || ![1, 2, 3].includes(g.deckCount) || g.deckCount !== Math.ceil(g.tileCount / 108))
            add('generation-policy', 'generation', '生成关元数据不合法。');
        if (g?.tutorial && (groups.length !== 5 || blocks.length !== 10 || groups.filter(group => blockById.has(group.blockIds[0]) && blockById.has(group.blockIds[1]) && classifyGroup(blockById.get(group.blockIds[0]), blockById.get(group.blockIds[1])) === 'pair').length !== 1 || Object.keys(level.concealedBlocks ?? {}).length))
            add('tutorial-hand', 'generation', '教学关须为四副加两单块将，14张明牌。');
        if (g && totalTileCount !== g.tileCount)
            add('generation-inventory', 'blocks', '实体张数不符合生成库存。');
        if (blocks.length > 324 || groups.length > 162)
            add('generation-cap', 'blocks', '生成关超过实体上限。');
    }
    if (level.id === '888') {
        if (blocks.length !== 32)
            add('level-block-count', 'blocks', `固定关必须有 32 个 Block，实际 ${blocks.length} 个。`);
        if (groups.length !== 16)
            add('level-group-count', 'groups', `固定关必须有 16 个组，实际 ${groups.length} 个。`);
        if (totalTileCount !== 48)
            add('level-tile-count', 'blocks', `固定关必须有 48 张牌，实际 ${totalTileCount} 张。`);
        for (const expected of EXPECTED_BLOCK_IDS) {
            if (!blockById.has(expected))
                add('block-id-missing', 'blocks', `缺少固定 BlockID ${expected}。`);
        }
        for (const actual of blockById.keys()) {
            if (!EXPECTED_BLOCK_IDS.includes(actual))
                add('block-id-unexpected', 'blocks', `出现固定关之外的 BlockID ${actual}。`);
        }
        for (const expected of EXPECTED_GROUP_IDS) {
            if (!groupById.has(expected))
                add('group-id-missing', 'groups', `缺少固定 GroupID ${expected}。`);
        }
        for (const actual of groupById.keys()) {
            if (!EXPECTED_GROUP_IDS.includes(actual))
                add('group-id-unexpected', 'groups', `出现固定关之外的 GroupID ${actual}。`);
        }
        let meldGroups = 0;
        let kongGroups = 0;
        let pairGroups = 0;
        for (const group of groupById.values()) {
            if (group.blockIds.length !== 2)
                continue;
            const first = blockById.get(group.blockIds[0]);
            const second = blockById.get(group.blockIds[1]);
            if (!first || !second || first.id === second.id)
                continue;
            const category = classifyGroup(first, second);
            if (category === 'chi' || category === 'peng')
                meldGroups++;
            else if (category === 'kong')
                kongGroups++;
            else if (category === 'pair')
                pairGroups++;
        }
        if (meldGroups !== 14 || kongGroups !== 1 || pairGroups !== 1) {
            add('group-category-count', 'groups', `固定关应为 14 个三张副牌组、1 个杠组、1 个将牌组，实际 ${meldGroups}/${kongGroups}/${pairGroups}。`);
        }
        const selectable = Array.from(new Set(Array.from(placementByBlock.values())
            .filter(placement => Array.isArray(placement.blockedBy) && placement.blockedBy.length === 0)
            .map(placement => placement.blockId))).sort();
        if (!direct && selectable.join(',') !== EXPECTED_INITIAL_SELECTABLE.join(',')) {
            add('initial-selectable-mismatch', 'placements', `初始可点击集合必须是 ${EXPECTED_INITIAL_SELECTABLE.join(',')}，实际 ${selectable.join(',')}。`);
        }
    }
    return issues;
}

},
"Game/Domain/MahjongContacts":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TABLE_VIEW_TILT = exports.TABLE_COLLIDER_SKIN = exports.contactWorkspace = void 0;
exports.tileBox = tileBox;
exports.tileBoxWithSkin = tileBoxWithSkin;
exports.verticalContactWindow = verticalContactWindow;
exports.boxesIntersect = boxesIntersect;
exports.supportPlan = supportPlan;
exports.tableRotation = tableRotation;
exports.tableAngles = tableAngles;
exports.gravityRestPlan = gravityRestPlan;
exports.hasTileIntersections = hasTileIntersections;
const MahjongGeometry_1 = require("./MahjongGeometry");
const contactWorkspace = () => ({ boxes: new Map(), pairs: new Map() });
exports.contactWorkspace = contactWorkspace;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const radius = (b, n) => b.half.reduce((s, h, i) => s + h * Math.abs(dot(b.axes[i], n)), 0);
exports.TABLE_COLLIDER_SKIN = 5;
/** 中文注释：规则验交只用模型实体；碰撞壳只能由调用方显式选择。 */
function tileBox(tile) { return tileBoxWithSkin(tile, 0); }
function tileBoxWithSkin(tile, skin) {
    const p = tile.pose, r = Math.PI / 180, a = p.angle * r, t = p.tilt * r;
    let axes = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a) * Math.cos(t), Math.cos(a) * Math.cos(t), Math.sin(t)], [Math.sin(a) * Math.sin(t), -Math.cos(a) * Math.sin(t), Math.cos(t)]];
    if (p.rotation) {
        const [x, y, z, w] = p.rotation;
        axes = [[1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]];
    }
    const half = [p.width * (tile.count === 2 ? 1.015 : .5) + skin * .5, p.width * 19 / 28 + skin * .5, p.width * 6 / 28 + skin * .5];
    const box = { tile, axes, half, radius: [0, 0, 0] };
    return { ...box, radius: [radius(box, [1, 0, 0]), radius(box, [0, 1, 0]), radius(box, [0, 0, 1])] };
}
/** 15轴SAT：返回沿Z相交的中心间距开区间；空则任何高度都不会相撞。 */
function verticalContactWindow(a, b, workspace) {
    const dx = b.tile.pose.x - a.tile.pose.x, dy = a.tile.pose.y - b.tile.pose.y;
    const key = a.tile.id + '|' + b.tile.id;
    let cached = workspace?.pairs.get(key);
    if (!cached || cached.a !== a.axes || cached.b !== b.axes) {
        const axes = [...a.axes, ...b.axes];
        for (const u of a.axes)
            for (const v of b.axes)
                axes.push(cross(u, v));
        cached = { a: a.axes, b: b.axes, planes: axes.filter(n => Math.hypot(...n) > 1e-8).map(n => ({ n, r: radius(a, n) + radius(b, n) })) };
        workspace?.pairs.set(key, cached);
    }
    if (cached.dx === dx && cached.dy === dy && cached.window !== undefined)
        return cached.window;
    const done = (w) => { cached.dx = dx; cached.dy = dy; cached.window = w; return w; };
    let lo = -Infinity, hi = Infinity;
    for (const { n, r } of cached.planes) {
        const lateral = dx * n[0] + dy * n[1];
        if (Math.abs(n[2]) < 1e-9) {
            if (Math.abs(lateral) >= r - 1e-7)
                return done(null);
            continue;
        }
        const x = (-r - lateral) / n[2], y = (r - lateral) / n[2];
        lo = Math.max(lo, Math.min(x, y));
        hi = Math.min(hi, Math.max(x, y));
        if (lo >= hi - 1e-7)
            return done(null);
    }
    return done([lo, hi]);
}
function boxesIntersect(a, b, tolerance = .001) {
    return boxIntersection(tileBox(a), tileBox(b), tolerance);
}
/** 中文注释：验交容差沿单位分离轴计量，不能沿Z窗口计量；近乎竖直接触会放大浮点误差。 */
function boxIntersection(a, b, tolerance) {
    const p = [b.tile.pose.x - a.tile.pose.x, a.tile.pose.y - b.tile.pose.y, b.tile.pose.depth - a.tile.pose.depth];
    const separates = (n) => { const length = Math.hypot(...n); return length > 1e-8 && Math.abs(dot(p, n)) >= radius(a, n) + radius(b, n) - tolerance * length; };
    for (const n of a.axes)
        if (separates(n))
            return false;
    for (const n of b.axes)
        if (separates(n))
            return false;
    for (const u of a.axes)
        for (const v of b.axes)
            if (separates(cross(u, v)))
                return false;
    return true;
}
/** 中文注释：空间网格宽相位覆盖全部牌；固定深度顺序建立无环支撑图，不按前24个截断。 */
function supportPlan(input, keepHeight = false, workspace, floorTilt = 0) {
    const tiles = input.slice().sort((a, b) => (a.order ?? a.pose.depth) - (b.order ?? b.pose.depth) || a.id.localeCompare(b.id)), boxes = tiles.map(tile => { if (!workspace)
        return tileBox(tile); const p = tile.pose, key = [tile.count, p.width, p.angle, p.tilt, p.joined, p.rotation?.join(',')].join('|'), old = workspace.boxes.get(tile.id); if (old?.key === key)
        return { ...old.box, tile }; const box = tileBox(tile); workspace.boxes.set(tile.id, { key, box }); return box; }), grid = new Map(), pairs = new Set();
    let candidates = 0;
    for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i], p = b.tile.pose;
        for (let x = Math.floor((p.x - b.radius[0]) / 160); x <= Math.floor((p.x + b.radius[0]) / 160); x++)
            for (let y = Math.floor((p.y - b.radius[1]) / 160); y <= Math.floor((p.y + b.radius[1]) / 160); y++) {
                const key = x + ',' + y, list = grid.get(key) ?? [];
                for (const j of list)
                    pairs.add(j * tiles.length + i);
                list.push(i);
                grid.set(key, list);
            }
    }
    const incoming = tiles.map(() => []), contacts = [];
    for (const pair of pairs) {
        const i = Math.floor(pair / tiles.length), j = pair % tiles.length, a = boxes[i], b = boxes[j];
        candidates++;
        if (Math.abs(a.tile.pose.x - b.tile.pose.x) >= a.radius[0] + b.radius[0] || Math.abs(a.tile.pose.y - b.tile.pose.y) >= a.radius[1] + b.radius[1])
            continue;
        const window = verticalContactWindow(a, b, workspace);
        if (!window)
            continue;
        const gap = Math.max(.25, window[1] + .08);
        incoming[j].push({ index: i, gap });
        contacts.push({ lower: tiles[i].id, upper: tiles[j].id, gap });
    }
    const result = [];
    for (let i = 0; i < tiles.length; i++) {
        const t = floorTilt * Math.PI / 180;
        let depth = -(tiles[i].pose.y - 184) * Math.tan(t) + radius(boxes[i], [0, -Math.sin(t), Math.cos(t)]) / Math.cos(t) + .08;
        if (keepHeight)
            depth = Math.max(depth, tiles[i].pose.depth);
        for (const edge of incoming[i])
            depth = Math.max(depth, result[edge.index].pose.depth + edge.gap);
        result.push({ ...tiles[i], pose: { ...tiles[i].pose, depth } });
    }
    return { tiles: result, contacts, candidates };
}
/** 中文注释：牌桌视角倾斜18度，物理支撑平面和渲染旋转共用，避免落平后看不见厚度。 */
exports.TABLE_VIEW_TILT = -18;
function tableRotation(angle, tilt) {
    const r = Math.PI / 360, a = exports.TABLE_VIEW_TILT * r, b = angle * r, c = tilt * r;
    const x = Math.sin(a) * Math.cos(b), y = -Math.sin(a) * Math.sin(b), z = Math.cos(a) * Math.sin(b), w = Math.cos(a) * Math.cos(b);
    return [x * Math.cos(c) + w * Math.sin(c), y * Math.cos(c) + z * Math.sin(c), z * Math.cos(c) - y * Math.sin(c), w * Math.cos(c) - x * Math.sin(c)];
}
/** 中文注释：旧angle/tilt仍供残局生成使用，须与实际四元数同步；完整命中仍使用原四元数。 */
function tableAngles(rotation) {
    const [x, y, z, w] = rotation, t = exports.TABLE_VIEW_TILT * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    const axisX = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
    const axisY = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
    const axisZ = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
    return { angle: Math.atan2(c * axisX[1] + s * axisX[2], axisX[0]) * 180 / Math.PI, tilt: Math.atan2(-s * axisY[1] + c * axisY[2], -s * axisZ[1] + c * axisZ[2]) * 180 / Math.PI };
}
/** 中文注释：手写静力平衡近似。无支撑的斜牌落平，侧立牌承重时倒扣，
 * 悬臂单点支撑将重心移回承托面。有限轮次+空间网格，不接入引擎刚体。
 * 隐藏牌只侧立/倒扣，不因姿态修正泄露牌面。 */
function gravityRestPlan(input, workspace) {
    const area = { left: 28, right: 622, top: 184, bottom: 978 };
    let current = input.map(t => {
        const a = ((t.pose.tilt % 360) + 360) % 360, tilt = a > 50 && a < 130 ? 90 : a > 230 && a < 310 ? -90 : Math.cos(a * Math.PI / 180) < 0 ? 180 : 0;
        return { ...t, pose: (0, MahjongGeometry_1.containPilePose)({ ...t.pose, rotation: tableRotation(t.pose.angle, tilt), tilt }, t.count, area) };
    });
    let plan = supportPlan(current, false, workspace, exports.TABLE_VIEW_TILT);
    const topple = new Set();
    const byId = new Map(plan.tiles.map(t => [t.id, t]));
    for (const c of plan.contacts) {
        const lower = byId.get(c.lower), upper = byId.get(c.upper);
        if (Math.abs(Math.abs(lower.pose.tilt) - 90) < 1 && Math.abs(upper.pose.depth - lower.pose.depth - c.gap) < .2)
            topple.add(lower.id);
    }
    if (topple.size) {
        current = current.map(t => topple.has(t.id) ? { ...t, pose: (0, MahjongGeometry_1.containPilePose)({ ...t.pose, tilt: 180, rotation: tableRotation(t.pose.angle, 180) }, t.count, area) } : t);
        plan = supportPlan(current, false, workspace, exports.TABLE_VIEW_TILT);
    }
    // 中文注释：只处理实际承重接触，不让邻牌受到无缘由的上抛冲量。
    for (let pass = 0; pass < 3; pass++) {
        const map = new Map(plan.tiles.map(t => [t.id, t])), supports = new Map();
        for (const c of plan.contacts) {
            const lower = map.get(c.lower), upper = map.get(c.upper);
            if (Math.abs(upper.pose.depth - lower.pose.depth - c.gap) < .2) {
                const list = supports.get(c.upper) ?? [];
                list.push(lower);
                supports.set(c.upper, list);
            }
        }
        let shifted = false;
        current = plan.tiles.map(t => {
            const under = supports.get(t.id);
            if (!under?.length || Math.abs(Math.abs(t.pose.tilt) - 90) < 1)
                return t;
            const contains = under.some(b => { const a = b.pose.angle * Math.PI / 180, dx = t.pose.x - b.pose.x, dy = b.pose.y - t.pose.y, box = tileBox(b); return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < box.half[0] * .85 && Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) < box.radius[1] * .85; });
            if (contains)
                return t;
            const x = under.reduce((n, b) => n + b.pose.x, 0) / under.length, y = under.reduce((n, b) => n + b.pose.y, 0) / under.length, dx = x - t.pose.x, dy = y - t.pose.y, d = Math.hypot(dx, dy);
            if (d < 1)
                return t;
            const scale = Math.min(1, t.pose.width * .22 / d);
            shifted = true;
            return { ...t, pose: (0, MahjongGeometry_1.containPilePose)({ ...t.pose, x: t.pose.x + dx * scale, y: t.pose.y + dy * scale }, t.count, area) };
        });
        if (!shifted)
            break;
        plan = supportPlan(current, false, workspace, exports.TABLE_VIEW_TILT);
    }
    return plan;
}
/** 中文注释：验证真实引擎落点只判实体相交，不把“能按固定Z顺序堆起来”误当成合法性。
 * 倾斜/侧立实体可能中心较高但相交区间在下方；排序堆叠会错误抬升无碰撞的真实姿态。 */
function hasTileIntersections(input, tolerance = .001) {
    const boxes = input.map(tileBox).sort((a, b) => (a.tile.pose.x - a.radius[0]) - (b.tile.pose.x - b.radius[0]));
    for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            if (b.tile.pose.x - b.radius[0] >= a.tile.pose.x + a.radius[0])
                break;
            if (Math.abs(a.tile.pose.y - b.tile.pose.y) >= a.radius[1] + b.radius[1] || Math.abs(a.tile.pose.depth - b.tile.pose.depth) >= a.radius[2] + b.radius[2])
                continue;
            if (boxIntersection(a, b, tolerance))
                return true;
        }
    return false;
}

},
"Game/Domain/MahjongGeometry":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MahjongGeometry = exports.JOINED_FACE_OFFSET = void 0;
exports.frontCos = frontCos;
exports.pileFaces = pileFaces;
exports.polygonOverlap = polygonOverlap;
exports.bodyPolygons = bodyPolygons;
exports.containsPileFace = containsPileFace;
exports.visibleArea = visibleArea;
exports.containPilePose = containPilePose;
function frontCos(pose) { return pose.rotation ? 1 - 2 * (pose.rotation[0] ** 2 + pose.rotation[1] ** 2) : Math.cos(pose.tilt * Math.PI / 180); }
function rotate(q, x, y, z) { const [a, b, c, d] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return { x: x + d * tx + b * tz - c * ty, y: y + d * ty + c * tx - a * tz, z: z + d * tz + a * ty - b * tx }; }
function project(pose, x, y, z) { if (pose.rotation) {
    const v = rotate(pose.rotation, x, y, z);
    return { x: pose.x + v.x, y: pose.y - v.y };
} const a = pose.angle * DEG, t = pose.tilt * DEG, yy = y * Math.cos(t) - z * Math.sin(t); return { x: pose.x + x * Math.cos(a) - yy * Math.sin(a), y: pose.y - x * Math.sin(a) - yy * Math.cos(a) }; }
const DEG = Math.PI / 180;
/** 源模型的确定性圆角/倒角轮廓（米）；朝屏幕的局部轴为+Z，形体中心为原点。 */
const RING_SIZE = 32;
const BODY_RINGS = (() => {
    const profile = [];
    for (let i = 0; i <= 3; i++) {
        const a = i * Math.PI / 6;
        profile.push({ height: .0012 - .0012 * Math.cos(a), inset: .0012 - .0012 * Math.sin(a) });
    }
    for (let i = 0; i <= 4; i++) {
        const a = i * Math.PI / 8;
        profile.push({ height: .0102 + .0018 * Math.sin(a), inset: .0018 - .0018 * Math.cos(a) });
    }
    return profile.map(({ height, inset }) => {
        const ring = [];
        for (const [cx, cy, start] of [[.0102, .0152, 0], [-.0102, .0152, 90], [-.0102, -.0152, 180], [.0102, -.0152, 270]])
            for (let i = 0; i <= 7; i++) {
                const a = (start + i * 90 / 7) * DEG, r = .0038 - inset;
                ring.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), z: height - .006 });
            }
        return ring;
    });
})();
function makeBodyShape(rings) {
    const planes = [{ x: 0, y: 0, z: 1, d: .006 }, { x: 0, y: 0, z: -1, d: .006 }];
    for (let ring = 0; ring < rings.length - 1; ring++) {
        for (let i = 0; i < RING_SIZE; i++) {
            const a = rings[ring][i], b = rings[ring][(i + 1) % RING_SIZE], c = rings[ring + 1][i];
            const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
            const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
            let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
            let d = x * a.x + y * a.y + z * a.z;
            if (d < 0) {
                x = -x;
                y = -y;
                z = -z;
                d = -d;
            }
            const length = Math.hypot(x, y, z);
            if (length > 0)
                planes.push({ x: x / length, y: y / length, z: z / length, d: d / length });
        }
    }
    return { vertices: rings.flat(), front: rings[rings.length - 1], planes };
}
const SINGLE_BODY = makeBodyShape(BODY_RINGS);
// 与麻将模型一样先拓宽顶点、再求凸体平面。射线方向与原点必须处在同一套坐标里。
exports.JOINED_FACE_OFFSET = .01442;
const JOINED_BODY = makeBodyShape(BODY_RINGS.map(ring => ring.map(v => ({ ...v, x: v.x + Math.sign(v.x) * exports.JOINED_FACE_OFFSET }))));
function bodyOf(pose, count) {
    return count === 2 && pose.joined ? JOINED_BODY : SINGLE_BODY;
}
function offsetsOf(pose, count) {
    return count === 2 && !pose.joined ? [-pose.width * .515, pose.width * .515] : [0];
}
function intersectBody(planes, origin, direction, offset) {
    let near = 0, far = Infinity;
    for (const plane of planes) {
        const rest = plane.d - plane.x * (origin.x - offset) - plane.y * origin.y - plane.z * origin.z;
        const speed = plane.x * direction.x + plane.y * direction.y + plane.z * direction.z;
        if (Math.abs(speed) < 1e-12) {
            if (rest < -1e-8)
                return Infinity;
            continue;
        }
        const distance = rest / speed;
        if (speed < 0)
            near = Math.max(near, distance);
        else
            far = Math.min(far, distance);
        if (near > far + 1e-8)
            return Infinity;
    }
    return near;
}
/** 可见正面的32点圆角轮廓：先倾斜X，再旋转Z，与实际Node变换一致。 */
function pileFaces(pose, cardCount) {
    return projectPolygons(pose, cardCount, bodyOf(pose, cardCount).front)
        .map(points => ({ points: hull(points), depth: pose.depth }));
}
function projectPolygons(pose, count, vertices) {
    const scale = pose.width / .028;
    return offsetsOf(pose, count).map(offset => vertices.map(vertex => project(pose, offset + vertex.x * scale, vertex.y * scale, vertex.z * scale)));
}
function bounds(pose, count) {
    const points = projectPolygons(pose, count, bodyOf(pose, count).vertices).flat();
    return { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
        top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)) };
}
function depthSize(pose) {
    const t = Math.abs(pose.tilt) * DEG;
    return pose.width / 0.028 * (0.038 * Math.abs(Math.sin(t)) + 0.012 * Math.abs(Math.cos(t)));
}
function cross(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
function polygonOverlap(a, b) {
    // 凸多边形SAT；只接边不算遮挡，微小浮点误差不制造一条锁。
    for (const p of [a, b])
        for (let i = 0; i < p.length; i++) {
            const u = p[i], v = p[(i + 1) % p.length], nx = -(v.y - u.y), ny = v.x - u.x;
            let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
            for (const q of a) {
                const d = q.x * nx + q.y * ny;
                amin = Math.min(amin, d);
                amax = Math.max(amax, d);
            }
            for (const q of b) {
                const d = q.x * nx + q.y * ny;
                bmin = Math.min(bmin, d);
                bmax = Math.max(bmax, d);
            }
            if (Math.min(amax, bmax) - Math.max(amin, bmin) <= 0.02 * Math.hypot(nx, ny))
                return false;
        }
    return true;
}
function hull(points) {
    const p = points.sort((a, b) => a.x - b.x || a.y - b.y), lower = [], upper = [];
    for (const q of p) {
        while (lower.length > 1 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0)
            lower.pop();
        lower.push(q);
    }
    for (let i = p.length - 1; i >= 0; i--) {
        const q = p[i];
        while (upper.length > 1 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0)
            upper.pop();
        upper.push(q);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
}
function bodyPolygons(pose, count) {
    return projectPolygons(pose, count, bodyOf(pose, count).vertices).map(hull);
}
class MahjongGeometry {
    constructor(raw, table) {
        this.poses = new Map();
        this.counts = new Map();
        this.shapes = new Map();
        const placed = [];
        for (const entry of raw) {
            let pose = { ...entry, depth: entry.depth ?? 0 };
            if (entry.depth === undefined)
                pose = containPilePose(pose, entry.count, table);
            const box = bounds(pose, entry.count);
            let depth = depthSize(pose) / 2;
            if (entry.depth === undefined)
                for (const p of placed)
                    if (box.left < p.box.right + 8 && box.right > p.box.left - 8 && box.top < p.box.bottom + 8 && box.bottom > p.box.top - 8)
                        depth = Math.max(depth, p.pose.depth + (depthSize(pose) + depthSize(p.pose)) / 2 + 8);
            pose = Object.freeze(entry.depth === undefined ? { ...pose, depth } : { ...entry, depth: entry.depth });
            this.poses.set(entry.id, pose);
            this.counts.set(entry.id, entry.count);
            placed.push({ pose, box });
            this.shapes.set(entry.id, { pose, box, c: Math.cos(pose.angle * DEG), s: Math.sin(pose.angle * DEG), ct: Math.cos(pose.tilt * DEG), st: Math.sin(pose.tilt * DEG), offsets: offsetsOf(pose, entry.count), body: bodyOf(pose, entry.count) });
        }
    }
    getPose(id) { const p = this.poses.get(id); if (!p)
        throw new Error('Unknown pile BlockID: ' + id); return p; }
    coveringGraph() {
        const graph = new Map();
        // 每关只算一次各块圆角投影，不在两两比较或每帧重复生成轮廓。
        const bodies = new Map(Array.from(this.poses, ([id, p]) => [id, bodyPolygons(p, this.counts.get(id))]));
        for (const [id, pose] of this.poses) {
            const faces = pileFaces(pose, this.counts.get(id)), covers = [];
            for (const [other, upper] of this.poses) {
                if (id === other || upper.depth <= pose.depth)
                    continue;
                if (faces.some(f => bodies.get(other).some(b => polygonOverlap(f.points, b))))
                    covers.push(other);
            }
            graph.set(id, Object.freeze(covers.sort()));
        }
        return graph;
    }
    hit(blocks, x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y))
            return null;
        let selected = null, depth = -Infinity;
        for (const block of blocks) {
            const shape = this.shapes.get(block.definition.id);
            if (!shape)
                continue;
            if (x < shape.box.left || x > shape.box.right || y < shape.box.top || y > shape.box.bottom)
                continue;
            const pose = shape.pose, scale = pose.width / .028;
            const dx = (x - pose.x) / scale, dy = (pose.y - y) / scale, dz = 4096 / scale;
            let origin, direction;
            if (pose.rotation) {
                const [qx, qy, qz, qw] = pose.rotation, inverse = [-qx, -qy, -qz, qw];
                origin = rotate(inverse, dx, dy, dz);
                direction = rotate(inverse, 0, 0, -1);
            }
            else {
                const unrotatedY = -dx * shape.s + dy * shape.c;
                origin = { x: dx * shape.c + dy * shape.s, y: unrotatedY * shape.ct + dz * shape.st,
                    z: -unrotatedY * shape.st + dz * shape.ct };
                direction = { x: 0, y: -shape.st, z: -shape.ct };
            }
            for (const offset of shape.offsets) {
                const near = intersectBody(shape.body.planes, origin, direction, offset / scale);
                const hitDepth = pose.depth + 4096 - near * scale;
                if (hitDepth > depth) {
                    selected = block.definition.id;
                    depth = hitDepth;
                }
            }
        }
        return selected;
    }
}
exports.MahjongGeometry = MahjongGeometry;
function containsPileFace(face, x, y) {
    let positive = false, negative = false;
    for (let i = 0; i < face.points.length; i++) {
        const a = face.points[i], b = face.points[(i + 1) % face.points.length];
        const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
        positive || (positive = cross > 0.0001);
        negative || (negative = cross < -0.0001);
        if (positive && negative)
            return false;
    }
    return true;
}
/** 凸多边形差集：依次保留裁剪半平面外部，支持多块联合全遮挡，不按遮挡者个数猜测。 */
function area(poly) { let a = 0; for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
} return a / 2; }
function cut(poly, a, b, sign, inside) {
    const out = [];
    if (!poly.length)
        return out;
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length], dp = cross(a, b, p) * sign, dq = cross(a, b, q) * sign;
        const ip = inside ? dp >= 0 : dp <= 0, iq = inside ? dq >= 0 : dq <= 0;
        if (ip)
            out.push(p);
        if (ip !== iq) {
            const t = dp / (dp - dq);
            out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        }
    }
    return out;
}
function visibleArea(faces, occluders) {
    let pieces = faces.map(p => Array.from(p));
    for (const occ of occluders) {
        const next = [], sign = area(occ) >= 0 ? 1 : -1;
        for (const piece of pieces) {
            let rest = piece;
            for (let i = 0; i < occ.length && rest.length >= 3; i++) {
                const a = occ[i], b = occ[(i + 1) % occ.length], outside = cut(rest, a, b, sign, false);
                if (outside.length >= 3 && Math.abs(area(outside)) > 1e-7)
                    next.push(outside);
                rest = cut(rest, a, b, sign, true);
            }
        }
        pieces = next;
        if (!pieces.length)
            return 0;
    }
    return pieces.reduce((n, p) => n + Math.abs(area(p)), 0);
}
/** 中文注释：生成和手写运动共用完整实体边界，路线证明前即约束在石头区域，避免开场二次夹紧改变已验证布局。 */
function containPilePose(pose, count, table) {
    const box = bounds(pose, count);
    return { ...pose, x: pose.x + Math.max(0, table.left - box.left) - Math.max(0, box.right - table.right), y: pose.y + Math.max(0, table.top - box.top) - Math.max(0, box.bottom - table.bottom) };
}

},
"Game/Domain/TailRepartition":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applySingleFaceRepair = applySingleFaceRepair;
exports.rankSingleFaceRepairs = rankSingleFaceRepairs;
const CardTypes_1 = require("./CardTypes");
const CombinationResolver_1 = require("./CombinationResolver");
const PALETTE = CardTypes_1.SUITS.flatMap(suit => CardTypes_1.RANKS.map(rank => ({ suit, rank })));
function canMatchFaces(a, b) {
    if (a.kind === 'single')
        return b.kind === 'single'
            ? (0, CardTypes_1.cardsEqual)(a.cards[0], b.cards[0])
            : (0, CombinationResolver_1.matchSingleWithPair)(a.cards[0], b.cards) !== null;
    if (b.kind === 'single')
        return (0, CombinationResolver_1.matchSingleWithPair)(b.cards[0], a.cards) !== null;
    return a.kind === 'identicalPair' && b.kind === 'identicalPair' && (0, CardTypes_1.cardsEqual)(a.cards[0], b.cards[0]);
}
function replaceFace(definition, index, replacement) {
    if (definition.kind === 'single')
        return { ...definition, cards: [replacement] };
    const other = definition.cards[1 - index];
    if (replacement.suit !== other.suit)
        return null;
    const distance = Math.abs(replacement.rank - other.rank);
    if (distance > 2)
        return null;
    // 双块保持宽度和朝向，另一半保留在原来的一侧。
    if (distance && (index === 0 ? replacement.rank > other.rank : replacement.rank < other.rank))
        return null;
    const cards = index === 0 ? [replacement, other] : [other, replacement];
    return { ...definition, kind: distance === 0 ? 'identicalPair' : distance === 1 ? 'sequencePair' : 'gapPair', cards };
}
/** 结算只取已验证的单张差异。原位替换牌面，整块其余字段保持原样。 */
function applySingleFaceRepair(position, change) {
    if (!change)
        return position;
    const block = position.blocks.find(b => b.definition.id === change.blockId);
    if (!block || (block.location !== 'board' && block.location !== 'buffer') || block.definition !== change.before
        || block.definition.cards.length !== change.after.cards.length) {
        throw new Error('残局修复与当前牌不一致');
    }
    const changed = block.definition.cards.map((card, index) => index)
        .filter(index => !(0, CardTypes_1.cardsEqual)(block.definition.cards[index], change.after.cards[index]));
    const replacement = changed.length === 1
        ? replaceFace(block.definition, changed[0], change.after.cards[changed[0]]) : null;
    if (!replacement)
        throw new Error('残局修复必须只改变一张牌面');
    return { ...position, blocks: position.blocks.map(b => b === block ? { ...b, definition: replacement } : b) };
}
function rankSingleFaceRepairs(position) {
    const counts = new Map();
    for (const block of position.blocks) {
        if (block.retired)
            continue;
        for (const card of block.definition.cards) {
            const key = (0, CardTypes_1.cardKey)(card);
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    }
    const cap = position.inventory?.maxCopies ?? 4;
    // 满库存时不存在符合记账上限的单张替换。
    const faces = PALETTE.filter(card => (counts.get((0, CardTypes_1.cardKey)(card)) ?? 0) < cap);
    if (!faces.length)
        return [];
    const live = position.blocks.filter(b => b.location === 'board' || b.location === 'buffer');
    const ranked = live.flatMap(block => {
        const before = block.definition;
        const peers = live.filter(b => b !== block).map(b => b.definition);
        const unmatched = peers.filter(peer => !canMatchFaces(before, peer));
        const matchesBefore = peers.length - unmatched.length;
        return before.cards.flatMap((card, index) => faces.flatMap(face => {
            if ((0, CardTypes_1.cardsEqual)(card, face))
                return [];
            const after = replaceFace(before, index, face);
            if (!after)
                return [];
            const gains = unmatched.filter(peer => canMatchFaces(after, peer)).length;
            const addsEye = after.kind === 'identicalPair' && before.kind !== 'identicalPair';
            if (!gains && !addsEye)
                return [];
            return [{ blockId: before.id, before, after, matchesBefore, gains,
                    onBoard: block.location === 'board', sameSuit: card.suit === face.suit }];
        }));
    });
    ranked.sort((a, b) => a.matchesBefore - b.matchesBefore || Number(b.onBoard) - Number(a.onBoard)
        || Number(b.sameSuit) - Number(a.sameSuit) || b.gains - a.gains);
    return ranked;
}

},
"Game/Domain/TerminalRules":function(module,exports,require){
"use strict";
/**
 * 已解锁槽位的硬容量与严格终局。
 * 救槽判断复用 canSelect 与同一配方枚举器，不另写近似算法。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.canVirtualInsert = canVirtualInsert;
exports.evaluateTerminal = evaluateTerminal;
const BoardRules_1 = require("./BoardRules");
const CombinationResolver_1 = require("./CombinationResolver");
const GameState_1 = require("./GameState");
function blockMapOf(position) {
    const blockById = new Map();
    for (const block of position.blocks)
        blockById.set(block.definition.id, block);
    return blockById;
}
function occupiedSlots(position, blockById) {
    let total = 0;
    for (const blockId of position.bufferIds) {
        const block = blockById.get(blockId);
        if (block)
            total += block.definition.cards.length;
    }
    return total;
}
/** 中文注释：必须先放得下完整块；不允许靠随后吃碰杠胡绕过当前已解锁容量。
 * 保留函数名兼容调用方和事件契约，不再执行虚拟超额入槽。
 */
function canVirtualInsert(position, blockId) {
    const selection = (0, BoardRules_1.canSelect)(position, blockId);
    if (!selection.legal)
        return selection;
    const blockById = blockMapOf(position);
    const block = blockById.get(blockId);
    if (!block)
        return { legal: false, reason: 'unknown-block' };
    return occupiedSlots(position, blockById) + block.definition.cards.length <= (0, GameState_1.bufferCapacityOf)(position)
        ? { legal: true } : { legal: false, reason: 'insufficient-space' };
}
/** 纯终局推导：不清理 UI、不等待动画、不修改输入。 */
function evaluateTerminal(position, includeStalled = true) {
    if (position.timedOut)
        return { terminal: { outcome: 'Lost', reason: 'time-expired' }, stalled: false };
    const blockById = blockMapOf(position);
    const occupied = occupiedSlots(position, blockById);
    const boardBlocks = position.blocks.filter(block => block.location === 'board');
    if (boardBlocks.length === 0 && position.bufferIds.length === 0) {
        return {
            terminal: { outcome: 'Won', reason: 'board-and-buffer-cleared' },
            stalled: false,
        };
    }
    const candidates = (0, CombinationResolver_1.enumerateCandidates)(position);
    const hasRescue = () => {
        for (const block of boardBlocks) {
            if (canVirtualInsert(position, block.definition.id).legal)
                return true;
        }
        return false;
    };
    const capacity = (0, GameState_1.bufferCapacityOf)(position);
    if (occupied === capacity && candidates.length === 0) {
        // 稳定满当前容量即失败，不以桌面仍有可救牌为理由维持非终局。
        return {
            terminal: { outcome: 'Lost', reason: 'full-buffer-stable' },
            stalled: false,
        };
    }
    const stalled = includeStalled && occupied < capacity && candidates.length === 0 && !hasRescue();
    return { terminal: null, stalled };
}

},
"Game/Domain/UltimateResolver":function(module,exports,require){
"use strict";
/**
 * 番型与不可变大招目标快照。
 * 只读取传入手牌/局面，不修改输入，不依赖会话、UI 或随机。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateFan = calculateFan;
exports.selectUltimateTargets = selectUltimateTargets;
const CardTypes_1 = require("./CardTypes");
const GameState_1 = require("./GameState");
const MELD_KINDS = ['chi', 'peng', 'kong'];
function handFailure(message) {
    throw new Error('calculateFan: ' + message);
}
function validateMeld(meld, index, usedBlockIds, meldIds) {
    const path = `melds[${index}]`;
    if (!meld || typeof meld !== 'object')
        handFailure(`${path} must be an object`);
    if (typeof meld.meldId !== 'string' || meld.meldId.length === 0) {
        handFailure(`${path}.meldId must be a non-empty string`);
    }
    if (meldIds.has(meld.meldId))
        handFailure(`${path}.meldId is duplicated`);
    meldIds.add(meld.meldId);
    if (!MELD_KINDS.includes(meld.kind))
        handFailure(`${path}.kind is invalid`);
    if (!Array.isArray(meld.blockIds) || meld.blockIds.length !== 2 || meld.blockIds[0] === meld.blockIds[1]) {
        handFailure(`${path}.blockIds must contain two distinct ids`);
    }
    for (const blockId of meld.blockIds) {
        if (typeof blockId !== 'string' || blockId.length === 0) {
            handFailure(`${path}.blockIds must contain non-empty string ids`);
        }
        if (usedBlockIds.has(blockId))
            handFailure(`${path} reuses block ${blockId}`);
        usedBlockIds.add(blockId);
    }
    if (!(0, GameState_1.meldCardsMatch)(meld.kind, meld.cards)) {
        handFailure(`${path} card faces do not form a legal ${meld.kind}`);
    }
}
function validatePair(hand, usedBlockIds) {
    if (!hand.pair || typeof hand.pair !== 'object')
        handFailure('pair must be an object');
    if (hand.pair.pairKind !== 'twoSingles' && hand.pair.pairKind !== 'doubleBlock') {
        handFailure('pairKind must be twoSingles or doubleBlock');
    }
    if (!Array.isArray(hand.pair.cards) || hand.pair.cards.length !== 2) {
        handFailure('pair must contain exactly two cards');
    }
    const expectedBlocks = hand.pair.pairKind === 'doubleBlock' ? 1 : 2;
    if (!Array.isArray(hand.pair.blockIds) || hand.pair.blockIds.length !== expectedBlocks) {
        handFailure(`pair ${hand.pair.pairKind} must contain ${expectedBlocks} block id`);
    }
    if (hand.pair.pairKind === 'twoSingles' &&
        hand.pair.blockIds[0] === hand.pair.blockIds[1]) {
        handFailure('twoSingles pair blockIds must contain two distinct ids');
    }
    for (const blockId of hand.pair.blockIds) {
        if (typeof blockId !== 'string' || blockId.length === 0) {
            handFailure('pair blockIds must contain non-empty string ids');
        }
        if (usedBlockIds.has(blockId))
            handFailure(`pair reuses block ${blockId}`);
        usedBlockIds.add(blockId);
    }
    for (const card of hand.pair.cards) {
        if (!(0, CardTypes_1.isCard)(card))
            handFailure('pair contains an invalid card');
    }
    if (!(0, CardTypes_1.cardsEqual)(hand.pair.cards[0], hand.pair.cards[1])) {
        handFailure('pair cards must be identical');
    }
}
function allCards(hand) {
    const cards = [];
    for (const meld of hand.melds) {
        for (const card of meld.cards)
            cards.push(card);
    }
    for (const card of hand.pair.cards)
        cards.push(card);
    return cards;
}
/** 已批准八型优先级；仅检查已提交四副及将牌，不重拆副牌、不累加威力。 */
function calculateFan(hand) {
    if (!hand || !Array.isArray(hand.melds) || hand.melds.length !== 4) {
        handFailure('winning hand must contain exactly four melds');
    }
    const usedBlockIds = new Set();
    const meldIds = new Set();
    for (let index = 0; index < hand.melds.length; index++) {
        validateMeld(hand.melds[index], index, usedBlockIds, meldIds);
    }
    validatePair(hand, usedBlockIds);
    const cards = allCards(hand);
    const suit = cards[0].suit;
    const allSameSuit = cards.every(card => card.suit === suit);
    const allPungs = hand.melds.every(meld => meld.kind === 'peng' || meld.kind === 'kong');
    if (hand.melds.every(meld => meld.kind === 'kong'))
        return { fan: 'sigang', power: 5 };
    if (allSameSuit && allPungs)
        return { fan: 'qingpeng', power: 5 };
    if (allSameSuit)
        return { fan: 'qingyise', power: 5 };
    const terminal = (card) => card.rank === 1 || card.rank === 9;
    if (hand.melds.some(meld => meld.kind === 'chi') &&
        hand.melds.every(meld => meld.cards.some(terminal)) && hand.pair.cards.every(terminal)) {
        return { fan: 'quandaiyao', power: 3 };
    }
    // 一条龙必须是同花色的三副实际吃；散布在碰/杠或不同花色中的1～9不算。
    const straights = new Map();
    for (const meld of hand.melds) {
        if (meld.kind !== 'chi')
            continue;
        const starts = straights.get(meld.cards[0].suit) ?? new Set();
        starts.add(meld.cards.reduce((minimum, card) => Math.min(minimum, card.rank), 9));
        straights.set(meld.cards[0].suit, starts);
    }
    if (Array.from(straights.values()).some(starts => starts.has(1) && starts.has(4) && starts.has(7))) {
        return { fan: 'yitiaolong', power: 3 };
    }
    if (allPungs)
        return { fan: 'pengpenghu', power: 2 };
    if (cards.every(card => card.rank >= 2 && card.rank <= 8))
        return { fan: 'duanyaojiu', power: 2 };
    return { fan: 'pinghu', power: 1 };
}
function copyCard(card) {
    return { suit: card.suit, rank: card.rank };
}
function copyDefinition(definition) {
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
function copyPlacement(placement) {
    return {
        blockId: placement.blockId,
        x: placement.x,
        y: placement.y,
        layer: placement.layer,
        blockedBy: Array.from(placement.blockedBy),
        ...(placement.pile ? { pile: { ...placement.pile } } : {}),
        ...(placement.coveredBy !== undefined ? { coveredBy: Array.from(placement.coveredBy) } : {}),
    };
}
function copyTargetBlock(block) {
    return {
        definition: copyDefinition(block.definition),
        placement: copyPlacement(block.placement),
    };
}
function compareGroupIds(a, b) {
    if (a === b)
        return 0;
    return a < b ? -1 : 1;
}
/** 目标必须 intact 且两块仍在桌面；blockedBy 不参与资格判断。 */
function selectUltimateTargets(position, limit) {
    if (limit !== 1 && limit !== 2 && limit !== 3 && limit !== 5) {
        throw new Error('selectUltimateTargets: limit must be 1, 2, 3 or 5');
    }
    const blockById = new Map();
    for (const block of position.blocks)
        blockById.set(block.definition.id, block);
    const eligible = [];
    for (const group of position.groups) {
        if (group.integrity !== 'intact')
            continue;
        const blockIds = group.definition.blockIds;
        if (!Array.isArray(blockIds) || blockIds.length !== 2)
            continue;
        const first = blockById.get(blockIds[0]);
        const second = blockById.get(blockIds[1]);
        if (!first || !second)
            continue;
        if (first.location !== 'board' || second.location !== 'board')
            continue;
        if (first.placement.layer !== second.placement.layer)
            continue;
        eligible.push({
            groupId: group.definition.id,
            layer: first.placement.layer,
            first,
            second,
        });
    }
    eligible.sort((a, b) => {
        if (a.layer !== b.layer)
            return b.layer - a.layer;
        return compareGroupIds(a.groupId, b.groupId);
    });
    return eligible.slice(0, limit).map(entry => ({
        groupId: entry.groupId,
        layer: entry.layer,
        blocks: [copyTargetBlock(entry.first), copyTargetBlock(entry.second)],
    }));
}

},
"Game/Config/ArenaConfig":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ARENA_PROFILE = exports.ARENA_POLICY = void 0;
exports.generateArenaLevel = generateArenaLevel;
const DifficultyProfiles_1 = require("./DifficultyProfiles");
const GeneratedLevel_1 = require("./GeneratedLevel");
const EnergyPolicy_1 = require("../Domain/EnergyPolicy");
/** 首版：180张、10分钟、每局1体力；吃碰杠与8秒连击计分见Domain/ArenaScoring。 */
exports.ARENA_POLICY = { tiles: 180, roundSeconds: 600, energyMax: EnergyPolicy_1.ENERGY_POLICY.max, entryCost: 1, titleWins: 10 };
exports.ARENA_PROFILE = { ...DifficultyProfiles_1.DIFFICULTY_PROFILES[2], tiles: 180 };
function generateArenaLevel(seed, roundId) {
    const generated = (0, GeneratedLevel_1.generateLevel)(2, seed, exports.ARENA_PROFILE);
    return { ...generated, level: { ...generated.level,
            contentVersion: generated.level.contentVersion + ':arena-v2-score1:' + roundId } };
}

},
"Game/Config/DifficultyProfiles":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TUTORIAL_PROFILE = exports.DIFFICULTY_PROFILES = exports.LEVEL_POLICY = void 0;
exports.chooseDifficulty = chooseDifficulty;
/** 中文注释：无限关卡的可调初值，不把牌数等同于解题难度。上限只能是108的1～3副。 */
exports.LEVEL_POLICY = { maxTiles: 324, roundSeconds: 360, version: 'endless-v10' };
exports.DIFFICULTY_PROFILES = [
    { tier: 0, tiles: 48, gapRatio: 0, backRatio: 0, edgeRatio: 0, scatter: .15, angle: 24 },
    { tier: 1, tiles: 72, gapRatio: .15, backRatio: .05, edgeRatio: .05, scatter: .35, angle: 25 },
    { tier: 2, tiles: 108, gapRatio: .30, backRatio: .10, edgeRatio: .08, scatter: .55, angle: 26 },
    { tier: 3, tiles: 216, gapRatio: .40, backRatio: .15, edgeRatio: .10, scatter: .75, angle: 28 },
    { tier: 4, tiles: 324, gapRatio: .50, backRatio: .20, edgeRatio: .10, scatter: 1, angle: 30 },
];
/** 第一关只练一手：两吃、两碰与一对将，全部明牌。 */
exports.TUTORIAL_PROFILE = { tier: 0, tiles: 14, gapRatio: 0, backRatio: 0, edgeRatio: 0, scatter: 0, angle: 6 };
/** 关卡持续递增，十关一波；长期达到难度平台后仍有缓和关，不无限增加实体。 */
function chooseDifficulty(level, history = [], maxTiles = exports.LEVEL_POLICY.maxTiles) {
    if (!Number.isSafeInteger(level) || level < 1 || ![108, 216, 324].includes(maxTiles))
        throw Error('Invalid level policy');
    if (level === 1)
        return { ...exports.TUTORIAL_PROFILE };
    // 第二关从48张起步；局内冻结模板，后续十关一波逐渐提高，保留缓和关。
    const wave = [0, 1, 1, 1, 1, 2, 2, 1, 2, 1], index = level - 2;
    const base = Math.min(4, Math.floor(index / 20) + wave[index % 10]);
    const recent = history.filter(h => h.level > 1).slice(-3), pace = recent.map(h => h.seconds / Math.max(1, h.moves));
    // 中文注释：比较每次有效取牌的用时；仅同档有效完成样本，至少三局且两次明显偏离才调一档。
    const comparable = recent.length === 3 && recent.every(h => h.tier === base && h.seconds > 0 && h.seconds <= 360 && h.moves > 0);
    const offset = comparable ? (pace.filter(p => p < 1.8).length >= 2 ? 1 : pace.filter(p => p > 5).length >= 2 ? -1 : 0) : 0;
    const p = exports.DIFFICULTY_PROFILES[Math.max(0, Math.min(4, base + offset))];
    return { ...p, tiles: Math.min(p.tiles, maxTiles), scatter: Math.min(1, p.scatter + Math.min(.12, index * .008)) };
}

},
"Game/Config/GeneratedLevel":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateLevel = generateLevel;
const CardTypes_1 = require("../Domain/CardTypes");
const MahjongGeometry_1 = require("../Domain/MahjongGeometry");
const EndgamePlanner_1 = require("../Domain/EndgamePlanner");
const DifficultyProfiles_1 = require("./DifficultyProfiles");
/** 中文注释：显式种子驱动，不读取墙钟/随机全局；同参数必得同关。 */
function generateLevel(levelNumber, seed, profile = (0, DifficultyProfiles_1.chooseDifficulty)(levelNumber)) {
    const tutorial = levelNumber === 1;
    if (tutorial)
        profile = { ...DifficultyProfiles_1.TUTORIAL_PROFILE };
    if (!Number.isInteger(seed) || !Number.isSafeInteger(levelNumber) || levelNumber < 1 || (!tutorial && (profile.tiles % 12 || profile.tiles < 48)) || profile.tiles > DifficultyProfiles_1.LEVEL_POLICY.maxTiles)
        throw Error('Invalid generation input');
    let state = seed >>> 0;
    const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    } return a; };
    const deckCount = Math.ceil(profile.tiles / 108);
    const chunks = [];
    // 每个12张小包保持三种牌各4张；吃、碰、杠都能自然生成，不靠运行时改牌制造杠。
    for (let deck = 0; deck < deckCount; deck++) {
        const modes = shuffle(['kong', 'pung', 'pung', 'pung', 'chi', 'chi', 'chi', 'chi', 'chi']);
        let index = 0;
        for (const suit of CardTypes_1.SUITS)
            for (const start of [1, 4, 7]) {
                const c = [0, 1, 2].map(i => ({ suit, rank: (start + i) })), mode = modes[index++], chunk = [];
                if (mode === 'kong')
                    for (const card of c)
                        chunk.push([card, card, card, card]);
                else {
                    if (mode === 'pung')
                        for (const card of c)
                            chunk.push([card, card, card]);
                    else
                        for (let i = 0; i < 3; i++)
                            chunk.push([c[0], c[1], c[2]]);
                    chunk.push([c[0], c[1], c[2]]);
                }
                chunks.push(chunk);
            }
    }
    const chosen = shuffle(chunks).slice(0, profile.tiles / 12);
    // 教学关保留吃/碰/杠机会；只交换完整等库存包，不改变每种牌四张的库存约束。
    if (levelNumber <= 3 && !tutorial) {
        for (const kind of ['kong', 'pung']) {
            const matches = (chunk) => kind === 'kong' ? chunk[0].length === 4 : chunk[0][0].rank === chunk[0][1].rank && chunk[0].length === 3;
            if (!chosen.some(matches)) {
                const candidate = chunks.find(c => matches(c) && !chosen.includes(c));
                if (candidate) {
                    const replace = chosen.findIndex(c => c[0].length === 3 && c[0][0].rank !== c[0][1].rank);
                    if (replace >= 0)
                        chosen[replace] = candidate;
                }
            }
        }
    }
    // 中文注释：教学只用14张完成一次真实胡牌，不靠自动清牌或特殊胜负规则。
    const c = (suit, rank) => ({ suit, rank });
    const selected = tutorial ? [
        [c('wan', 1), c('wan', 2), c('wan', 3)], [c('tong', 4), c('tong', 5), c('tong', 6)],
        [c('tiao', 3), c('tiao', 3), c('tiao', 3)], [c('wan', 7), c('wan', 7), c('wan', 7)],
        [c('tong', 8), c('tong', 8)],
    ] : shuffle(chosen.flat());
    const sequenceIndices = shuffle(selected.map((c, i) => c.length === 3 && c[0].rank !== c[1].rank ? i : -1).filter(i => i >= 0));
    const gaps = new Set(sequenceIndices.slice(0, Math.min(sequenceIndices.length, Math.round(selected.reduce((n, c) => n + (c.length === 4 ? 2 : 1), 0) * profile.gapRatio))));
    const blocks = [], groups = [], raw = [];
    const concealed = {};
    const serial = (p, n) => p + String(n + 1).padStart(2, '0');
    selected.forEach((cards, i) => {
        const group = serial('G', i), one = serial('B', i * 2), two = serial('B', i * 2 + 1), same = cards[0].rank === cards[1].rank, gap = gaps.has(i);
        const kong = cards.length === 4;
        const pair = cards.length === 2;
        if (pair)
            blocks.push({ id: one, groupId: group, kind: 'single', cards: [cards[0]] }, { id: two, groupId: group, kind: 'single', cards: [cards[1]] });
        else if (kong)
            blocks.push({ id: one, groupId: group, kind: 'identicalPair', cards: [cards[0], cards[1]] }, { id: two, groupId: group, kind: 'identicalPair', cards: [cards[2], cards[3]] });
        else
            blocks.push({ id: one, groupId: group, kind: 'single', cards: [cards[gap ? 1 : 0]] }, { id: two, groupId: group, kind: same ? 'identicalPair' : gap ? 'gapPair' : 'sequencePair', cards: [cards[gap ? 0 : 1], cards[2]] });
        groups.push({ id: group, blockIds: [one, two] });
        const layer = Math.floor(i / 12), slot = i % 12, row = Math.floor(slot / 2), col = slot % 2;
        const jitter = () => (next() - .5) * (28 + 24 * profile.scatter);
        const y = 245 + row * 124 + (col ? 16 : -8) + jitter(), depth = layer * 105 + slot * 5 + 72;
        for (const [id, count, x] of [[one, kong ? 2 : 1, 94 + col * 290], [two, pair ? 1 : 2, 226 + col * 290]]) {
            const pose = { id, count, x: x + jitter(), y: y + jitter(), width: 86, angle: (next() - .5) * 2 * profile.angle, tilt: -30 - next() * 12, depth, joined: count === 2 };
            raw.push(pose);
        }
    });
    // 同层对所有尺寸的块一起分配落点，不再把联牌固定在单牌旁。
    // 牌面、组、数量先确定；只交换空间槽位。局部代价抑制同面扎堆，独立联牌内部的对子不受罚。
    const byBlock = new Map(blocks.map(b => [b.id, b]));
    const spread = (poses) => {
        if (tutorial)
            return poses.map((p, i) => ({ ...p, x: i % 2 ? 445 : 230, y: 295 + Math.floor(i / 2) * 130, angle: (next() - .5) * 12, tilt: -32, depth: 120 - Math.floor(i / 2) * 16 }));
        const assigned = [];
        for (let start = 0; start < poses.length; start += 24) {
            const layer = poses.slice(start, start + 24), count = layer.length;
            // 尾层也均匀铺满石台；列行交错，不把最后几张挤到左上角。
            const slots = shuffle(Array.from({ length: 24 }, (_, i) => i)).slice(0, count).map(slot => ({
                x: 100 + (slot % 4) * 146 + (next() - .5) * (14 + 18 * profile.scatter),
                y: 255 + Math.floor(slot / 4) * 125 + (next() - .5) * (18 + 18 * profile.scatter),
            }));
            const order = shuffle(layer.slice());
            for (const p of order) {
                const def = byBlock.get(p.id), keys = new Set(def.cards.map(CardTypes_1.cardKey));
                let best = 0, cost = Infinity;
                slots.forEach((slot, i) => {
                    let penalty = next() * .3;
                    for (const old of assigned) {
                        const distance = Math.hypot(slot.x - old.x, slot.y - old.y), other = byBlock.get(old.id);
                        if (distance > 240)
                            continue;
                        const same = other.cards.some(card => keys.has((0, CardTypes_1.cardKey)(card)));
                        // 跨层也计区域堆积，但同层相邻重复受到更强惩罚。
                        const weight = Math.abs((p.depth ?? 0) - (old.depth ?? 0)) < 110 ? 1 : .35;
                        if (same)
                            penalty += weight * Math.max(0, 1 - distance / 240) * 7;
                        if (other.groupId === def.groupId) {
                            const preferred = 140 + 220 * profile.scatter;
                            penalty += Math.max(0, 1 - distance / preferred) * (1 + profile.scatter * 4);
                        }
                    }
                    if (penalty < cost) {
                        cost = penalty;
                        best = i;
                    }
                });
                assigned.push({ ...p, ...slots.splice(best, 1)[0] });
            }
        }
        const byId = new Map(assigned.map(p => [p.id, p]));
        return poses.map(p => byId.get(p.id));
    };
    const distributed = spread(raw);
    raw.splice(0, raw.length, ...distributed);
    const hidden = shuffle(raw.map((_, i) => i));
    const backSingle = hidden.findIndex(index => raw[index].count === 1);
    if (backSingle >= 0)
        [hidden[0], hidden[backSingle]] = [hidden[backSingle], hidden[0]];
    // 常规关至少保留一个翻面目标；教学关全部明牌。
    const backs = tutorial ? 0 : Math.max(backSingle >= 0 ? 1 : 0, Math.round(raw.length * profile.backRatio));
    const edges = Math.round(raw.length * profile.edgeRatio);
    hidden.forEach((index, i) => { if (i >= backs + edges)
        return; const p = raw[index], pose = i < backs ? 'back' : 'edge'; concealed[p.id] = pose; raw[index] = { ...p, tilt: pose === 'back' ? 151 : 75 }; });
    const geometry = new MahjongGeometry_1.MahjongGeometry(raw.map(p => ({ ...p, ...(0, MahjongGeometry_1.containPilePose)({ ...p, depth: p.depth ?? 0 }, p.count, { left: 28, right: 622, top: 184, bottom: 978 }) })), { left: 28, right: 622, top: 184, bottom: 978 });
    const placements = blocks.map((b, i) => ({ blockId: b.id, x: 360, y: 480, layer: Math.floor(i / 24) + 1, blockedBy: [], coveredBy: [], pile: geometry.getPose(b.id) }));
    const level = { id: 'level-' + levelNumber, contentVersion: DifficultyProfiles_1.LEVEL_POLICY.version + '-' + (seed >>> 0) + '-p' + [profile.tier, profile.tiles, profile.gapRatio, profile.backRatio, profile.edgeRatio, profile.scatter, profile.angle].join('_'), ensureSolvableAfterWin: true,
        generation: { tutorial, levelNumber, seed, difficulty: profile.tier, tileCount: profile.tiles, deckCount, profile: { ...profile } }, concealedBlocks: concealed, blocks, groups, placements };
    const byId = new Map(placements.map(p => [p.blockId, p]));
    const initial = { phase: 'Collecting', blocks: blocks.map(definition => ({ definition, placement: byId.get(definition.id), location: 'board', enterOrder: null })),
        groups: groups.map(definition => ({ definition, integrity: 'intact', everBroken: false })), bufferIds: [], melds: [], logicalLocks: [],
        inventory: { blockIds: blocks.map(b => b.id), groupIds: groups.map(g => g.id), totalTiles: profile.tiles, maxCopies: deckCount * 4 } };
    const route = (0, EndgamePlanner_1.findGroupClearingRoute)(initial);
    if (!route)
        throw Error('Generated layout has no verified route; seed=' + seed);
    return { level, route, profile };
}

},
"Game/Config/Level888":function(module,exports,require){
"use strict";
/**
 * 固定关 888 的唯一数据源。
 * 严格转录 MVP_FINAL §7.1／§7.2：16 组、32 块、48 张，逐块坐标与 blockedBy。
 * 本文件只保存静态数据，不生成随机布局，也不包含玩法、物理或 UI 参数。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LEVEL_888 = void 0;
const MahjongLayout888_1 = require("./MahjongLayout888");
const LEVEL_DATA_888 = {
    id: '888',
    contentVersion: '888-v15',
    concealedBlocks: MahjongLayout888_1.CONCEALED_888,
    // 负责人批准结构修复：胡牌事务内验证完整清除路线。
    ensureSolvableAfterWin: true,
    blocks: [
        { id: 'B01', groupId: 'G01', kind: 'single', cards: [{ suit: 'tong', rank: 1 }] },
        { id: 'B02', groupId: 'G01', kind: 'identicalPair', cards: [{ suit: 'tong', rank: 1 }, { suit: 'tong', rank: 1 }] },
        { id: 'B03', groupId: 'G02', kind: 'single', cards: [{ suit: 'tong', rank: 2 }] },
        { id: 'B04', groupId: 'G02', kind: 'identicalPair', cards: [{ suit: 'tong', rank: 2 }, { suit: 'tong', rank: 2 }] },
        { id: 'B05', groupId: 'G03', kind: 'single', cards: [{ suit: 'tong', rank: 3 }] },
        { id: 'B06', groupId: 'G03', kind: 'identicalPair', cards: [{ suit: 'tong', rank: 3 }, { suit: 'tong', rank: 3 }] },
        { id: 'B07', groupId: 'G04', kind: 'identicalPair', cards: [{ suit: 'tong', rank: 4 }, { suit: 'tong', rank: 4 }] },
        { id: 'B08', groupId: 'G04', kind: 'identicalPair', cards: [{ suit: 'tong', rank: 4 }, { suit: 'tong', rank: 4 }] },
        { id: 'B09', groupId: 'G05', kind: 'single', cards: [{ suit: 'tong', rank: 5 }] },
        { id: 'B10', groupId: 'G05', kind: 'single', cards: [{ suit: 'tong', rank: 5 }] },
        { id: 'B11', groupId: 'G06', kind: 'single', cards: [{ suit: 'wan', rank: 6 }] },
        { id: 'B12', groupId: 'G06', kind: 'sequencePair', cards: [{ suit: 'wan', rank: 7 }, { suit: 'wan', rank: 8 }] },
        { id: 'B13', groupId: 'G07', kind: 'single', cards: [{ suit: 'wan', rank: 7 }] },
        { id: 'B14', groupId: 'G07', kind: 'sequencePair', cards: [{ suit: 'wan', rank: 8 }, { suit: 'wan', rank: 9 }] },
        { id: 'B15', groupId: 'G08', kind: 'single', cards: [{ suit: 'tiao', rank: 6 }] },
        { id: 'B16', groupId: 'G08', kind: 'identicalPair', cards: [{ suit: 'tiao', rank: 6 }, { suit: 'tiao', rank: 6 }] },
        { id: 'B17', groupId: 'G09', kind: 'single', cards: [{ suit: 'tiao', rank: 7 }] },
        { id: 'B18', groupId: 'G09', kind: 'identicalPair', cards: [{ suit: 'tiao', rank: 7 }, { suit: 'tiao', rank: 7 }] },
        { id: 'B19', groupId: 'G10', kind: 'single', cards: [{ suit: 'tiao', rank: 1 }] },
        { id: 'B20', groupId: 'G10', kind: 'sequencePair', cards: [{ suit: 'tiao', rank: 2 }, { suit: 'tiao', rank: 3 }] },
        { id: 'B21', groupId: 'G11', kind: 'single', cards: [{ suit: 'wan', rank: 2 }] },
        { id: 'B22', groupId: 'G11', kind: 'sequencePair', cards: [{ suit: 'wan', rank: 3 }, { suit: 'wan', rank: 4 }] },
        { id: 'B23', groupId: 'G12', kind: 'single', cards: [{ suit: 'wan', rank: 3 }] },
        { id: 'B24', groupId: 'G12', kind: 'sequencePair', cards: [{ suit: 'wan', rank: 4 }, { suit: 'wan', rank: 5 }] },
        { id: 'B25', groupId: 'G13', kind: 'single', cards: [{ suit: 'tiao', rank: 9 }] },
        { id: 'B26', groupId: 'G13', kind: 'identicalPair', cards: [{ suit: 'tiao', rank: 9 }, { suit: 'tiao', rank: 9 }] },
        { id: 'B27', groupId: 'G14', kind: 'single', cards: [{ suit: 'wan', rank: 1 }] },
        { id: 'B28', groupId: 'G14', kind: 'sequencePair', cards: [{ suit: 'wan', rank: 2 }, { suit: 'wan', rank: 3 }] },
        { id: 'B29', groupId: 'G15', kind: 'single', cards: [{ suit: 'tiao', rank: 4 }] },
        { id: 'B30', groupId: 'G15', kind: 'sequencePair', cards: [{ suit: 'tiao', rank: 5 }, { suit: 'tiao', rank: 6 }] },
        { id: 'B31', groupId: 'G16', kind: 'single', cards: [{ suit: 'wan', rank: 7 }] },
        { id: 'B32', groupId: 'G16', kind: 'sequencePair', cards: [{ suit: 'wan', rank: 8 }, { suit: 'wan', rank: 9 }] },
    ],
    groups: [
        { id: 'G01', blockIds: ['B01', 'B02'] },
        { id: 'G02', blockIds: ['B03', 'B04'] },
        { id: 'G03', blockIds: ['B05', 'B06'] },
        { id: 'G04', blockIds: ['B07', 'B08'] },
        { id: 'G05', blockIds: ['B09', 'B10'] },
        { id: 'G06', blockIds: ['B11', 'B12'] },
        { id: 'G07', blockIds: ['B13', 'B14'] },
        { id: 'G08', blockIds: ['B15', 'B16'] },
        { id: 'G09', blockIds: ['B17', 'B18'] },
        { id: 'G10', blockIds: ['B19', 'B20'] },
        { id: 'G11', blockIds: ['B21', 'B22'] },
        { id: 'G12', blockIds: ['B23', 'B24'] },
        { id: 'G13', blockIds: ['B25', 'B26'] },
        { id: 'G14', blockIds: ['B27', 'B28'] },
        { id: 'G15', blockIds: ['B29', 'B30'] },
        { id: 'G16', blockIds: ['B31', 'B32'] },
    ],
    placements: [
        { blockId: 'B01', x: 64, y: 160, layer: 3, blockedBy: [] },
        { blockId: 'B02', x: 188, y: 160, layer: 3, blockedBy: [] },
        { blockId: 'B03', x: 396, y: 160, layer: 3, blockedBy: [] },
        { blockId: 'B04', x: 520, y: 160, layer: 3, blockedBy: [] },
        { blockId: 'B05', x: 64, y: 300, layer: 3, blockedBy: [] },
        { blockId: 'B06', x: 188, y: 300, layer: 3, blockedBy: [] },
        { blockId: 'B07', x: 396, y: 300, layer: 3, blockedBy: [] },
        { blockId: 'B08', x: 520, y: 300, layer: 3, blockedBy: [] },
        { blockId: 'B09', x: 220, y: 440, layer: 3, blockedBy: [] },
        { blockId: 'B10', x: 380, y: 440, layer: 3, blockedBy: [] },
        { blockId: 'B11', x: 64, y: 300, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B12', x: 188, y: 300, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B13', x: 396, y: 300, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B14', x: 520, y: 300, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B15', x: 64, y: 440, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B16', x: 188, y: 440, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B17', x: 396, y: 440, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B18', x: 520, y: 440, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B19', x: 220, y: 580, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B20', x: 380, y: 580, layer: 2, blockedBy: ['G01', 'G02', 'G03', 'G04', 'G05'] },
        { blockId: 'B21', x: 64, y: 440, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B22', x: 188, y: 440, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B23', x: 396, y: 440, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B24', x: 520, y: 440, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B25', x: 64, y: 580, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B26', x: 188, y: 580, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B27', x: 396, y: 580, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B28', x: 520, y: 580, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B29', x: 64, y: 720, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B30', x: 188, y: 720, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B31', x: 396, y: 720, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
        { blockId: 'B32', x: 520, y: 720, layer: 1, blockedBy: ['G06', 'G07', 'G08', 'G09', 'G10'] },
    ],
};
/** 当前规则只认实际直接盖牌；blockedBy旧组表保留作历史元数据，不参与v4可选性。 */
exports.LEVEL_888 = { ...LEVEL_DATA_888, placements: LEVEL_DATA_888.placements.map(p => ({ ...p, pile: MahjongLayout888_1.GEOMETRY_888.getPose(p.blockId), coveredBy: Array.from(MahjongLayout888_1.COVERING_888.get(p.blockId) ?? []) })) };

},
"Game/Config/MahjongLayout888":function(module,exports,require){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COVERING_888 = exports.GEOMETRY_888 = exports.RAW_PILE_888 = exports.CONCEALED_888 = exports.PILE_TABLE = void 0;
const MahjongGeometry_1 = require("../Domain/MahjongGeometry");
/** 中文注释：888-v4的权威形体布局；模型和直接遮挡共用，改摆位须重验规则/回放。 */
const ARRANGEMENT = [
    [91, 304, -12], [270, 232, 16], [550, 300, 10], [420, 394, -18],
    [135, 488, 18], [260, 588, 8], [478, 650, -15], [180, 810, 14], [363, 870, -9], [540, 929, 9],
    [90, 380, 11], [265, 330, -16], [536, 446, -12], [400, 506, 15],
    [100, 630, -18], [270, 726, -12], [540, 765, 20], [420, 820, 16], [135, 948, -10], [355, 970, 7],
    [95, 245, 18], [271, 265, -8], [550, 360, -8], [415, 420, 12],
    [100, 540, 10], [230, 600, -10], [540, 615, 12], [435, 700, 12],
    [100, 785, -12], [260, 850, -14], [548, 924, -13], [420, 936, -7],
];
const COUNTS = [1, 2, 1, 2, 1, 2, 2, 2, 1, 1, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2];
exports.PILE_TABLE = { left: 16, right: 628, top: 156, bottom: 1004, cardWidth: 86, cameraZ: 40 };
const ORDER = [...Array.from({ length: 12 }, (_, i) => i + 20), ...Array.from({ length: 10 }, (_, i) => i + 10), ...Array.from({ length: 10 }, (_, i) => i)];
exports.CONCEALED_888 = { B19: 'back', B25: 'back', B31: 'edge' };
exports.RAW_PILE_888 = ORDER.map(i => ({ id: 'B' + String(i + 1).padStart(2, '0'), x: ARRANGEMENT[i][0], y: ARRANGEMENT[i][1], angle: ARRANGEMENT[i][2], tilt: exports.CONCEALED_888['B' + String(i + 1).padStart(2, '0')] === 'back' ? 148 : exports.CONCEALED_888['B' + String(i + 1).padStart(2, '0')] === 'edge' ? 72 : -30 - (i % 3) * 2, width: exports.PILE_TABLE.cardWidth, count: COUNTS[i] }));
exports.GEOMETRY_888 = new MahjongGeometry_1.MahjongGeometry(exports.RAW_PILE_888, exports.PILE_TABLE);
exports.COVERING_888 = exports.GEOMETRY_888.coveringGraph();

},
"Game/Config/PresentationConfig":function(module,exports,require){
"use strict";
/**
 * 表现常量（无 cc 类型）。
 * 仅保存尺寸、颜色、动画与物理预算；不包含任何规则、牌池、关卡坐标或胜负判定。
 * 具体相机/Layer 在引擎接入批次按真实环境调整，调整这些数值不得改变玩法结果。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRESENTATION_CONFIG = exports.CAMERA = exports.BLOCK_3D = exports.UI_LAYOUT = exports.PHYSICS_BUDGET = exports.TIMING = exports.COLORS = exports.BLOCK_VISUALS = exports.DESIGN_SIZE = void 0;
exports.DESIGN_SIZE = {
    width: 720,
    height: 1280,
};
/** MVP_FINAL §7.2 的 Block 显示框尺寸；厚度只是首版视觉预算。 */
exports.BLOCK_VISUALS = {
    singleWidth: 64,
    doubleWidth: 132,
    height: 88,
    thickness: 12,
};
exports.COLORS = {
    background: '#0F1419',
    table: '#1B2430',
    blockFace: '#F5F5F5',
    blockEdge: '#BFC7D5',
    blockText: '#1A1A1A',
    selectableOutline: '#39D98A',
    tenpaiMatchOutline: '#FFC857',
    winningPairOutline: '#FF7A45',
    lockedOverlay: '#66707D',
    ultimate: '#FF5C8A',
    resultWin: '#39D98A',
    resultLost: '#FF6B6B',
    panel: '#141B24',
    panelEdge: '#3A4757',
    slot: '#0C1118',
    slotEdge: '#3A4757',
    text: '#EAF0F7',
    textDim: '#9DA9B8',
    wanText: '#E05A4F',
    tongText: '#3E86C8',
    tiaoText: '#45A86B',
    warn: '#FFB454',
};
exports.TIMING = {
    moveMs: 180,
    fadeMs: 220,
    ultimateBurstMs: 420,
    resultPanelDelayMs: 1500,
};
/** 轻 3D 视觉替身的硬预算；超限时按架构约定降级，不影响规则。 */
exports.PHYSICS_BUDGET = {
    maxDynamicBodies: 12,
    maxUltimateGroups: 5,
    /** 单次刚体替身的最长寿命；毫秒，不是物理步数。 */
    physicsProxyTimeoutMs: 900,
    /** 包含非刚体表现的单次效果总时限；到期必须收尾。 */
    effectTimeoutMs: 1500,
};
const DESIGN_PIXELS_PER_WORLD_UNIT = 100;
/**
 * R0 负责人批准的 UI 分区（设计像素，左上原点）。
 * 本单明确为 840～960 计番区、980～1130 七槽；以本单为准。
 */
exports.UI_LAYOUT = {
    header: { top: 0, bottom: 120 },
    board: { top: 120, bottom: 800 },
    meld: { top: 840, bottom: 960 },
    buffer: { top: 980, bottom: 1130 },
    footer: { top: 1160, bottom: 1280 },
    margin: 20,
    meldSlots: 4,
    bufferSlots: 8,
    restart: { x: 612, y: 58, width: 88, height: 44 },
};
/** 3D 白膜牌参数，单位为设计像素；运行时按内容缩放换算世界单位。 */
exports.BLOCK_3D = {
    thickness: 12,
    layerSpacing: 35,
    tiltDegrees: 8,
};
exports.CAMERA = {
    /** 设计像素 / 世界单位；64×88 设计框对应 0.64×0.88 世界尺寸。 */
    designPixelsPerWorldUnit: DESIGN_PIXELS_PER_WORLD_UNIT,
    /**
     * 基准画布下的世界半高，对应 Cocos 3.8.8 Camera.orthoHeight。
     * 1280 / 100 / 2 = 6.4；不是像素高度或世界全高。
     * 引擎接入时 TableProjector 根据实际内容视口/安全区重新计算并验证往返投影。
     */
    orthoHalfHeightWorld: exports.DESIGN_SIZE.height / DESIGN_PIXELS_PER_WORLD_UNIT / 2,
};
exports.PRESENTATION_CONFIG = {
    designSize: exports.DESIGN_SIZE,
    block: exports.BLOCK_VISUALS,
    colors: exports.COLORS,
    timing: exports.TIMING,
    physics: exports.PHYSICS_BUDGET,
    camera: exports.CAMERA,
};

},
"Game/Config/RecommendedSolution888":function(module,exports,require){
"use strict";
/**
 * 固定关 888 的推荐操作顺序转录。
 * 只记录 MVP_FINAL §7.3 的 BlockID 数据，不包含胜负判定、不强制通关，也不代表本批已验证其可解性。
 * 逐步可解性由当前v4会话和引擎实际回归验证。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RECOMMENDED_SOLUTION_888 = void 0;
/** v4几何遮挡：先拿直接上盖B26/B28/B32，腾出B25/B27/B30/B31；不绕过canSelect。 */
exports.RECOMMENDED_SOLUTION_888 = [
    'B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10',
    'B21', 'B22', 'B23', 'B24', 'B26', 'B25', 'B28', 'B27', 'B32', 'B31', 'B30', 'B29',
];

}};const cache={};function load(id,from=""){const key=id.startsWith(".")?path.normalize(path.join(path.dirname(from),id)):id;if(!modules[key])throw Error("Unknown rule module: "+key);if(cache[key])return cache[key].exports;const m={exports:{}};cache[key]=m;modules[key](m,m.exports,n=>load(n,key));return m.exports;}module.exports={GameSession:load("Game/Application/GameSession").GameSession,generateArenaLevel:load("Game/Config/ArenaConfig").generateArenaLevel};

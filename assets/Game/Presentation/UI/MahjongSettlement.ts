import type { GameEvent } from '../../Application/GameEvent';
import type { AcceptedCommand } from '../../Application/GameSession';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import { COMBO_FX_SECONDS } from './MahjongFxTimeline';

export type SettlementStage = 'source' | 'buffer' | 'effect' | 'landing' | 'clear' | 'done';
type SettlementEvent = Extract<GameEvent, { kind: 'combination-resolved' | 'ultimate-resolved' }>;
type Buffer = GameSnapshot['buffer'];
type Melds = GameSnapshot['melds'];

/** 将已提交的入槽位置还原给飞牌／分拍展示；不重新决定规则组合。 */
export function selectedBuffer(before: GameSnapshot, result: AcceptedCommand): Buffer {
    const selected = result.events.find(e => e.kind === 'block-selected');
    const entry = selected && before.board.find(b => b.definition.id === selected.payload.blockId);
    if (!entry || !selected) return before.buffer;
    const index = selected.payload.bufferIndex ?? before.buffer.length;
    const buffer = [...before.buffer.slice(0, index), {
        blockId: entry.definition.id, cards: entry.definition.cards,
        startSlot: 0, slotCount: entry.definition.cards.length as 1 | 2,
    }, ...before.buffer.slice(index)];
    let slot = 0;
    return buffer.map(block => { const placed = {...block, startSlot:slot}; slot += block.slotCount; return placed; });
}

interface Beat {
    readonly event: SettlementEvent;
    readonly bufferBefore: Buffer;
    readonly bufferAfter: Buffer;
    readonly meldsBefore: Melds;
    readonly meldsAfter: Melds;
}

/** 只读已提交的事实。一个事务内也按事件顺序播放，最后一副落槽后才展示胡牌。 */
export class MahjongSettlement {
    stage: SettlementStage = 'source';
    age = 0;
    private index = 0;
    private readonly beats: readonly Beat[];
    readonly removed;

    constructor(readonly before: GameSnapshot, readonly result: AcceptedCommand) {
        const selected = result.events.find(e => e.kind === 'block-selected');
        const entry = selected && before.board.find(b => b.definition.id === selected.payload.blockId);
        let buffer: Buffer = selectedBuffer(before, result);
        let melds = before.melds;
        const beats: Beat[] = [];
        for (const event of result.events) {
            if (event.kind === 'combination-resolved') {
                const { meld, counted } = event.payload;
                const after = buffer.filter(b => !meld.blockIds.includes(b.blockId));
                const nextMelds = counted ? [...melds, meld] : melds;
                beats.push({ event, bufferBefore: buffer, bufferAfter: after, meldsBefore: melds, meldsAfter: nextMelds });
                buffer = after;
                melds = nextMelds;
            } else if (event.kind === 'ultimate-resolved') {
                const pair = event.payload.hand.pair;
                const cleared = new Set(Array.from(pair.blockIds).concat(event.payload.pairCleanup.map(c => c.blockId)));
                beats.push({ event, bufferBefore: buffer, bufferAfter: buffer.filter(b => !cleared.has(b.blockId)),
                    meldsBefore: event.payload.hand.melds, meldsAfter: [] });
            } else if (event.kind === 'endgame-planned') {
                for (const change of event.payload.changes) {
                    buffer = buffer.map(b => b.blockId === change.blockId ? { ...b, cards: change.after.cards } : b);
                }
            }
        }
        this.beats = beats;
        const survivors = new Set(result.snapshot.board.map(b => b.definition.id));
        const hu = beats.find(b => b.event.kind === 'ultimate-resolved')?.event;
        const positions = hu?.kind === 'ultimate-resolved'
            ? new Map(hu.payload.targets.flatMap(t => t.blocks).map(b => [b.definition.id, b.placement]))
            : new Map();
        this.removed = before.board.filter(b => b !== entry && !survivors.has(b.definition.id))
            .map(b => ({ ...b, placement: positions.get(b.definition.id) ?? b.placement }));
    }

    get event(): SettlementEvent { return this.beats[this.index].event; }
    /** 本次演出的这副牌是否恰好到达擂台十连击；同一事务内可能连续合成多副。 */
    get isTenthArenaComboBeat(): boolean {
        if (this.before.mode !== 'arena' || this.event.kind !== 'combination-resolved') return false;
        let count = this.before.arenaScore?.comboCount ?? 0;
        for (let i = 0; i <= this.index; i++) if (this.beats[i].event.kind === 'combination-resolved') count++;
        return count === 10;
    }
    get effectSnapshot(): GameSnapshot {
        return { ...this.result.snapshot, melds: this.beats[this.index].meldsAfter };
    }
    cardsForEffect(id: string) {
        return this.beats[this.index].bufferBefore.find(b => b.blockId === id)?.cards;
    }

    update(dt: number, flightDone: boolean, effectDone = true): boolean {
        if (!Number.isFinite(dt) || dt <= 0 || this.stage === 'done') return false;
        const event = this.event;
        this.age += Math.min(dt, .1);
        if (this.stage === 'source') {
            if (!flightDone) return false;
            this.stage = 'buffer';
        } else if (this.stage === 'buffer') {
            if (this.age < .045) return false;
            this.stage = 'effect';
        } else if (this.stage === 'effect') {
            const hu = event.kind === 'ultimate-resolved';
            if (!effectDone || this.age < (hu ? COMBO_FX_SECONDS.hu : COMBO_FX_SECONDS[event.payload.meld.kind])) return false;
            this.stage = hu ? 'clear' : 'landing';
        } else {
            if (this.age < (this.stage === 'clear' ? .70 : .26)) return false;
            if (this.index + 1 < this.beats.length) {
                this.index++;
                this.stage = 'buffer';
            } else {
                this.stage = 'done';
            }
        }
        this.age = 0;
        return true;
    }

    get bufferForDisplay(): Buffer {
        if (this.stage === 'source') return this.before.buffer;
        if (this.stage === 'buffer') return this.beats[this.index].bufferBefore;
        return this.beats[this.index].bufferAfter;
    }

    get meldsForDisplay(): Melds {
        const beat = this.beats[this.index];
        if (this.stage === 'source') return this.before.melds;
        if (this.stage === 'buffer' || this.stage === 'effect' && beat.event.kind === 'combination-resolved') {
            return beat.meldsBefore;
        }
        return beat.meldsAfter;
    }

    get snapshot(): GameSnapshot {
        return composeSettlementSnapshot(this.result.snapshot, this.stage === 'done' ? [] : [this]);
    }
}

/** 等候中的事务只保留待清除的桌牌。底槽与凑副由队首演出控制，规则仍使用最新快照。 */
export function composeSettlementSnapshot(committed: GameSnapshot, jobs: readonly MahjongSettlement[]): GameSnapshot {
    const head = jobs[0];
    if (!head) return committed;
    const board = [...committed.board];
    const ids = new Set(board.map(b => b.definition.id));
    for (const job of jobs) {
        for (const block of job.removed) {
            if (ids.has(block.definition.id)) continue;
            ids.add(block.definition.id);
            board.push(block);
        }
    }
    const buffer: Buffer[number][] = [];
    let occupiedSlots = 0;
    const seen = new Set<string>();
    // 队首入槽时优先保留真实槽序。其余空格可显示后续仍在槽内的牌。
    const shown = head.stage === 'source' || head.stage === 'buffer' ? head.bufferForDisplay : [];
    for (const block of [...shown, ...committed.buffer]) {
        if (seen.has(block.blockId) || occupiedSlots + block.slotCount > committed.bufferCapacity) continue;
        seen.add(block.blockId);
        buffer.push({ ...block, startSlot: occupiedSlots });
        occupiedSlots += block.slotCount;
    }
    return { ...committed, board, buffer, occupiedSlots, melds: head.meldsForDisplay };
}

import type { GameEvent } from '../../Application/GameEvent';
import type { GameSnapshot } from '../../Application/GameSnapshot';
import type { Card } from '../../Domain/CardTypes';
import type { BlockID } from '../../Domain/BlockTypes';
import type { Placement } from '../../Domain/LevelDefinition';
import type { ComboFxRequest, FxPoint } from './MahjongFxTimeline';
export interface ComboFxSink { readonly isValid?:boolean; play(request: ComboFxRequest): boolean; cancelAll(): void; setPaused(paused: boolean): void; }
export interface ComboFxAnchors {
    readonly origin: FxPoint;
    readonly meld: (index: number) => FxPoint;
    readonly blockCards?: (id:BlockID)=>readonly Card[]|undefined;
    readonly target?: (placement: Placement) => FxPoint;
}
/** 中文注释：同步事实事件适配；没有Promise/dispatch/输入锁，不由动画重复结算。 */
export class MahjongFxEventBridge {
    private sessionId = '';
    private readonly seen = new Set<string>();
    private readonly order: string[] = [];
    private paused = false;
    private disposed = false;
    constructor(private readonly sink: ComboFxSink) {}
    setSession(id: string): void {
        if (this.disposed || this.sessionId === id) return;
        this.sessionId = id; this.seen.clear(); this.order.length = 0; this.sink.cancelAll();
    }
    setPaused(value: boolean): void { if (!this.disposed) { this.paused = value; this.sink.setPaused(value); } }
    present(event: GameEvent, snapshot: GameSnapshot, anchors: ComboFxAnchors): void {
        if (this.disposed) return;
        if (!this.sessionId) this.setSession(snapshot.sessionId);
        if (snapshot.sessionId !== this.sessionId) return;
        if (event.sessionId !== this.sessionId || this.seen.has(event.eventId)) return;
        this.seen.add(event.eventId);
        this.order.push(event.eventId);
        if (this.order.length > 256) this.seen.delete(this.order.shift()!);
        if (this.paused) return;
        if (event.kind === 'combination-resolved') {
            const { meld, counted } = event.payload;
            const index = snapshot.melds.findIndex(m => m.meldId === meld.meldId);
            const parts=meld.blockIds.map(id=>anchors.blockCards?.(id));
            const single=parts.find(p=>p?.length===1),double=parts.find(p=>p?.length===2);
            const cards=(meld.kind==='chi'||meld.kind==='peng')&&single&&double?[...single,...double]:meld.cards;
            this.sink.play({ id: event.eventId, kind: meld.kind, cards, counted, origin: anchors.origin,
                destination: counted && index >= 0 ? anchors.meld(index) : undefined });
        } else if (event.kind === 'ultimate-resolved') {
            const p = event.payload;
            const targets = anchors.target ? p.targets.map(group => {
                const a = anchors.target!(group.blocks[0].placement), b = anchors.target!(group.blocks[1].placement);
                return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            }) : [];
            this.sink.play({ id: event.eventId, kind: 'hu', cards: p.hand.pair.cards, fan: p.fan, huMelds:p.hand.melds.map((m,i)=>({cards:m.cards,source:anchors.meld(i)})), origin: anchors.origin, targets });
        }
    }
    dispose(): void { if (this.disposed) return; this.disposed = true; if(this.sink.isValid!==false)this.sink.cancelAll(); this.seen.clear(); this.order.length = 0; this.sessionId = ''; }
}

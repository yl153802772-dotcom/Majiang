import type { Card } from '../../Domain/CardTypes';
import type { Fan } from '../../Domain/GameState';
export type ComboFxKind = 'chi' | 'peng' | 'kong' | 'hu';
export interface FxPoint { readonly x: number; readonly y: number; }
export interface ComboFxRequest {
    readonly id: string;
    readonly kind: ComboFxKind;
    readonly cards: readonly Card[];
    readonly counted?: boolean;
    readonly fan?: Fan;
    /** 720×1280左上原点；挂到SafeContentRoot时只做一次设备适配。 */
    readonly origin?: FxPoint;
    readonly destination?: FxPoint;
    readonly targets?: readonly FxPoint[];
    readonly huMelds?: readonly { readonly cards:readonly Card[];readonly source:FxPoint }[];
}
export const COMBO_FX_CAPACITY = 1;
export const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));
export const REMOVAL_BLOOM = { seconds: .52, petalsPerCard: 6, maxCards: 32, petalWidth: 38 } as const;
/** 独立牌中心周围的六瓣轨迹；仅负责表现，不改牌面/库存。 */
export function sampleRemovalPetal(index:number,age:number){
    const t=clamp01(age/REMOVAL_BLOOM.seconds),n=index%6;
    const angle=n*Math.PI/3+Math.floor(index/6)*.43,dist=(58+n%3*19)*Math.sin(t*Math.PI/2);
    return {x:Math.cos(angle)*dist,y:Math.sin(angle)*dist-t*t*28,
        scale:(.9+n%3*.22)*(1-t*.28),angle:index*37+t*(n%2?-110:130),alpha:Math.round((1-Math.pow(t,1.7))*255),done:t>=1};
}
const smooth = (n: number): number => { const t=clamp01(n);return t*t*(3-2*t); };
const out = (n: number): number => 1 - Math.pow(1 - clamp01(n), 3);
/** 人声起拍后100～120ms撞牌，同一拍出字；胡牌合将也使用同一碰撞时刻。 */
export const FX_CHOREOGRAPHY={
    chi:{word:.10,cards:0,guide:0,move:.02,contact:.10,settle:.32,release:.14},
    peng:{word:.10,cards:0,guide:0,move:.02,contact:.10,settle:.32,release:.14},
    kong:{word:.12,cards:0,guide:0,move:.02,contact:.12,settle:.36,release:.14},
    hu:{word:.12,cards:0,guide:0,move:.02,contact:.12,settle:.62,release:.24},
} as const;
export const COMBO_FX_SECONDS: Readonly<Record<ComboFxKind, number>> = {
    chi:FX_CHOREOGRAPHY.chi.settle+.60+FX_CHOREOGRAPHY.chi.release,
    peng:FX_CHOREOGRAPHY.peng.settle+.60+FX_CHOREOGRAPHY.peng.release,
    kong:FX_CHOREOGRAPHY.kong.settle+.60+FX_CHOREOGRAPHY.kong.release,
    hu:FX_CHOREOGRAPHY.hu.settle+.60+FX_CHOREOGRAPHY.hu.release,
};
export function crossedComboContact(kind: ComboFxKind, age: number, elapsed: number): boolean {
    const contact = FX_CHOREOGRAPHY[kind].contact;
    return Number.isFinite(age) && Number.isFinite(elapsed) && elapsed > 0
        && age < contact && age + elapsed >= contact && age + elapsed < COMBO_FX_SECONDS[kind];
}
export function sampleComboFx(kind:ComboFxKind,time:number){
    const l=FX_CHOREOGRAPHY[kind],age=Math.max(0,time),holdEnd=l.settle+.60;
    const t=age-Math.max(0,Math.min(.60,age-l.settle));
    const pulse=(at:number):number=>{const d=t-at;return d<0||d>=.055?0:d<.015?out(d/.015):Math.pow(1-(d-.015)/.04,2);};
    const hit=pulse(l.contact)*.8+pulse(l.contact+.10)*.45+pulse(l.contact+.17),g=Math.max(0,t-l.word);
    const reveal=age<l.word?0:.65+.35*out((age-l.word)/.045),fade=1-clamp01((age-holdEnd)/l.release),alpha=reveal*fade;
    const guide=kind==='hu'?0:out((age-l.guide)/.04)*(1-clamp01((age-l.contact+.06)/.04));
    return{done:time>=COMBO_FX_SECONDS[kind],visualTime:t,alpha,displayAlpha:Math.min(alpha,1-clamp01((age-holdEnd)/.08)),
        scale:g<.07?.88+.24*out(g/.07):1.12-.12*out((g-.07)/.11),lift:kind==='chi'?2*hit:4*hit,
        merge:smooth((age-l.move)/(l.contact-l.move)),depart:out((age-holdEnd)/l.release),
        hitScaleX:1+(kind==='chi'?.035:.09)*hit,hitScaleY:1-(kind==='chi'?.025:.07)*hit,jolt:kind==='chi'?0:Math.sin(t*160)*1.5*hit,
        cardAlpha:out((age-l.cards)/.09)*(1-clamp01((age-holdEnd)/l.release)),ringScale:.76+.30*out((age-l.contact)/.18),
        ringAlpha:Math.min(1,(kind==='kong'?out((age-l.guide)/.12)*.20*fade:guide*.24)+alpha),sparkScale:.4+.85*hit,sparkAlpha:reveal*hit,
        arrowAlpha:guide,tailAlpha:time>=COMBO_FX_SECONDS[kind]?0:kind==='hu'?out((age-holdEnd)/.06)*(1-clamp01((age-holdEnd-.10)/.14)):0};
}
/** 中文注释：胡牌先显将牌，0.1秒后胡字与背光入场，祥云随后从将牌升起。 */
export function sampleHuCloud(time:number){
    const l=FX_CHOREOGRAPHY.hu,rise=smooth((time-l.cards-.35)/.27),fade=1-clamp01((time-l.settle-.60)/.08);
    return{rise,x:Math.sin(rise*Math.PI)*18,y:-132+175*rise,scale:.48+.52*rise,
        alpha:out((time-l.cards-.35)/.07)*fade,raysAlpha:out((time-l.word)/.12)*fade*(.38+.08*Math.sin(time*7))};
}
/** 中文注释：边角星芒错拍闪动，不共用一帧闪烁；停留阶段保持有界呼吸。 */
export function sampleFxStar(kind:ComboFxKind,time:number,index:number){
    const l=FX_CHOREOGRAPHY[kind],start=l.contact+index*.075,local=time-start;
    const cycle=local<0?0:(local%.42)/.42;
    const window=local<0?0:Math.sin(Math.PI*cycle);
    const fade=1-clamp01((time-l.settle-.60)/.10);
    return{alpha:Math.pow(Math.max(0,window),2)*fade*(index===2?1:.85),scale:.45+.65*Math.max(0,window),rotation:time*(index%2?-35:45)+index*19};
}
export interface ComboFxJob { readonly request: ComboFxRequest; age: number; }
/** 中文注释：队首独占播放器，上一段结束才接受下一段。 */
export class ComboFxClock {
    readonly slots: Array<ComboFxJob | null> = [null];
    paused = false;
    play(request: ComboFxRequest): number {
        if (this.paused || !request.id || !(request.kind in COMBO_FX_SECONDS)) return -1;
        const finite = (p: FxPoint): boolean => Number.isFinite(p.x) && Number.isFinite(p.y);
        if ((request.origin && !finite(request.origin)) || (request.destination && !finite(request.destination))
            || request.targets?.some(p => !finite(p))) return -1;
        const expected = request.kind === 'kong' ? 4 : request.kind === 'hu' ? 2 : 3;
        if (request.cards.length !== expected) return -1;
        if (this.slots[0]) return -1;
        const index = 0;
        this.slots[index] = { request: { ...request, cards: request.cards.map(c => ({ ...c })),
            origin: request.origin ? { ...request.origin } : undefined, destination: request.destination ? { ...request.destination } : undefined,
            huMelds:request.huMelds?.slice(0,4).map(m=>({cards:m.cards.slice(0,4).map(c=>({...c})),source:{...m.source}})),
            targets: request.targets?.slice(0, 5).map(p => ({ ...p })) }, age: 0 };
        return index;
    }
    update(dt: number): void {
        if (this.paused || !Number.isFinite(dt) || dt <= 0) return;
        this.slots.forEach((job, i) => { if (job && (job.age += dt) >= COMBO_FX_SECONDS[job.request.kind]) this.slots[i] = null; });
    }
    cancel(): void { this.slots.fill(null); }
    get activeCount(): number { return this.slots.filter(Boolean).length; }
}

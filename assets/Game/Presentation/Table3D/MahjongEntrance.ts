import type { BlockID } from '../../Domain/BlockTypes';
import { PHYSICS_BUDGET } from '../../Config/PresentationConfig';

export interface MahjongMotion {
    readonly visible:boolean; readonly x:number; readonly y:number;
    readonly height:number; readonly angle:number; readonly lean:number;
}
export interface MahjongEntranceTarget {
    readonly id:BlockID; readonly depth:number; readonly x:number;
    readonly apply:(motion:MahjongMotion)=>void;
}
/** 中文注释：可替换的出场接口。不依赖cc/规则/全局计时器，统一由GameRoot帧驱动。 */
export interface MahjongEntranceEffect {
    readonly running:boolean;
    readonly stats:Readonly<{active:number;pending:number;peak:number;steps:number;impacts:number}>;
    start(targets:readonly MahjongEntranceTarget[]):void;
    update(dt:number):void;
    finish():void;
    dispose():void;
}
export type MahjongEntranceFactory=()=>MahjongEntranceEffect;
export const REST_MOTION:MahjongMotion=Object.freeze({visible:true,x:0,y:0,height:0,angle:0,lean:0});
export const ENTRANCE_BUDGET={maxBodies:PHYSICS_BUDGET.maxDynamicBodies,step:1/60,maxSubSteps:2,
    maxDuration:PHYSICS_BUDGET.effectTimeoutMs/1000,bodyLifetime:0.72} as const;

interface Body {target:MahjongEntranceTarget;height:number;velocity:number;age:number;offset:number;spin:number;impacts:number;}

/** 小规模支撑面物理：重力/碰撞反弹/角度衰减，落点固定；不是全牌堆自由碰撞求解器。 */
export class DropMahjongEntrance implements MahjongEntranceEffect {
    private targets:MahjongEntranceTarget[]=[];
    private bodies:Body[]=[];
    private cursor=0;private accumulator=0;private elapsed=0;private disposed=false;
    private peak=0;private steps=0;private impacts=0;
    constructor(private readonly ripple=false){}
    get running():boolean{return this.bodies.length>0||this.cursor<this.targets.length;}
    get stats(){return{active:this.bodies.length,pending:this.targets.length-this.cursor,peak:this.peak,steps:this.steps,impacts:this.impacts};}
    start(targets:readonly MahjongEntranceTarget[]):void {
        if(this.disposed)throw new Error('Entrance disposed');
        if(targets.length>32||new Set(targets.map(t=>t.id)).size!==targets.length)throw new Error('Invalid entrance targets');
        this.finish();this.targets=Array.from(targets).sort((a,b)=>a.depth-b.depth||(a.id<b.id?-1:1));
        this.cursor=0;this.elapsed=0;this.accumulator=0;this.peak=0;this.steps=0;this.impacts=0;
        for(const target of this.targets)target.apply({...REST_MOTION,visible:false});
        this.fill();
    }
    private fill():void {
        while(this.bodies.length<ENTRANCE_BUDGET.maxBodies&&this.cursor<this.targets.length){
            const index=this.cursor++,target=this.targets[index];
            const direction=this.ripple?(target.x<360?-1:1):(index%2===0?-1:1);
            const body={target,height:100+(index%4)*14,velocity:-30,age:0,offset:direction*(this.ripple?145:35),spin:direction*(24+(index%3)*9),impacts:0};
            this.bodies.push(body);this.draw(body);
        }
        this.peak=Math.max(this.peak,this.bodies.length);
    }
    update(dt:number):void {
        if(!this.running||this.disposed||!Number.isFinite(dt)||dt<=0)return;
        // 低帧率也有前台时长硬上限；暂停时owner不调用update，恢复的首个长dt最多记0.25秒。
        this.elapsed+=Math.min(dt,0.25);
        if(this.elapsed>=ENTRANCE_BUDGET.maxDuration){this.finish();return;}
        // 后台不追赶，异常长帧最多2子步；墙钟间隔不会突然补算全部动画。
        this.accumulator+=Math.min(dt,ENTRANCE_BUDGET.step*ENTRANCE_BUDGET.maxSubSteps);
        let steps=0;
        while(this.accumulator+1e-9>=ENTRANCE_BUDGET.step&&steps++<ENTRANCE_BUDGET.maxSubSteps){
            this.accumulator-=ENTRANCE_BUDGET.step;this.steps++;
            for(let i=this.bodies.length-1;i>=0;i--){
                const b=this.bodies[i];b.age+=ENTRANCE_BUDGET.step;b.velocity-=2000*ENTRANCE_BUDGET.step;b.height+=b.velocity*ENTRANCE_BUDGET.step;
                if(b.height<=0){
                    b.height=0;
                    if(b.impacts===0){b.velocity=-b.velocity*0.2;b.impacts++;this.impacts++;}
                    else {b.target.apply(REST_MOTION);this.bodies.splice(i,1);continue;}
                }
                if(b.age>=ENTRANCE_BUDGET.bodyLifetime){b.target.apply(REST_MOTION);this.bodies.splice(i,1);continue;}
                this.draw(b);
            }
            this.fill();
            if(this.elapsed>=ENTRANCE_BUDGET.maxDuration){this.finish();break;}
        }
    }
    private draw(b:Body):void {
        const decay=Math.exp(-b.age*9);
        b.target.apply({visible:true,x:b.offset*decay,y:0,height:b.height,angle:b.spin*decay,
            lean:Math.sin(b.age*23)*9*Math.exp(-b.age*6)});
    }
    finish():void {
        if(!this.disposed)for(const t of this.targets)t.apply(REST_MOTION);
        this.targets=[];this.bodies=[];this.cursor=0;this.accumulator=0;
    }
    dispose():void {if(this.disposed)return;this.disposed=true;this.targets=[];this.bodies=[];this.cursor=0;this.accumulator=0;}
}

/** 可显式选择的无出场动画方案，供低配/快速复验；牌桌仍保持真实3D。 */
export class InstantMahjongEntrance implements MahjongEntranceEffect {
    readonly running=false;private disposed=false;
    get stats(){return{active:0,pending:0,peak:0,steps:0,impacts:0};}
    start(targets:readonly MahjongEntranceTarget[]):void {if(this.disposed)throw new Error('Entrance disposed');for(const t of targets)t.apply(REST_MOTION);}
    update(_dt:number):void{} finish():void{} dispose():void {this.disposed=true;}
}

export enum MahjongEntranceStyle { Drop=0, Ripple=1, Instant=2 }
export function createMahjongEntrance(style:MahjongEntranceStyle):MahjongEntranceEffect {
    if(style===MahjongEntranceStyle.Instant)return new InstantMahjongEntrance();
    return new DropMahjongEntrance(style===MahjongEntranceStyle.Ripple);
}

/** 中文注释：发牌顺序策略只描述表现，不重排牌池或决定游戏规则；可替换为其他开场。 */
export interface MahjongDealTarget {readonly id:BlockID;readonly x:number;readonly y:number;readonly depth?:number;}
export interface MahjongDealCue {readonly id:BlockID;readonly delay:number;readonly spin:number;readonly slideX:number;readonly slideY:number;}
export interface MahjongDealPattern {plan(targets:readonly MahjongDealTarget[]):readonly MahjongDealCue[];}
/** 复刻竞品分层瀑布流铺牌：底层→中层→顶层逐层推进，每层内自上而下、由左向右高速倾泻落定。 */
export class PerimeterMahjongDeal implements MahjongDealPattern {
    // 中文注释：10张约0.65s，72张约1.85s，100张约2.08s（每张间隔>=0.020s），贴合竞品高速密集麻将雨节奏。
    constructor(private readonly span=(count:number)=>Math.max(0,count-1)*(count<=12?.072:count<=36?.042:count<=72?.026:count<=144?.021:.020)){}
    plan(targets:readonly MahjongDealTarget[]):readonly MahjongDealCue[]{
        if(!targets.length)return[];
        const xs=targets.map(t=>t.x),ys=targets.map(t=>t.y);
        const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
        const cx=(minX+maxX)/2,rx=Math.max(1,(maxX-minX)/2),spanX=Math.max(1,maxX-minX),spanY=Math.max(1,maxY-minY);
        const ordered=targets.map(t=>{
            const layer=Math.round((t.depth??0)/26);
            const ny=(t.y-minY)/spanY,nx=(t.x-minX)/spanX;
            const band=Math.min(5,Math.floor(ny*6));
            const wave=band*1.25+nx+ny*0.15;
            return{t,layer,wave};
        }).sort((a,b)=>a.layer-b.layer||a.wave-b.wave||a.t.id.localeCompare(b.t.id));
        const duration=this.span(targets.length);
        return ordered.map(({t},i)=>{
            const normX=(t.x-cx)/rx;
            return{
                id:t.id,
                delay:targets.length===1?0:i/(targets.length-1)*duration,
                spin:(i%2?1:-1)*(3+(i%4)*1.8),
                slideX:-normX*6+((i%3)-1)*3,
                slideY:-16-(i%3)*4,
            };
        });
    }
}

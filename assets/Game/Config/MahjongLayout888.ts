import { MahjongGeometry } from '../Domain/MahjongGeometry';
import type { RawTilePose } from '../Domain/MahjongGeometry';
/** 中文注释：888-v4的权威形体布局；模型和直接遮挡共用，改摆位须重验规则/回放。 */
const ARRANGEMENT: readonly (readonly [number, number, number])[] = [
    [91,304,-12], [270,232,16], [550,300,10], [420,394,-18],
    [135,488,18], [260,588,8], [478,650,-15], [180,810,14], [363,870,-9], [540,929,9],
    [90,380,11], [265,330,-16], [536,446,-12], [400,506,15],
    [100,630,-18], [270,726,-12], [540,765,20], [420,820,16], [135,948,-10], [355,970,7],
    [95,245,18], [271,265,-8], [550,360,-8], [415,420,12],
    [100,540,10], [230,600,-10], [540,615,12], [435,700,12],
    [100,785,-12], [260,850,-14], [548,924,-13], [420,936,-7],
];
const COUNTS = [1,2,1,2,1,2,2,2,1,1,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2] as const;

export const PILE_TABLE = { left: 16, right: 628, top: 156, bottom: 1004, cardWidth: 86, cameraZ: 40 } as const;


const ORDER=[...Array.from({length:12},(_,i)=>i+20),...Array.from({length:10},(_,i)=>i+10),...Array.from({length:10},(_,i)=>i)];
export const CONCEALED_888:Readonly<Record<string,'back'|'edge'>>={B19:'back',B25:'back',B31:'edge'};
export const RAW_PILE_888:readonly RawTilePose[]=ORDER.map(i=>({id:'B'+String(i+1).padStart(2,'0'),x:ARRANGEMENT[i][0],y:ARRANGEMENT[i][1],angle:ARRANGEMENT[i][2],tilt:CONCEALED_888['B'+String(i+1).padStart(2,'0')]==='back'?148:CONCEALED_888['B'+String(i+1).padStart(2,'0')]==='edge'?72:-30-(i%3)*2,width:PILE_TABLE.cardWidth,count:COUNTS[i]}));
export const GEOMETRY_888=new MahjongGeometry(RAW_PILE_888,PILE_TABLE);
export const COVERING_888=GEOMETRY_888.coveringGraph();

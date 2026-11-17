/** 中文注释：只桥接当前权威几何，不能另做一份可点规则。 */
import type { BlockID } from '../../Domain/BlockTypes';
import { GEOMETRY_888 } from '../../Config/MahjongLayout888';
export { PILE_TABLE } from '../../Config/MahjongLayout888';
export { pileFaces, containsPileFace } from '../../Domain/MahjongGeometry';
export type { MahjongPilePose, PileFace, PilePoint } from '../../Domain/MahjongGeometry';
export function getMahjongPilePose(id:BlockID){return GEOMETRY_888.getPose(id);}
export function hitMahjongPile(blocks:readonly {definition:{id:BlockID;cards:readonly unknown[]}}[],x:number,y:number){return GEOMETRY_888.hit(blocks,x,y);}

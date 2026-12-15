/** 美术交付mahjong_faces_42_v1：128×160原画布，禁止裁紧、翻转或按数组位置推断牌类。 */
export interface MahjongFaceRect { readonly x:number;readonly y:number;readonly w:number;readonly h:number; }
export const MAHJONG_FACE42_SIZE = { atlasWidth:1024, atlasHeight:1024, width:128, height:160 } as const;
export const MAHJONG_ART42_RECTS: Readonly<Record<string,MahjongFaceRect>> = {"wan_01":{"x":4,"y":4,"w":128,"h":160},"wan_02":{"x":140,"y":4,"w":128,"h":160},"wan_03":{"x":276,"y":4,"w":128,"h":160},"wan_04":{"x":412,"y":4,"w":128,"h":160},"wan_05":{"x":548,"y":4,"w":128,"h":160},"wan_06":{"x":684,"y":4,"w":128,"h":160},"wan_07":{"x":820,"y":4,"w":128,"h":160},"wan_08":{"x":4,"y":172,"w":128,"h":160},"wan_09":{"x":140,"y":172,"w":128,"h":160},"dot_01":{"x":276,"y":172,"w":128,"h":160},"dot_02":{"x":412,"y":172,"w":128,"h":160},"dot_03":{"x":548,"y":172,"w":128,"h":160},"dot_04":{"x":684,"y":172,"w":128,"h":160},"dot_05":{"x":820,"y":172,"w":128,"h":160},"dot_06":{"x":4,"y":340,"w":128,"h":160},"dot_07":{"x":140,"y":340,"w":128,"h":160},"dot_08":{"x":276,"y":340,"w":128,"h":160},"dot_09":{"x":412,"y":340,"w":128,"h":160},"bamboo_01":{"x":548,"y":340,"w":128,"h":160},"bamboo_02":{"x":684,"y":340,"w":128,"h":160},"bamboo_03":{"x":820,"y":340,"w":128,"h":160},"bamboo_04":{"x":4,"y":508,"w":128,"h":160},"bamboo_05":{"x":140,"y":508,"w":128,"h":160},"bamboo_06":{"x":276,"y":508,"w":128,"h":160},"bamboo_07":{"x":412,"y":508,"w":128,"h":160},"bamboo_08":{"x":548,"y":508,"w":128,"h":160},"bamboo_09":{"x":684,"y":508,"w":128,"h":160},"wind_east":{"x":820,"y":508,"w":128,"h":160},"wind_south":{"x":4,"y":676,"w":128,"h":160},"wind_west":{"x":140,"y":676,"w":128,"h":160},"wind_north":{"x":276,"y":676,"w":128,"h":160},"dragon_red":{"x":412,"y":676,"w":128,"h":160},"dragon_green":{"x":548,"y":676,"w":128,"h":160},"dragon_white":{"x":684,"y":676,"w":128,"h":160},"flower_plum":{"x":820,"y":676,"w":128,"h":160},"flower_orchid":{"x":4,"y":844,"w":128,"h":160},"flower_bamboo":{"x":140,"y":844,"w":128,"h":160},"flower_chrysanthemum":{"x":276,"y":844,"w":128,"h":160},"season_spring":{"x":412,"y":844,"w":128,"h":160},"season_summer":{"x":548,"y":844,"w":128,"h":160},"season_autumn":{"x":684,"y":844,"w":128,"h":160},"season_winter":{"x":820,"y":844,"w":128,"h":160}};
export const MAHJONG_CARD_ART_IDS: Readonly<Record<string,string>> = {"wan:1":"wan_01","wan:2":"wan_02","wan:3":"wan_03","wan:4":"wan_04","wan:5":"wan_05","wan:6":"wan_06","wan:7":"wan_07","wan:8":"wan_08","wan:9":"wan_09","tong:1":"dot_01","tong:2":"dot_02","tong:3":"dot_03","tong:4":"dot_04","tong:5":"dot_05","tong:6":"dot_06","tong:7":"dot_07","tong:8":"dot_08","tong:9":"dot_09","tiao:1":"bamboo_01","tiao:2":"bamboo_02","tiao:3":"bamboo_03","tiao:4":"bamboo_04","tiao:5":"bamboo_05","tiao:6":"bamboo_06","tiao:7":"bamboo_07","tiao:8":"bamboo_08","tiao:9":"bamboo_09","feng:1":"wind_east","feng:2":"wind_south","feng:3":"wind_west","feng:4":"wind_north","hua:1":"flower_plum","hua:2":"flower_orchid","hua:3":"flower_bamboo","hua:4":"flower_chrysanthemum","jian:1":"dragon_red","jian:2":"dragon_green","jian:3":"dragon_white"};
export function face42Rect(key:string): MahjongFaceRect {
    const rect=MAHJONG_ART42_RECTS[MAHJONG_CARD_ART_IDS[key]];
    if(!rect)throw new Error('Missing delivered mahjong face: '+key);
    return rect;
}
/** 3D字面是独立居中、等比的平面；不挪动牌壳、联牌中心或命中几何。 */
export function face42Geometry(key:string,rects?:ReadonlyMap<string,MahjongFaceRect>,atlasWidth=1024,atlasHeight=1024) {
    const r=rects?rects.get(key):face42Rect(key);
    if(!r)throw new Error('Missing plist glyph: '+key);
    const w=.028,h=w*160/128,y=.01203;
    const u0=r.x/atlasWidth,u1=(r.x+r.w)/atlasWidth,v0=r.y/atlasHeight,v1=(r.y+r.h)/atlasHeight;
    return {positions:[-w/2,y,-h/2,w/2,y,-h/2,w/2,y,h/2,-w/2,y,h/2],
        normals:[0,1,0,0,1,0,0,1,0,0,1,0],uvs:[u0,v0,u1,v0,u1,v1,u0,v1],indices:[0,2,1,0,3,2]};
}
/** 以完整画布居中，等比放入现有UI格子；不再附加6%纵向偏移。 */
export function face42UiSize(width:number,height:number){const w=Math.min(width,height*128/160);return{width:w,height:w*160/128};}

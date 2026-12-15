import type { ArenaTitleStage } from '../Domain/ArenaTitleProgress';
/** 负责人已确认的首轮称号配置；门槛为累计有效进度，允许按后续测试统一调整。 */
export const ARENA_TITLE_STAGES = [
    {name:'初级擂手',threshold:0},{name:'进阶擂手',threshold:1},
    {name:'吃碰能手',threshold:3},{name:'攻擂高手',threshold:6},
    {name:'守擂名家',threshold:10},{name:'擂台大师',threshold:15},
    {name:'云端宗师',threshold:21},{name:'巅峰雀圣',threshold:28},
] as const;
export function arenaTitleStage(progress:number):ArenaTitleStage {
    if(!Number.isSafeInteger(progress)||progress<0)throw Error('Invalid arena title stage progress');
    let index=0;while(index+1<ARENA_TITLE_STAGES.length&&progress>=ARENA_TITLE_STAGES[index+1].threshold)index++;
    const current=ARENA_TITLE_STAGES[index],next=ARENA_TITLE_STAGES[index+1];
    return Object.freeze({level:index+1,currentTitle:current.name,nextTitle:next?.name??current.name,maximum:!next,
        progress:next?progress-current.threshold:0,target:next?next.threshold-current.threshold:0,
        remaining:next?next.threshold-progress:0});
}

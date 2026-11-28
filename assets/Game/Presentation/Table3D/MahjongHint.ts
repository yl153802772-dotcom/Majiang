import type { GameSnapshot } from '../../Application/GameSnapshot';
import type { BlockID } from '../../Domain/BlockTypes';
import { cardsEqual } from '../../Domain/CardTypes';

/** 只挑选一组展示提示，不修改快照、命中、选牌合法性或将牌规则。 */
export function chooseMahjongHint(snapshot: GameSnapshot, previous: readonly BlockID[] = []): readonly BlockID[] {
    if (snapshot.phase !== 'Tenpai' || snapshot.terminal) return [];
    const available = snapshot.board.filter(b => b.selectable && !b.concealed);
    const held = snapshot.buffer.filter(b => b.cards.length === 1);
    const candidates: BlockID[][] = [];
    // 底槽已经持有一张时，优先指示补齐它的一张，而不是另找一整对。
    for (const block of available) if (block.definition.kind === 'single' &&
        held.some(b => cardsEqual(b.cards[0], block.definition.cards[0]))) candidates.push([block.definition.id]);
    if (!candidates.length) {
        for (const block of available) if (block.highlight === 'winning-pair') candidates.push([block.definition.id]);
        const singles = available.filter(b => b.definition.kind === 'single');
        for (let i = 0; i < singles.length; i++) for (let j = i + 1; j < singles.length; j++) {
            if (cardsEqual(singles[i].definition.cards[0], singles[j].definition.cards[0]))
                candidates.push([singles[i].definition.id, singles[j].definition.id]);
        }
    }
    return candidates.find(ids => ids.length === previous.length && ids.every(id => previous.includes(id))) ?? candidates[0] ?? [];
}

/** 1.8秒柔和呼吸＋0.8秒熄灭间隔；使用前台帧时间，暂停不推进。 */
export function mahjongHintOpacity(age: number): number {
    const phase = age % 2.6;
    return phase < 1.8 ? 0.28 * Math.sin(Math.PI * phase / 1.8) ** 2 : 0;
}

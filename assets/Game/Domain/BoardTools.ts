import type { BlockDefinition, BlockID } from './BlockTypes';
import { remainingClosedUnits } from './ClosedClearing';
import { NUMBERED_SUITS, isNumberedSuit, cardKey } from './CardTypes';
import type { Rank, Suit } from './CardTypes';
import { canSelect } from './BoardRules';
import { deriveGroupState } from './GameState';
import { completeCommittedClearingRoute, proveClearingRoute, proveManualClearingRoute } from './EndgamePlanner';
import type { SearchControl } from './EndgamePlanner';
import type { RuleBlock, RulesPosition } from './GameState';
import { containPilePose, frontCos, PILE_PLAY_AREA } from './MahjongGeometry';
import type { MahjongPilePose } from './MahjongGeometry';
import { supportPlan, TABLE_COLLIDER_SKIN, TABLE_VIEW_TILT, TABLE_FLOOR_ORIGIN_Y, tableRotation, tileBoxWithSkin, verticalContactWindow } from './MahjongContacts';

export type BoardTool = 'magnet' | 'remove' | 'shuffle' | 'flip';
export interface BoardToolChange {
    readonly next: RulesPosition;
    readonly blockIds: readonly BlockID[];
    /** 洗牌只有完整消除证明存在时才输出；其余道具不附带该字段。 */
    readonly clearingRoute?: readonly BlockID[];
}
type Concealed = 'back' | 'edge';
type ConcealedCards = Readonly<Record<string, Concealed>>;
const AREA = PILE_PLAY_AREA;
const SEATS = [195, 374, 553, 732, 911].flatMap(y => [116, 331, 546].map(x => ({ x, y })));

export function concealedOnBoard(position: RulesPosition, block: RuleBlock, concealed?: ConcealedCards): Concealed | undefined {
    if (position.revealedBoardIds?.includes(block.definition.id)) return undefined;
    const cosine = block.placement.pile ? frontCos(block.placement.pile) : 1;
    return concealed?.[block.definition.id] ?? (cosine < 0 ? 'back' : cosine < .35 ? 'edge' : undefined);
}

function upright(x: number, y: number, angle: number, count: number, tilt = 0): MahjongPilePose {
    return { x, y, width: 86, depth: 0, angle, tilt, rotation: tableRotation(angle, tilt), joined: count === 2 };
}

function placeOne(position: RulesPosition, block: RuleBlock, base: MahjongPilePose, minimumDepth: number, onTop = false): MahjongPilePose | null {
    const count = block.definition.cards.length as 1 | 2;
    const pose = containPilePose(base, count, AREA);
    const tile = { id: block.definition.id, count, pose };
    const placed = tileBoxWithSkin(tile, TABLE_COLLIDER_SKIN);
    const tilt = TABLE_VIEW_TILT * Math.PI / 180;
    const normalY = -Math.sin(tilt), normalZ = Math.cos(tilt);
    const floor = -(pose.y - TABLE_FLOOR_ORIGIN_Y) * Math.tan(tilt);
    const radius = placed.half.reduce((total, half, index) => total + half
        * Math.abs(placed.axes[index][1] * normalY + placed.axes[index][2] * normalZ), 0);
    let depth = Math.max(minimumDepth, floor + radius / normalZ + 1);
    const windows: { low: number; high: number }[] = [];
    for (const other of position.blocks) {
        const otherPose = other.placement.pile;
        if (other === block || other.location !== 'board' || !otherPose) continue;
        const obstacle = tileBoxWithSkin({ id: other.definition.id, pose: otherPose, count: other.definition.cards.length as 1 | 2 }, TABLE_COLLIDER_SKIN);
        if (Math.abs(otherPose.x - pose.x) >= obstacle.radius[0] + placed.radius[0]
            || Math.abs(otherPose.y - pose.y) >= obstacle.radius[1] + placed.radius[1]) continue;
        const window = verticalContactWindow(obstacle, placed);
        if (window) windows.push({ low: otherPose.depth + window[0], high: otherPose.depth + window[1] });
    }
    for (const { low, high } of windows.sort((a, b) => a.low - b.low)) {
        if (onTop) depth = Math.max(depth, high + .15);
        else if (depth > low - .15 && depth < high + .15) depth = high + .15;
    }
    return depth <= 4096 ? { ...pose, depth } : null;
}

function setFaceUp(position: RulesPosition, block: RuleBlock, pose: MahjongPilePose): RulesPosition {
    const id = block.definition.id;
    const returned = block.location === 'buffer';
    const blocks = position.blocks.map(b => b === block ? {
        ...b, location: 'board' as const, enterOrder: null, placement: { ...b.placement, pile: pose },
    } : b);
    const ids = position.revealedBoardIds ?? [];
    const next = { ...position, blocks, revealedBoardIds: ids.includes(id) ? ids : [...ids, id] };
    if (!returned) return next;
    const byId = new Map(blocks.map(b => [b.definition.id, b]));
    return {
        ...next, bufferIds: position.bufferIds.filter(bufferId => bufferId !== id),
        groups: position.groups.map(g => {
            if (g.definition.id !== block.definition.groupId) return g;
            // 曾经拆开的组回桌后继续保留破组记录。
            return deriveGroupState({ ...g, reassembled: true }, byId);
        }),
    };
}

export function removeRightmost(position: RulesPosition): BoardToolChange | null {
    const id = position.bufferIds[position.bufferIds.length - 1];
    const block = position.blocks.find(b => b.definition.id === id && b.location === 'buffer');
    if (!block) return null;
    const old = block.placement.pile;
    const count = block.definition.cards.length;
    const seats = old ? [{ x: old.x, y: old.y }, ...SEATS] : SEATS;
    // 优先使用桌面空位。密集牌局允许放在可点击的牌堆表层。
    const candidates = seats.map(({ x, y }) => placeOne(position, block, upright(x, y, old?.angle ?? 0, count), -Infinity))
        .filter((pose): pose is MahjongPilePose => pose !== null)
        .sort((a, b) => {
            const slope = Math.tan(TABLE_VIEW_TILT * Math.PI / 180);
            return a.depth + a.y * slope - (b.depth + b.y * slope);
        });
    for (const pose of candidates) {
        const next = setFaceUp(position, block, pose);
        if (canSelect(next, id).legal) return { next, blockIds: [id] };
    }
    return null;
}

/** 整槽移回桌面表层；种子由调用方提供，不修改幸存牌的牌面和位置。 */
export function returnBufferToTop(position: RulesPosition, seed: number): BoardToolChange | null {
    if (!position.bufferIds.length) return null;
    let state = seed >>> 0;
    const nextNumber = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    const ids = position.bufferIds.slice().reverse();
    let next = position;
    for (const id of ids) {
        const block = next.blocks.find(b => b.definition.id === id && b.location === 'buffer');
        if (!block) return null;
        let returned: RulesPosition | null = null;
        const seats = randomOrder(SEATS, nextNumber);
        for (const seat of seats) {
            const pose = placeOne(next, block, upright(seat.x + (nextNumber() - .5) * 56,
                seat.y + (nextNumber() - .5) * 52, (nextNumber() - .5) * 30, block.definition.cards.length), -Infinity, true);
            if (!pose) continue;
            const candidate = setFaceUp(next, block, pose);
            if (canSelect(candidate, id).legal) { returned = candidate; break; }
        }
        if (!returned) return null;
        next = returned;
    }
    return { next, blockIds: ids };
}

function backTarget(position: RulesPosition, concealed?: ConcealedCards): { block: RuleBlock; pose: MahjongPilePose } | null {
    for (const block of position.blocks) {
        const { id, kind } = block.definition;
        if (block.location !== 'board' || kind !== 'single'
            || concealedOnBoard(position, block, concealed) !== 'back' || !canSelect(position, id).legal) continue;
        const old = block.placement.pile;
        if (!old) continue;
        const pose = placeOne(position, block, upright(old.x, old.y, old.angle, 1), old.depth);
        if (pose && pose.x === old.x && pose.y === old.y) return { block, pose };
    }
    return null;
}

export function flipFirstBack(position: RulesPosition, concealed?: ConcealedCards): BoardToolChange | null {
    const target = backTarget(position, concealed);
    return target ? { next: setFaceUp(position, target.block, target.pose), blockIds: [target.block.definition.id] } : null;
}

/** 只处理开始时已经露出且可点击的目标，不连锁翻开新露出的底层牌。 */
export function flipExposed(position: RulesPosition, concealed?: ConcealedCards): BoardToolChange | null {
    const targets = position.blocks.filter(block => block.location === 'board'
        && !!concealedOnBoard(position, block, concealed) && canSelect(position, block.definition.id).legal);
    if (!targets.length) return null;
    let next = position;
    for (const target of targets) {
        const block = next.blocks.find(b => b.definition.id === target.definition.id)!;
        const old = block.placement.pile;
        if (!old) return null;
        const pose = placeOne(next, block, upright(old.x, old.y, old.angle, block.definition.cards.length), old.depth, true);
        if (!pose) return null;
        next = setFaceUp(next, block, pose);
    }
    return { next, blockIds: targets.map(b => b.definition.id) };
}

/** 发牌落稳时才补位。发出的暗牌全被盖住时，留出一张实际可翻的单牌。 */
export function ensureDealBackTile(position: RulesPosition, concealed?: ConcealedCards): BoardToolChange | null {
    if (backTarget(position, concealed)) return null;
    for (const block of position.blocks) {
        const id = block.definition.id, old = block.placement.pile;
        if (block.location !== 'board' || block.definition.kind !== 'single' || !old
            || concealedOnBoard(position, block, concealed) || position.revealedBoardIds?.includes(id)
            || !canSelect(position, id).legal) continue;
        const pile = placeOne(position, block, upright(old.x, old.y, old.angle, 1, 180), old.depth);
        if (!pile || pile.x !== old.x || pile.y !== old.y) continue;
        const next = { ...position, blocks: position.blocks.map(b => b === block
            ? { ...b, placement: { ...b.placement, pile } } : b) };
        if (backTarget(next, concealed)) return { next, blockIds: [id] };
    }
    return null;
}

function randomOrder<T>(values: readonly T[], next: () => number): T[] {
    const list = values.slice();
    for (let index = list.length - 1; index > 0; index--) {
        const other = Math.floor(next() * (index + 1));
        [list[index], list[other]] = [list[other], list[index]];
    }
    return list;
}

function withIdentity(target: RuleBlock, source: BlockDefinition): BlockDefinition {
    return { ...source, id: target.definition.id, groupId: target.definition.groupId };
}

function faceKey(definition: BlockDefinition): string {
    return definition.cards.map(cardKey).join('/');
}

/** 换组牌面时成副搬运。同尺寸的牌才可交换，桌面以外的库存保留。 */
function permuteBoardFaces(position: RulesPosition, board: readonly RuleBlock[], next: () => number): Map<BlockID, BlockDefinition> {
    const byId = new Map(board.map(block => [block.definition.id, block]));
    const buckets = new Map<string, RuleBlock[][]>();
    const definitions = new Map<BlockID, BlockDefinition>();
    for (const group of position.groups) {
        const blocks = group.definition.blockIds.map(id => byId.get(id)).filter((b): b is RuleBlock => !!b)
            .sort((a, b) => a.definition.cards.length - b.definition.cards.length);
        if (!blocks.length) continue;
        if (blocks.length !== group.definition.blockIds.length) {
            for (const block of blocks) definitions.set(block.definition.id, block.definition);
            continue;
        }
        const shape = blocks.map(b => b.definition.cards.length).join('/');
        const bucket = buckets.get(shape) ?? [];
        bucket.push(blocks);
        buckets.set(shape, bucket);
    }
    for (const bucket of buckets.values()) {
        const payload = randomOrder(bucket, next);
        bucket.forEach((unit, i) => unit.forEach((block, j) =>
            definitions.set(block.definition.id, withIdentity(block, payload[i][j].definition))));
    }
    return definitions;
}

function withinStock(position: RulesPosition, definitions: ReadonlyMap<BlockID, BlockDefinition>): boolean {
    const counts = new Map<string, number>();
    const maxCopies = position.inventory?.maxCopies ?? 4;
    for (const block of position.blocks) {
        if (block.retired) continue;
        for (const card of (definitions.get(block.definition.id) ?? block.definition).cards) {
            const key = cardKey(card), n = (counts.get(key) ?? 0) + 1;
            if (n > maxCopies) return false;
            counts.set(key, n);
        }
    }
    return true;
}

function recolorBoard(definitions: Map<BlockID, BlockDefinition>, shift: number, reverse: boolean): Map<BlockID, BlockDefinition> {
    const result = new Map<BlockID, BlockDefinition>();
    const suitOf = (suit: Suit) => NUMBERED_SUITS[(NUMBERED_SUITS.indexOf(suit) + shift) % NUMBERED_SUITS.length];
    for (const [id, definition] of definitions) {
        const remap = (card: BlockDefinition['cards'][number]) => !isNumberedSuit(card.suit) ? { ...card } : ({
            suit: suitOf(card.suit), rank: (reverse ? 10 - card.rank : card.rank) as Rank,
        });
        if (definition.kind === 'single') result.set(id, { ...definition, cards: [remap(definition.cards[0])] });
        else {
            const [a, b] = definition.cards.map(remap);
            result.set(id, { ...definition, cards: a.rank <= b.rank ? [a, b] : [b, a] });
        }
    }
    return result;
}

function redealCandidate(position: RulesPosition, seed: number, concealed?: ConcealedCards, control?: SearchControl): BoardToolChange | null {
    const board = position.blocks.filter(b => b.location === 'board');
    if (!board.length) return null;
    let state = seed >>> 0;
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    let definitions: Map<BlockID, BlockDefinition> | null = null, bestChanged = 0;
    const boardIds = new Set(board.map(block => block.definition.id));
    const partial = position.groups.filter(group => group.definition.blockIds.some(id => !boardIds.has(id)))
        .flatMap(group => group.definition.blockIds).filter(id => boardIds.has(id));
    const originalFaces = new Map(board.map(block => [block.definition.id, block.definition]));
    for (let attempt = 0; attempt < (position.closedUnits ? 0 : 8) && bestChanged < board.length; attempt++) {
        control?.checkpoint();
        const permuted = permuteBoardFaces(position, board, random);
        for (const shift of [0, 1, 2]) for (const reverse of [false, true]) {
            const proposal = new Map(shift || reverse ? recolorBoard(permuted, shift, reverse) : permuted);
            // 另一半已在底槽/凑副/历史区的组不能被整组换色打散配方。
            for (const id of partial) proposal.set(id, originalFaces.get(id)!);
            const changed = board.filter(b => faceKey(b.definition) !== faceKey(proposal.get(b.definition.id)!)).length;
            const safe = !position.closedUnits || remainingClosedUnits({ ...position, blocks: position.blocks.map(b => ({ ...b, definition: proposal.get(b.definition.id) ?? b.definition })) }) !== null;
            if ((!definitions || changed > bestChanged) && safe && withinStock(position, proposal)) {
                definitions = proposal;
                bestChanged = changed;
            }
        }
    }
    if (!definitions && position.closedUnits) definitions = originalFaces;
    if (!definitions) return null;
    // 先证明配方与当前底槽/凑副可清完，再按路线反向建堆；不是先乱堆再赌搜索。
    const logical = { ...position, blocks: position.blocks.map(block => block.location === 'board' ? {
        ...block, definition: definitions!.get(block.definition.id)!,
        placement: { ...block.placement, pile: undefined, coveredBy: [], blockedBy: [] },
    } : block) };
    // 暂缓危险将牌也属于手动路线；不借用未来奖励预演，再按正式策略重放。
    const route = proveManualClearingRoute(logical, { remaining: 96, visited: 0 }, control);
    if (!route) return null;
    const byId = new Map(board.map(block => [block.definition.id, block]));
    const routed = new Set(route);
    const ordered = randomOrder(board.filter(block => !routed.has(block.definition.id)), random)
        .concat(route.slice().reverse().map(id => byId.get(id)!));
    // 改为全桌面 2D R2 塑料常数低差异散点 + 自然扰动，彻底消除对角线带状聚拢并保持可解证明不破。
    const padX = 64, padYTop = 60, padYBot = 64;
    const minX = AREA.left + padX, maxX = AREA.right - padX;
    const minY = AREA.top + padYTop, maxY = AREA.bottom - padYBot;
    const spanX = Math.max(80, maxX - minX), spanY = Math.max(120, maxY - minY);
    const phiX = 0.7548776662466927, phiY = 0.5698402909980532;
    const baseU = random(), baseV = random();
    const raw = ordered.map((block, index) => {
        const count = block.definition.cards.length as 1 | 2;
        const hidden = concealedOnBoard(position, block, concealed);
        // 独立 2D R2 准随机步进叠加随机扰动：全桌面均匀铺满、自然微斜（±22°），无对角线斜排。
        const u = (baseU + index * phiX + (random() - .5) * 0.16 + 1) % 1;
        const v = (baseV + index * phiY + (random() - .5) * 0.16 + 1) % 1;
        const x = minX + u * spanX;
        const y = minY + v * spanY;
        const angle = (random() - .5) * 44;
        const tilt = hidden === 'back' ? 180 : hidden === 'edge' ? 90 : (random() - .5) * 10;
        const pose = upright(x, y, angle, count, tilt);
        return { id: block.definition.id, count, order: index, pose: containPilePose({ ...pose, width: pose.width + TABLE_COLLIDER_SKIN }, count, AREA) };
    });
    const poses = new Map(supportPlan(raw, false, undefined, TABLE_VIEW_TILT).tiles.map(tile =>
        [tile.id, { ...tile.pose, width: 86, depth: tile.pose.depth + 1 }]));
    const next = { ...position, blocks: position.blocks.map(block => {
        const definition = definitions!.get(block.definition.id), pile = poses.get(block.definition.id);
        return definition && pile ? { ...block, definition, placement: { ...block.placement, pile } } : block;
    }) };
    return { next, blockIds: board.map(b => b.definition.id), clearingRoute: route };
}

/** 候选仅在后台计算，完整路线通过才交付；搜索失败不输出半成品牌桌。 */
export function redealBoard(position: RulesPosition, seed: number, concealed?: ConcealedCards, mayContinue?: () => boolean): BoardToolChange | null {
    const cancelled = {};
    const control: SearchControl | undefined = mayContinue ? { checkpoint: () => { if (!mayContinue()) throw cancelled; } } : undefined;
    try {
    for (let attempt = 0; attempt < 8; attempt++) {
        control?.checkpoint();
        const candidate = redealCandidate(position, (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0, concealed, control);
        if (!candidate) continue;
        let route = candidate.clearingRoute && completeCommittedClearingRoute(candidate.next, candidate.clearingRoute, control);
        if (!route) {
            const fallback = proveClearingRoute(candidate.next, { remaining: 32, visited: 0 }, control);
            // 备用搜索的路线也必须按正式提交策略复验，不能让回退分支绕过证书检查。
            route = fallback && completeCommittedClearingRoute(candidate.next, fallback, control);
            if (!route) continue;
        }
        control?.checkpoint();
        return { ...candidate, clearingRoute: route };
    }
    } catch (error) { if (error !== cancelled) throw error; }
    return null;
}

> 2026-11-11 道具增补。`use-tool` 携带当前局号、道具类型和可选的当帧牌桌姿态。`tool-used` 给出实际受影响的 BlockID。磁铁继续走选牌与串行结算。移出和翻面只更新目标块的落位。洗牌可替换桌面牌面和位置，保持在槽、已凑副、已消除的牌与实体库存。拒绝时不提交牌局变更。

> 2026-11-11 当前增补：运动选牌与正式落稳协议沿用。取消 `tail-rebuilt`。`endgame-planned` 的 `changes` 最多一项，且 `before/after` 只有一个实体牌面不同。`route` 必须经过真实规则验证，`retained` 为空。若无此事件，则按实际结算继续，剩牌原位保留。表现层依事务和事件顺序驱动单实例特效，牌局立即提交。

> 2026-11-11 TABLE-FLOW-06 历史增补：运动中的选牌可携带本 revision 的完整桌牌姿态，姿态与选牌同事务；正式落稳的 `settle-layout` 仍需通过实体相交校验。该批曾保留局部重组与网格兜底，已由上条覆盖。见[该批验证](../../docs/reports/TABLE-FLOW-06.md)。

> 2026-11-11 ENGINE-PHYSICS-05：负责人退回手写开场后，Main改用Cocos原有Ammo/Bullet，最多24个活动刚体，低速/无穿插后停放，真实撞击与抽牌排队唤醒；不强制回预设落点。新局沿外圈自由落牌，同局重组先安排安全出生位、固定朝向后做短原生落稳，允许水平让位。实际姿态/角度经GameSession校验再用于命中，严格七格及endless-v4/888-v10不变。旧MahjongRigidTable/3.6秒强制归位仅作历史，不是当前Main运行路径。Web五档通关、356游戏测试通过；人工视觉、编辑器GUI、微信/真机仍待验。详见[报告与人工表](../../docs/reports/ENGINE-PHYSICS-05.md)。

> 2026-11-10 TABLE-CONTACT-03当前执行口径：严格七格，吃碰杠胡/听牌均不得超额入槽；6格+双块必拒绝，拒绝保持revision不变。历史“虚拟入槽/可救”描述由此覆盖。生成endless-v4、固定888-v10，保留存档关号，拒绝旧内容版本回放。受限手写物理须以同一倾斜支撑平面、OBB与四元数同步呈现/命中；没有承重侧立牌托住悬空斜牌的固定假姿态。透明字面不改色，牌壳PBR关闭自发光，光照以Main与Bootstrap一致配置为准。新增108严格容量规划回归，五档以本轮报告为准。

> 2026-11-05最新LEVEL-02增补：生成模式endless-v2，普通组合尾局防护、活牌重组与retired载体/实体张数审计、编辑器异步销毁约定，以[无限关卡规范](../02_架构与接口/无限关卡与难度_V1.md)顶部为准；历史固定关条目仅作回归，不将旧“只胡后检查”或“历史定义长度等于实体张数”用于新模式。

# MVP V2 接口与数据约定

> 2026-11-01 RULE-FIX-01已实现：吃/碰/杠要求底槽两个整块相邻。胡牌结算先模拟清除并验证剩余完整路线；先保留原牌，再尝试少量改牌，必要时少清大招组并保留本次待清除实体作为配牌，修复单双块配比。总张数、BlockID、双块整体和每种牌最多四张守恒；不自动删除孤牌，不复活历史removed。保留组标记reassembled，everBroken历史保留，不重新获得原始完整组资格。正式关卡ensureSolvableAfterWin=true。每次提交的规划都有完整合法路线；这不表示玩家任意误操作均获胜。108张为纯算法样本，未扩展正式关卡和平台验收。

日期：2026-10-25。历史契约版本 V2.1；当前契约版本 V2.9（八型规则；保留R0.2、直接遮挡及仅吃相邻）。配合 `需求设计/02_架构与接口/MVP_GAME_ARCHITECTURE_V2.md`，是编码契约而非已存在 API。
状态更新（2026-10-26）：核心数据、规则、会话与表现已有实现，本文是当前公共契约基线；具体API须和实际源码及测试核对，不把设计签名当成逐字实现清单。可增加私有辅助函数，不可擅自改变业务语义/依赖方向；后续物理等能力不能据此自动视为已实现。阶段状态见[项目进度](../项目进度.md)。

## 1. 文件归属

| 拟建文件 | 职责/公共面 |
|---|---|
| `Domain/CardTypes.ts` | Suit、Rank、Card、牌面相等比较 |
| `Domain/BlockTypes.ts` | BlockID、GroupID、BlockDefinition、位置类型 |
| `Domain/LevelDefinition.ts` | LevelDefinition、Placement、GroupDefinition、LevelIssue |
| `Domain/GameState.ts` | GamePhase、MeldRecord、WinningHand、规则输入/中间态、私有事务草稿及不变量 |
| `Domain/CombinationResolver.ts` | 纯函数 enumerateCandidates、chooseCandidate |
| `Domain/HandResolver.ts` | 四副、听牌、瞬胡、听牌就地抵消 |
| `Domain/UltimateResolver.ts` | 番型及不可变目标快照 |
| `Domain/BoardRules.ts` | canSelect、可点集合、组完整/遮挡推导 |
| `Domain/TerminalRules.ts` | canVirtualInsert、Won/Lost/Stalled 派生 |
| `Domain/LevelValidator.ts` | validateLevel；列出全部错误，不带引擎副作用 |
| `Config/Level888.ts` | 唯一固定关数据 `LEVEL_888` |
| `Config/RecommendedSolution888.ts` | 推荐命令 BlockID 顺序；无特殊通关逻辑 |
| `Config/PresentationConfig.ts` | 相机映射、尺寸、颜色、动画/物理预算；无 cc 类型 |
| `Application/GameCommand.ts` | 输入/拒绝原因 |
| `Application/GameEvent.ts` | 已提交事实与视觉信息，不发起规则变化 |
| `Application/GameSnapshot.ts` | 对外深只读 DTO |
| `Application/GameSession.ts` | 唯一状态所有者及同步事务入口 |
| `Application/GameReplay.ts` | 回放和规范化状态摘要；不含墙钟/引擎对象 |
| `Presentation/GameRoot.ts` | 绑定快照/事件、输入和 View，不初始化第二个 App |
| `Presentation/UI/BoardInput.ts` | 单触点 TouchEnd、命中、命令提交与测时 |
| `Presentation/UI/{Hud,Buffer,Meld,Result}View.ts` | 纯 2D 渲染，不实现配方 |
| `Presentation/Table3D/TableProjector.ts` | 统一坐标转换、设计命中框与投影 |
| `Presentation/Table3D/{Board,Block}View.ts` | 固定 Mesh 与投影文字/高亮绑定 |
| `Presentation/Table3D/TileVisualPool.ts` | 程序生成节点的有界复用；不得另造资源管理器 |
| `Presentation/Table3D/TilePhysicsAdapter.ts` | 刚体替身、固定步/预算、暂停及清理 |
| `Presentation/EffectPresenter.ts` | 事件去重、非阻塞编排及超时 |
| `Bootstrap/GameBootstrap.ts` | 唯一 App 帧驱动与 composition root |
| `Diagnostics/{MvpCaseRunner,MvpPerformanceProbe}.ts` | 开发白盒与有界测量，正式 UI 不依赖 |

文件名 `{A,B}` 表示两个文件，不是真的花括号文件名。避免为了照表空建全部文件；随任务分批创建真实实现。

## 2. 关卡静态契约

~~~ts
type Suit = 'wan' | 'tong' | 'tiao';
type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type BlockID = string; // 校验 /^B\d{2}$/，Level888 还校验精确 B01～B32
type GroupID = string; // 同理 G01～G16
interface Card { readonly suit: Suit; readonly rank: Rank; }
type BlockDefinition =
  | { readonly id: BlockID; readonly groupId: GroupID;
      readonly kind: 'single'; readonly cards: readonly [Card] }
  | { readonly id: BlockID; readonly groupId: GroupID;
      readonly kind: 'identicalPair' | 'sequencePair'; readonly cards: readonly [Card, Card] };
interface MahjongPilePose { readonly x:number;readonly y:number;readonly width:number;readonly depth:number;readonly tilt:number;readonly angle:number;readonly rotation?:readonly [number,number,number,number]; }
interface Placement {
  readonly blockId: BlockID;
  readonly x: number; readonly y: number; // 左上原点，块中心，设计像素
  readonly layer: 1 | 2 | 3;
  readonly blockedBy: readonly GroupID[]; // 历史组锁兼容；当前不作为输入权威
  readonly pile?:MahjongPilePose;
  readonly coveredBy?: readonly BlockID[]; // v4必须提供；直接上盖离开board立即解锁
}
interface GroupDefinition {
  readonly id: GroupID;
  readonly blockIds: readonly [BlockID, BlockID];
}
interface LevelDefinition {
  readonly id: '888'; readonly contentVersion: string;
  readonly concealedBlocks?: Readonly<Record<BlockID, 'back' | 'edge'>>;
  readonly blocks: readonly BlockDefinition[];
  readonly groups: readonly GroupDefinition[];
  readonly placements: readonly Placement[];
}
~~~

静态配置无完整组“吃/碰/杠/将”强制锁定字段；组表的类型用于内容校验，不限制跨组组合。
若校验用参考组类型，不能让 CombinationResolver 以它替代真实牌面计算。
contentVersion 当前为 `888-v9`（八型规则升版）；表现调参不改它；牌池/布局/规则再改动须负责人批准并升版。
LevelValidator 除静态检查外，完整推荐回放由 Application 测试调用，避免 Domain 导入 Application 形成环。

## 3. 会话最小接口

~~~ts
type GamePhase = 'Collecting' | 'Tenpai' | 'Won' | 'Lost';
type GameCommand =
  | {readonly kind:'settle-layout';readonly sessionId:string;readonly baseRevision:number;readonly tiles:readonly {readonly id:BlockID;readonly pose:MahjongPilePose}[]}
  | { readonly kind: 'select'; readonly sessionId: string; readonly blockId: BlockID }
  | { readonly kind: 'restart'; readonly sessionId: string };
type RejectReason = SelectionRejection | 'stale-session' | 'busy';
interface SessionOptions {
  readonly level: LevelDefinition;
  readonly nextSessionId: () => string; // 装配层单调分配，不来自 Date/随机
  readonly onSubscriberError?: (error: unknown) => void;
}
interface GameSession {
  getSnapshot(): GameSnapshot;
  dispatch(command: GameCommand): CommandResult; // 同步；不 await 动画
  subscribe(listener: (result: AcceptedCommand) => void): () => void;
  dispose(): void;
}
type CommandResult = AcceptedCommand | {
  readonly accepted: false; readonly reason: RejectReason;
  readonly sessionId: string; readonly revision: number;
};
interface AcceptedCommand {
  readonly accepted: true;
  readonly snapshot: GameSnapshot;
  readonly events: readonly GameEvent[];
}
~~~

`new GameSession(options)` 初始化 revision=0 并通过 getSnapshot 取得初始局面；订阅不隐式发一遍初始成功命令。
接受 select：同一 session、revision+1。拒绝不通知成功监听、不递增、不改变状态；UI 根据 reason 提示。规则内部异常作为异常上报，不伪装成 accepted=false 的正常玩家拒绝。
restart 校验旧 sessionId（终局也可执行），从 nextSessionId 获取新 ID，revision=0，返回新局快照及 `session-restarted` 事件；不可复用旧 ID。
GameSession 本体和 subscribe 订阅由场景 Scope 持有，restart 不 dispose/recreate 控制器、不清空长期订阅。Round Scope 只持有局内任务和表现；只有场景退出才 dispose 控制器。
重开结果的 envelope 使用新局 ID；GameRoot 收到快照局号改变时，先结束旧局表现 Scope、建立新 Scope，再渲染/消费事件，不能把合法重开误当旧事件丢弃。
dispose 后禁止 dispatch/subscribe 并抛清晰生命周期错误；不能静默复活局面。
subscribe 中同步重入 dispatch 返回 busy；监听器异常隔离并送诊断，其他监听仍通知，已提交结果仍 accepted。
onSubscriberError 是注入的纯诊断接口，其异常也不能破坏提交；不把 Logger/cc 导入 Application。
公共 DTO 不直接暴露可变 Map/Set。调用方可以读、拷贝、序列化，但不取得内部状态引用。

GameSession 的构造签名为 `constructor(options: SessionOptions)`；上面的 interface 约束实例公共面，不表示可以实例化 TS interface。

R0.1 将牌规则：将牌只在 Tenpai 成立；一个同牌双块可独立成将（占 1 个 BlockID），两个相同单块可成将（占 2 个 BlockID）；顺子双块不作将，已参与副牌的 Block 不可复用。四副完成时若底槽已有合法将牌立即胡；未满四副不生成将牌候选。稳定满七且无候选立即 Lost，不再检查桌面救牌。

R0.2 双块将同组清理：`UltimateSnapshot.pairCleanup` 记录同组残块；来源 GroupID 必须来自真实 Block，残块在 board/buffer 时整块清理，已在 meld/pair/removed 时为空；两单块将为空。残块不计入手牌/目标/番型/威力，不按牌面跨组清理，不增加目标数量；清理后在同一事务完成底槽压缩、组状态、遮挡和终局判断。

## 4. 快照与事件

GameSnapshot 至少包含：

- sessionId/revision/levelId/contentVersion/phase。
- board：按固定 BlockID 排序的只读块条目，含 blockId、placement、cards、selectable、拒绝/遮挡原因、`none`/`normal`/`tenpai-match`/`winning-pair` 高亮。目标 removed 不再进入 board。
- buffer：紧凑 BlockID 列表，派生每块 startSlot、slotCount、只读 cards；occupiedSlots=总牌数 ≤7。
- melds：最多四副，含 meldId、kind、两 BlockID 和全部 cards（杠 4 张），按形成顺序。
- groups：intact/broken/removed 供诊断；UI 不能改。
- terminal：null 或 Won/Lost 原因；stalled 仅诊断标志，非第五个玩法状态。
- audit：已消费牌/块的只读摘要或测试可用的守恒视图，不泄露可变存储。

事件统一 envelope：`{ sessionId, revision, eventId, kind, payload }`。一条命令的 eventId 按事务内序号稳定生成；相同命令回放可复现。

| kind | payload 的必要数据 | 禁止用途 |
|---|---|---|
| `block-selected` | blockId、原 board 设计位置、最终去向、是否虚拟入槽 | 不再自行向 buffer 追加 |
| `combination-resolved` | 类型、两 BlockID、完整 cards、是否进入计番区 | 不从动画回调增加副牌 |
| `phase-changed` | from/to | 不靠动画切状态 |
| `ultimate-resolved` | effectId、番型、完整四副一将冻结副本、目标组及每组两块、配置设计位置 | 不从当前 UI 反算番型/目标 |
| `board-unlocked` | newlySelectable BlockID | 不修改 coveredBy 图 |
| `session-ended` | Won/Lost、原因 | 不延迟数据胜负 |
| `session-restarted` | oldSessionId/newSessionId | 不接收旧局完成回调 |

表现先按 result.snapshot 更新真实可交互表示，再按 events 创建临时替身。
event 的原位/目标位是设计坐标/逻辑区域信息，不得含 world Vec3/Node。若最终已消除，不生成临时第八格，飞牌直达结算视觉区。
ultimate-resolved 在生成目标快照后、同事务清除目标完成后对外发布，snapshot 是该事务的最终稳定状态。不能将渲染时的 board 当作旧目标数据源。
Session 内部消费完成的逻辑大招队列在公开稳定快照中为空；视觉 pending 数另由表现诊断统计，不参与 Won。

### 4.1 固定的公开类型

以下与前面的 TS 片段组成一份可严格类型检查的契约。是文档类型，不是游戏实现。
GamePhase、BlockLocation、MeldRecord、WinningHand、UltimateSnapshot 和规则输入类型归 Domain；
GameSnapshot、GameEvent 与命令/会话接口归 Application，禁止 Domain 反向 import Application。

~~~ts
type BlockLocation = 'board' | 'buffer' | 'meld' | 'pair' | 'removed';
type SelectionRejection = 'terminal' | 'unknown-block' | 'not-on-board' |
  'blocked' | 'locked' | 'insufficient-space';
type GroupIntegrity = 'intact' | 'broken' | 'removed';
type MeldKind = 'chi' | 'peng' | 'kong';
type Fan = 'sigang' | 'qingpeng' | 'qingyise' | 'quandaiyao' | 'yitiaolong' | 'pengpenghu' | 'duanyaojiu' | 'pinghu';
type FanResult =
  | { readonly fan: 'sigang'; readonly power: 5 }
  | { readonly fan: 'qingpeng'; readonly power: 5 }
  | { readonly fan: 'quandaiyao'; readonly power: 3 }
  | { readonly fan: 'yitiaolong'; readonly power: 3 }
  | { readonly fan: 'duanyaojiu'; readonly power: 2 }
  | { readonly fan: 'qingyise'; readonly power: 5 }
  | { readonly fan: 'pengpenghu'; readonly power: 2 }
  | { readonly fan: 'pinghu'; readonly power: 1 };
interface MeldRecord {
  readonly meldId: string;
  readonly kind: MeldKind;
  readonly blockIds: readonly [BlockID, BlockID];
  readonly cards: readonly Card[]; // chi/peng=3；kong=4，运行时校验
}
type PairRecord =
  | { readonly pairKind: 'twoSingles'; readonly blockIds: readonly [BlockID, BlockID];
      readonly cards: readonly [Card, Card]; } // 两个相同单块
  | { readonly pairKind: 'doubleBlock'; readonly blockIds: readonly [BlockID];
      readonly cards: readonly [Card, Card]; }; // 一个同牌双块独立成将
interface WinningHand {
  readonly melds: readonly [MeldRecord, MeldRecord, MeldRecord, MeldRecord];
  readonly pair: PairRecord;
}
// 候选也必须区分单块将/双单块将；不能把 blockIds/indices/orders 改成无约束数组。
type MatchCandidate =
  | { readonly kind: MeldKind; readonly blockIds: readonly [BlockID, BlockID];
      readonly bufferIndices: readonly [number, number]; readonly enterOrders: readonly [number, number];
      readonly cards: readonly Card[]; }
  | { readonly kind: 'pair'; readonly pairKind: 'twoSingles';
      readonly blockIds: readonly [BlockID, BlockID]; readonly bufferIndices: readonly [number, number];
      readonly enterOrders: readonly [number, number]; readonly cards: readonly [Card, Card]; }
  | { readonly kind: 'pair'; readonly pairKind: 'doubleBlock';
      readonly blockIds: readonly [BlockID]; readonly bufferIndices: readonly [number];
      readonly enterOrders: readonly [number]; readonly cards: readonly [Card, Card]; };
interface TargetBlock {
  readonly definition: BlockDefinition;
  readonly placement: Placement;
}
interface UltimateTarget {
  readonly groupId: GroupID;
  readonly layer: Placement['layer'];
  readonly blocks: readonly [TargetBlock, TargetBlock];
}
interface PairCleanupRecord {
  readonly sourceGroupId: GroupID;
  readonly blockId: BlockID;
  readonly previousLocation: 'board' | 'buffer';
  readonly cards: readonly Card[];
}
type UltimateSnapshot = FanResult & {
  readonly effectId: string;
  readonly sessionId: string;
  readonly revision: number;
  readonly hand: WinningHand;
  readonly targets: readonly UltimateTarget[];
  readonly pairCleanup: readonly PairCleanupRecord[];
};
type TerminalState =
  | { readonly outcome: 'Won'; readonly reason: 'board-and-buffer-cleared' }
  | { readonly outcome: 'Lost'; readonly reason: 'full-buffer-stable' }
  | null;
interface BoardBlockSnapshot {
  readonly concealed?: 'back' | 'edge'; // 桌面隐藏，选取后底槽揭示
  readonly definition: BlockDefinition;
  readonly placement: Placement;
  readonly selectable: boolean;
  readonly disabledReason: 'blocked' | 'locked' | 'terminal' | null;
  readonly highlight: 'none' | 'normal' | 'tenpai-match' | 'winning-pair';
}
interface BufferBlockSnapshot {
  readonly blockId: BlockID;
  readonly cards: readonly Card[];
  readonly startSlot: number; // 从 0 起，紧凑且与前块连续
  readonly slotCount: 1 | 2;
}
interface GroupSnapshot {
  readonly groupId: GroupID;
  readonly integrity: GroupIntegrity;
  readonly everBroken: boolean; // 即使后来 removed，也不抹去曾被点击的事实
  readonly remainingBoardBlockIds: readonly BlockID[];
}
interface BlockAudit {
  readonly blockId: BlockID;
  readonly location: BlockLocation;
  readonly enterOrder: number | null;
}
interface GameSnapshot {
  readonly sessionId: string;
  readonly revision: number;
  readonly levelId: LevelDefinition['id'];
  readonly contentVersion: string;
  readonly phase: GamePhase;
  readonly board: readonly BoardBlockSnapshot[];
  readonly buffer: readonly BufferBlockSnapshot[];
  readonly occupiedSlots: number;
  readonly melds: readonly MeldRecord[];
  readonly groups: readonly GroupSnapshot[];
  readonly terminal: TerminalState;
  readonly stalled: boolean;
  readonly audit: {
    readonly totalTileCount: number;
    readonly blocks: readonly BlockAudit[]; // 包含全部 32 块，ID 唯一
  };
}
interface GameEventPayloads {
  readonly 'block-selected': {
    readonly blockId: BlockID;
    readonly from: Placement;
    readonly finalRegion: 'buffer' | 'meld' | 'removed';
    readonly virtualInsert: boolean;
  };
  readonly 'combination-resolved': {
    readonly meld: MeldRecord;
    readonly counted: boolean;
  };
  readonly 'phase-changed': { readonly from: GamePhase; readonly to: GamePhase };
  readonly 'ultimate-resolved': UltimateSnapshot;
  readonly 'board-unlocked': { readonly newlySelectable: readonly BlockID[] };
  readonly 'session-ended': NonNullable<TerminalState>;
  readonly 'session-restarted': { readonly oldSessionId: string; readonly newSessionId: string };
}
type GameEvent = {
  [K in keyof GameEventPayloads]: {
    readonly sessionId: string;
    readonly revision: number;
    readonly eventId: string;
    readonly kind: K;
    readonly payload: GameEventPayloads[K];
  }
}[keyof GameEventPayloads];
~~~

将牌信息随 ultimate-resolved.hand.pair 发布，不再假装将牌是第五副。
startSlot/牌数/番型威力/phase 与 terminal 的对应关系由运行时不变量及测试验证，不能只靠 TS 类型断言。
事件序号按事务事实发生顺序生成，统一在最终提交后发布；中间过程不对外发布半成品快照。
GameSnapshot.board 按 definition.id 排序，groups/audit 按 ID 排序；buffer/melds 按玩法顺序，不能为了排序破坏入槽/形成顺序。

### 4.2 纯规则函数输入/输出

以下输入和返回值均归 Domain；不含局号、引擎对象或 Application 类型。内部辅助函数自由拆分，公共签名变更走批准流程。

~~~ts
interface RuleBlock {
  readonly definition: BlockDefinition;
  readonly placement: Placement;
  readonly location: BlockLocation;
  readonly enterOrder: number | null;
}
interface RuleGroup {
  readonly definition: GroupDefinition;
  readonly integrity: GroupIntegrity;
  readonly everBroken: boolean;
}
interface RulesPosition {
  readonly phase: GamePhase;
  readonly blocks: readonly RuleBlock[];
  readonly groups: readonly RuleGroup[];
  readonly bufferIds: readonly BlockID[];
  readonly melds: readonly MeldRecord[];
  readonly logicalLocks: readonly BlockID[]; // 事务目标锁，不由物理/动画写入
}
// MatchCandidate 的受约束联合已在上方 §4.1 定义；此处仅复用，避免重复声明。
type SelectionProbe = { readonly legal: true } |
  { readonly legal: false; readonly reason: SelectionRejection };
interface HandStep {
  readonly next: RulesPosition;
  readonly combination: MatchCandidate;
  readonly counted: boolean;
  readonly winningHand: WinningHand | null;
}
interface LevelIssue { readonly code: string; readonly path: string; readonly message: string; }
declare function validateLevel(level: LevelDefinition): readonly LevelIssue[];
declare function enumerateCandidates(position: RulesPosition): readonly MatchCandidate[];
declare function chooseCandidate(position: RulesPosition, newBlockId: BlockID | null): MatchCandidate | null;
declare function applyCombination(position: RulesPosition, candidate: MatchCandidate): HandStep;
declare function canSelect(position: RulesPosition, blockId: BlockID): SelectionProbe;
declare function canVirtualInsert(position: RulesPosition, blockId: BlockID): SelectionProbe;
declare function calculateFan(hand: WinningHand): FanResult;
declare function selectUltimateTargets(position: RulesPosition, limit: 1 | 2 | 3 | 5): readonly UltimateTarget[];
declare function evaluateTerminal(position: RulesPosition): {
  readonly terminal: TerminalState; readonly stalled: boolean;
};
declare function assertPositionInvariants(position: RulesPosition): void;
~~~

函数归属：LevelValidator.validateLevel；CombinationResolver.enumerateCandidates/chooseCandidate；
HandResolver.applyCombination；BoardRules.canSelect；TerminalRules.canVirtualInsert/evaluateTerminal；
UltimateResolver.calculateFan/selectUltimateTargets；GameState.assertPositionInvariants。

- validateLevel 返回全部问题，空数组才有效；不自动修配置。
- canSelect 只做终局/牌存在/board/coveredBy/逻辑锁验证（undefined仅用于历史组锁fixture）；canVirtualInsert 额外做实际容量与新块成组模拟，即使容量未满也必须先通过 canSelect，不提交任何状态。
- chooseCandidate 在内部用同一枚举器和已定比较器选唯一候选；newBlockId=null 表示稳定扫描阶段。
- applyCombination 只接受当前 position 中的合法候选，返回新的事务中间态、是否进入计番区和可选的完整胡牌快照。第四副瞬胡也在此检查既有对子；消费本手、番型/目标与大招清除由 GameSession 的下一步骤完成。
- 中间态不得作为 getSnapshot 的结果暴露；GameSession 必须完成稳定扫描、大招和终局后才提交。
- selectUltimateTargets 的 limit 必须来自 calculateFan 的 power，不能由 UI 传入。零合格目标时返回空数组。
- assertPositionInvariants 在稳定提交点检查 ID/去向守恒、紧凑 ≤7、计番上限与终局一致性；校验失败抛错，不部分提交。

## 5. 回放与测试接口

GameReplay 输入 `{ levelId, contentVersion, commands }`；固定初始 ID 分配器，输出每步 accepted/reason、phase、buffer、melds、group/board 状态、番型/目标摘要及最终状态摘要。
对比结果必须忽略性能时间/物理轨迹，却不能忽略命令顺序、拒绝原因或目标集合。摘要按 ID 排序规范化，不依赖对象属性或 Map 无意的遍历顺序。
不要求写入磁盘或持久化“回放系统”；测试在内存执行。未来要保存需另行批准。
白盒用专门 fixture 工厂构造合法边界状态并校验，不给 GameSession 公共 API 加任意 setState。
所有预期应从需求手工推导，不能用同一 Resolver 给测试生成“标准答案”。

## 6. 引擎边界契约

TableProjector：`designToWorld / worldToUi / screenToDesign / getHitRect`。使用可复用输出对象降低活跃效果逐帧分配；视口或安全区变化时集中刷新。
BlockView：`bind(blockId, definition) / render(snapshotEntry) / reset / dispose`，只展示，无规则状态写入。
TileVisualPool：程序生成白膜节点专用 pool；可复用真正的 Prefab 时才使用现有 GameObjectPool.registerPrefab，不伪造 Prefab 或猜测存在的 spawnFactory。创建预算、租借中集合、关闭及回收语义必须测试。
TilePhysicsAdapter：`play(proxy, params, effectScope) / pause / cancelAll / getDiagnostics / dispose`。返回可取消控制句柄，完成/取消/超时只收尾视觉，永不回调 GameSession 修改状态。
EffectPresenter：`present(events, snapshot) / pause / resume / cancelSession(id) / dispose`；旧局/重复 eventId 忽略，错误按最新快照恢复。所有 pending 有界且可清零。G05 就保留暂停接口，G06 可在内部接入刚体适配。
GameRoot：`mount(session, sceneScope) / pause / resume / unmount`；统一由 Bootstrap 前后台监听调用 pause/resume，UI 不访问私有 state，资源走场景所有权。
具体 `cc` API 在编码前用 Creator 3.8.8 的真实声明确认，禁止 `as any` 或补假 `.d.ts` 掩盖错误。

## 7. 兼容与变更

上述公共接口要改变时，在当前批次报告原因、影响模块和需同步的用例，获得负责人批准后同步文档与调用方。局部私有函数拆分无需冒充需求变更，但仍受该批文件范围约束。
尚未实现的 API 不承诺兼容旧游戏；通用框架已经通过的公共面不得为了麻将随意破坏。

TABLE-PHYSICS-02：concealed为桌面表现约束，GameSession对隐藏牌输出highlight=none；UI不暴露真实牌面提示。普通select命令直接入槽，未新增flip命令。运动不改状态，落定后恢复输入。

## TABLE-DYNAMIC-03 动态落稳接口（V2.7）

新增命令：`{kind:'settle-layout',sessionId,baseRevision,tiles:[{id,pose}]}`。pose含x/y/width/depth/angle/tilt，可选归一化四元数rotation:[x,y,z,w]；全部为纯数据，Application不引用cc。Placement.pile保存落稳姿态；board快照复制冻结，ReplaySummary.layout保存实际姿态。重复/缺失/未知ID、过期revision、非法数值和四元数拒绝busy；成功revision+1，返回新快照和空事件集。该命令不代表自动选择或自动消牌。

主表现使用Ammo现有引擎后端，代理位置/四元数原样投影；禁止将欧拉角回写到活跃刚体。隐藏状态也从牌面实际法线推导，不能让倾倒后的暗牌泄露提示。

GameSnapshot.moveCount单独累计接受的select，settle-layout不计玩家步数；重开清零。revision继续标识所有已提交事务，不能拿revision当操作步数。

V2.8：配方相邻限制仅对chi生效，peng/kong/pair不要求相邻；枚举器/比较器仍唯一。虚拟入槽复用同一枚举器，因此跨位置碰/杠可解除新增块导致的临时超容量，稳定满七失败未改。版本888-v8。

V2.9 / 888-v9：八型优先级为四杠、清碰、清一色、全带幺、一条龙、碰碰胡、断幺九、平胡；威力5/5/5/3/3/2/2/1。makeUltimateSnapshot接收完整FanResult受约束联合，不可把未知类型退化成平胡。回放继承Fan联合，旧内容版本不混用。实际清除仍由targets和残局规划确定。


## 2026-11-05 LEVEL-01 · 新生成模式增量

已批准并实现递增关卡、360秒计时、gapPair、最高324张、按局库存及一体双块。新模式接口和职责见[无限关卡V1](无限关卡与难度_V1.md)；旧888 DTO/48张条款为固定回归依据，不限制新模式。GameSession独占写入，HUD/动画不计算胜负；Framework保持不变。跨关回放必须显式登记下一关配置。实际平台验证见[交付报告](../../docs/reports/LEVEL-01.md)，不代签微信/真机。


## 2026-11-10 · TABLE-CONTACT-02实施增量

生成关endless-v3大残局允许零实体退休载体扩容，并通过transfers将仍存活实体重新组合；库存总张数不变，历史消除不复活。动态inventory.blockIds/groupIds才是当前有效载体集合，不能假定初始化ID集合恒定。重组按配方重新配组、标记reassembled/everBroken，失去旧完整组的大招资格；真实位置来自pile，layer仅兼容组元数据。GameSession同事务发送tail-rebuilt与endgame-planned，表现层不得自行改牌或判胜。48～324张的构造只有经真实规则逐步证明Won才提交；必要时保留本次待清除手牌，不自动清孤牌。详见docs/reports/TABLE-CONTACT-02.md。透明字面使用glyphs_alpha与共享unlit材质，禁止再按锁定/听牌状态调暗字面。

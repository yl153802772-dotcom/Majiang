# 通用 Cocos 框架 V1

新增通用周结算核心`Core/WeeklyCompetition.ts`：北京时间周一换周、按成功事务服务器业务时间整局归周、凭据幂等、周／历史积分原子更新。事务和服务器时钟均由端口注入，不依赖Game或设备时间。服务接入及未上线边界见[ARENA-WEEKLY-09](../../docs/reports/ARENA-WEEKLY-09.md)。

目标：Cocos Creator 3.8.x，当前实际工程版本 3.8.8，支持 2D/3D 项目的通用基础设施。
当前版本是工程基线，微信真机通过前不能标记为生产验收完成。
旧游戏 API 不再兼容；原脚本的 .meta UUID 保留。

## 从哪里开始

1. 阅读[通用架构](../../需求设计/02_架构与接口/FRAMEWORK_V1_ARCHITECTURE.md)的模块边界、所有权和接入约束。
2. [初版验证](../../需求设计/05_历史归档/通用框架早期记录/FRAMEWORK_V1_VALIDATION.md)、[R03游戏接入加固](../../docs/reports/R03-HARDENING.md)与[FW-01通用可靠性加固](../../docs/reports/FW-01.md)分开保存；当前阶段见[项目进度](../../需求设计/项目进度.md)。
3. 本项目Main.scene当前使用唯一GameBootstrap，通过App装配resources、timers、config、presentation与game；FrameworkBootstrap是通用接入入口，不同时运行两套驱动。
4. resources/framework-smoke/config.json与早期自检记录保留，不能当作当前游戏场景或微信/真机验收。
5. UI/音频需要在启动前绑定 uiRoot/audioRoot；仅在传入根节点时启用，空 3D 场景不会隐式创建 Canvas。
6. 游戏代码已在Framework外实现。当前依据[游戏架构V2](../../需求设计/02_架构与接口/MVP_GAME_ARCHITECTURE_V2.md)，V1历史架构不再作为开工依据。

## 验证命令

- npm run check：真实引擎声明下的严格类型检查、业务残留及 Creator 转译风险检查。
- npm test：纯内核及引擎适配契约测试。cc 使用测试替身，不能代替真实 Cocos/微信运行。
- npm run benchmark：桌面 Node 微基准，不代表手机帧率或 GPU 内存。
- npm run preview:framework：在 127.0.0.1:8877 预览 build/framework-web-v1-release。
- 无需 npm install。检查工具使用已安装 Creator 内的 TypeScript；非默认安装位置设置 COCOS_TYPESCRIPT 指向 typescript.js。

## 最小用法

~~~ts
import { EventBus, LifecycleScope } from './Kernel';
import { ResManager } from './Core/ResManager';
import { Prefab } from 'cc';

type ProjectEvents = { selected: { id: string } };
const events = new EventBus<ProjectEvents>();
const scope = new LifecycleScope();
scope.add(events.on('selected', value => console.log(value.id)));
const prefab = await ResManager.Instance.acquire('prefabs/Dialog', Prefab, {
    bundle: 'ui', scope, timeoutMs: 15000
});
// prefab.value 可用于实例化；节点停用/销毁后再结束其资源作用域。
scope.dispose(); // 注销监听并释放句柄；重复释放安全。
~~~

## 重要约定

- 一个活动App只保留一个帧驱动：通用入口可用FrameworkBootstrap，本项目由GameBootstrap驱动，不并行启用；常驻策略由项目场景方案决定。
- 不要同时在组件和其他调度器中重复调用 App.update/TimerManager.update。
- 在注册完成后再 init/start；依赖以模块名显式声明。
- 使用 Array.from(map/set/iterator) 创建快照，避免当前 Creator 构建的宽松展开转译差异。
- 资源必须使用 acquire 返回的句柄或作用域管理；路径式 load/release、伪显存 LRU 和 ResType 已移除。
- Scope 是一次性的；每次界面显示或对象复用创建新的 Scope。
- 存档必须显式配置命名空间并 await flush；本地数据不提供防作弊或密码学安全保证。
- 分享 requested 仅表示已请求分享，不能用于发奖；广告仅明确 isEnded=true 才返回 completed。
- 启动不自动请求广告、分享、网络或存储。

## FW-01 可靠性接入约定（2026-10-27）

- 通用 `FrameworkBootstrap` 提供只读 `startupState`、`lastError` 和异步 `retry()`。失败完成回滚后可重试；并发重试合并。退出期间的新驱动等待旧App结束，旧启动不能复活。错误展示由项目提供；不要和GameBootstrap同时挂载。
- `runCleanups(message, actions)` 按传入顺序逐项尝试同步收尾，最后聚合抛错；`rollbackCleanups(cause, message, actions)` 保留原错误与收尾错误。二者不会等待Promise，异步模块清理由ModuleHost负责。
- 资源driver的retain须为原子操作：失败时撤回自身部分副作用。Cocos适配器对部分addRef失败执行回滚；加载/保留失败可重新获取同键资源。
- `ResourceCache.lastError` 与 `ResManager.lastError` 可检查后台/旧代次的最近加载错误，包括正常取消，不代表当前启动失败；错误不因重新初始化自动清空。driver可选onError不得抛错，观察器异常只聚合到缓存lastError。调用者仍须处理acquire/retry的Promise拒绝。
- UI创建和显示失败会撤回节点、遮罩、显示作用域与资源；onInit/onShow触发退出后不发布旧实例。keep视图在onShow中关闭自己时仍持有预制体，直到destroyUI/dispose释放。
- UI/音频/配置/动画/材质/池收尾逐项执行；某项报错仍尝试其他项，然后将错误交给调用方。音频未完成请求按初始化代次隔离，不影响新代次的并发额度。
- 广告收尾异常经CapabilityResult.error返回，不改变明确的completed/canceled/failed事实，也不阻塞Promise结算及下一次请求。框架不决定奖励策略。
- 收尾报错代表已尝试清理，不保证抛错的外部引擎/API实际释放成功；不得为了消除日志盲目重复decRef或发放奖励。

## FW-02～FW-04 能力与接入（2026-10-27）

- `PauseController`用具名开关和独立hold租约组合后台、模态、菜单等原因。`TimerManager.setGroupPaused`保留legacy原因，`holdPause`不会被另一原因的恢复撤销。
- 可选`RuntimeLifecycle`模块接受统一pauses、audio和flush；监听引擎前后台，组合GAME定时通道和音频暂停。flush必须由项目显式提供，框架不猜存档命名空间、不默认写盘；失败通过lastError/onError观察，下一次可重试。
- `ViewportLayout`提供安全区contain、设计坐标往返与正交相机参数；`ViewportService`只调整显式传入节点/相机。物理像素不重复除DPR，EXACT_FIT的非等比缩放明确拒绝；SafeAreaAdapter补齐四边，禁用恢复原Widget偏移。微信胶囊需项目传入额外顶部保留区，不能等同设备安全区。
- App默认装配`PlatformRuntime`（可用platformRuntime:false关闭）：按成对on/off能力绑定低内存和网络变化，低内存只清闲置内存资产；不自动删除磁盘缓存/存档。窗口、胶囊与网络查询按能力提供；不读取身份数据。
- `BundleManager.register`配置本地名/HTTPS来源、版本Hash、下载超时和0～2次引擎重试。卸载仍由ResManager检查owners；别名不能提前卸载共享Bundle，版本切换须先真正卸载。Cocos资产分包继续用loadBundle，原生代码分包可选SubpackageLoader；两者不要重复下载同一包。
- HTTP支持Scope取消、Web AbortController/wx RequestTask.abort和逻辑超时。HttpManager仅允许GET显式启用最多2次重试，默认0；非GET、4xx、解析错误和已取消请求不自动重试。分包同键去重，消费者独立超时/取消/进度；平台不支持中止时不伪称物理下载已取消。
- [独立示例](../FrameworkExamples/README.md)不依赖Game/UI资源；`node tools/framework-release.mjs audit`检查复用边界，`export build/<新目录> [--examples]`导出，`build build/<产物目录> [--wechat]`静态检查release包。静态工具始终保留productionReady:false，不代签真机或发布验收。

以上为通用能力，当前Game的投影/暂停/UI不会因存在新模块而自动迁移。当前实现、验证与未验证项见[FW-02～04报告](../../docs/reports/FW-02-04.md)。

## 微信游戏圈接入

当前麻将首页通过 `FunctionalPages._onClickGameClub()` 调用微信 `createPageManager()`，先 `load({ openlink })`，成功后 `show()`。`GAME_CLUB_OPENLINK` 集中保存负责人提供的跳转参数。按钮沿用 Cocos 点击事件，页面实例由首页作用域释放。需在微信环境验证该 openlink 与当前 AppID 的实际跳转结果。

开发者工具返回 `errCode=-3` 且提示不支持该功能时，用顶部「预览」生成二维码，通过手机微信扫码或体验版验证。首页会显示具体失败提示，其他错误会标明加载或显示阶段及微信错误码。

## 微信好友榜接入

`Core/Platform/FriendLeaderboard.ts` 是主域桥接：通关时调用 `recordWin(level, seconds)`，好友榜页调用 `show(contentNode)`，切换标签或关闭页调用 `hide()`。微信开放数据域使用 `SubContextView` 呈现共享画布，刷新帧率限制为 8；Web 环境返回不支持。接口只传自己的关卡和用时，不把好友资料传回主域。

子域脚本位于 `build-templates/wechatgame/openDataContext/index.js`，Cocos 微信构建会复制到 `build/<项目>/openDataContext`。`tools/wechat-build.json` 必须保留 `buildOpenDataContextTemplate: true`；`game.json` 应含 `openDataContext`。子域读 `wx.getFriendCloudStorage`、读写自己的 `wx.getUserCloudStorage`/`wx.setUserCloudStorage`，只保存较优成绩：关卡高优先，同关用时短优先。好友榜独立于世界榜云函数，榜单仅含已有云成绩的微信好友；真实好友关系和手机权限仍需真机核验。

2026-11-20 模拟器读取好友云存储返回 `errno 1026`：`please go to mp to announce your privacy usage`。须由小游戏管理员在微信公众平台完成好友数据用途的隐私声明，再用真机和两个互为好友的账号验证；声明前页面显示待配置提示，不将模拟器错误误报成好友榜成功。

世界榜客户端位于 `Core/Platform/WorldLeaderboard.ts`。游戏只从真实 Won 事件提交关卡/用时，并在排行榜页调用框架查询。世界榜进入后直接加载已有的昵称和头像；玩家尚未提供资料时展示一次用途说明，已授权用户可自动补齐，拒绝后匿名成绩照常显示。榜单底部不再显示常驻资料按钮。`world_scores` 集合保存玩家主动提供的展示资料，未通关的资料记录不进入榜单。擂台榜和世界榜共用头像加载缓存，全部页面释放后才释放图片资源；好友关系数据仍只在微信开放数据域读取。

普通局成绩用时范围统一为 `0～840` 秒。世界榜提交和待传队列、好友榜主域共用 `NORMAL_LEADERBOARD_MAX_SECONDS`；开放数据域与云函数各保留相同常量，专项测试 `node tools/check-leaderboard-timing.mjs` 校验三端行为。客户端将有效小数秒向上取整，队列、开放域和服务端保存整秒。旧待传键 `majing.world.pending.v1` 和好友托管键 `majing_friend_best_v1` 不变。世界榜继续使用 `level*1000+360-seconds`；其中 `360` 是历史排序偏移，下一关最慢 840 秒仍比前关最快 0 秒高 160 分，因此旧成绩无需迁移。

2026-12-10 本轮仅完成本地兼容修改，**未部署线上 `worldLeaderboard`**。发布延长计时版本时须同步部署云函数并更新小游戏代码（含开放数据域）；线上旧函数仍会拒绝超过 360 秒的成绩。部署失败时客户端保留待传成绩，后续可重试。


## 2026-11-27 擂台云积分与周榜接入

核心继续使用Core/WeeklyCompetition、Core/ArenaCloudQueue和Core/Platform/ArenaLeaderboard；框架不引用Game。纯规则源由云构建脚本编译重放，周期、事务与重试协议在核心定义，UI只消费服务器结果。微信文件双缓冲保留待结算记录，收到对应凭据才清除；启动／主页停留重试。当前云端六集合及权限、索引已就绪，真实PG事务合成身份集成7项通过；真机身份和完整防作弊未验。[本批证据和后台手册](../../docs/reports/ARENA-CLOUD-12.md)。

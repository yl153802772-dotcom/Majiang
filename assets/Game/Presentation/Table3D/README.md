# Table3D

当前 Main 采用 `EngineMahjongTable` 接管已有 Ammo/Bullet，外圈低位落牌再填中央，最多 24 活动体。运动触摸用当前帧实体姿态，落稳再做整桌严格相交校验。胡牌只移除被消除牌的碰撞体，不唤醒邻牌。单张修复更新字面，保留该牌的实体尺寸、位置和刚体。此前[批次报告](../../../../docs/reports/TABLE-FLOW-06.md)中的局部重组和网格兜底已取消，以下为历史。

TABLE-PHYSICS-01已增加图一风格散落堆叠和自研开局物理。MahjongPileLayout只保存表现位置/旋转/支撑深度，使用与模型相同的旋转盒命中；MahjongEntrance提供可替换接口和Drop/Ripple/Instant。主帧驱动、最多12个Block、1/60固定步/最多2子步、前台1.5秒收尾，暂停/重开/退出均有清理；静态时不跑物理。Main默认Drop；见[编辑器验收](../../../../需求设计/03_开发规范与验收/TABLE_PHYSICS_01_麻将堆叠出场与编辑器验收.md)。

本批未启用Cannon/PhysicsSystem，没有全牌自由互撞或抽牌塌堆；旧G06选中/大招动态替身、微信工具/真机和完整物理验收仍未完成，不把本次开局模块扩充成完整G06通过。

Main已通过TABLE-ART-01使用MahjongModels/MahjongBlockView加载game-3d圆角模型及既有牌面纹理，32个Block根/48张视觉牌，双块一个交互根。模型分支不创建旧HUD文字、二维描边或Ghost；底槽/副牌仍是正常2D UI。旧BlockView白膜分支仅保留兼容，不是Main运行显示。

MahjongVisualLayout只控制等比缩放、对齐、UV和视觉层距，不写玩法。九条用已制作图集，其他牌通过共享中性UV网格和3D贴花复用原透明字形，源模型/图片/UUID不改；投影入口位于上级Presentation/TableProjector.ts。
共享资源在场景寿命内复用，R03已补部分分配失败回滚和退场释放；桌面视觉仍为2D，当前固定coveredBy为选牌权威，不使用动画/实时物理落点修改规则。
TABLE-ART-01阶段负责人当时暂不添加物理，该历史记录保留；后续已授权本次开局模块。真实引擎动态刚体替身/物理池尚未实现，最多12个、双块整体、仅碰效果地板是原G06设计约束，不是已验收结果。见[静态接入历史](../../../../需求设计/03_开发规范与验收/TABLE_ART_01_3D麻将接入与验收.md)和[项目进度](../../../../需求设计/项目进度.md)。

UI-VISUAL-01已由负责人批准直接遮挡：权威姿态在Config/MahjongLayout888，纯Domain/MahjongGeometry同时服务渲染、实体命中和覆盖图。直接上盖离开board立即解锁，双块整体判定；888-v4更改姿态必须重验覆盖图/路线，不再当作完全独立的美术参数。[当前验收](../../../../需求设计/03_开发规范与验收/UI_VISUAL_01_视觉与直接遮挡验收.md)。

## 2026-11-10 · TABLE-OPENING-04 历史方案

Main真实模型已使用MahjongRigidTable＋MahjongDealPattern策略（默认PerimeterMahjongDeal），替代同时落牌。左下起步沿外圈→中心，逐步显现/滑入/旋转/触地小回弹，承托牌有质量比例的轻晃。只有已发出的牌参与支撑；碰撞排序与出场排序分开，避免把一圈连成过高的虚假支撑链。目标支撑预算一次，发牌阶段仅重算已出现牌的接触高度，不逐帧做全量静力重组。

开场固定步1/60、最多2子步，延迟跨度最多2.65秒、前台最多3.6秒收尾；暂停不追赶，重开/退出清理，静止休眠。取牌后的有限支撑运动仍上限1.65秒。桌面最多324实体张，不能继续按旧32个目标或旧Drop的12动态体限制误解当前Main；旧Drop/Ripple/Instant仅兼容fallback。

暖白PBR壳、薄绿底边、透明字面unlit保色，关闭自发光；共享模型/材质/接触阴影。game-3d运行色板改变、字面线性采样，源美术PNG/模型未改，UUID保持。详见docs/reports/TABLE-OPENING-04.md。微信工具与手机性能未验，不宣称全刚体自由翻滚或竞品逐像素一致。

TABLE-OPENING-04补充：完整围圈开场仅新Session/重开触发，同一Session的tail-rebuilt只执行短落稳。BoardView.dealSessionId与MahjongRigidTable.start(tiles, opening)共同防止每次胡牌反复播放整局发牌。

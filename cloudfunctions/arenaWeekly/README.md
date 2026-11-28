# 擂台云端积分与周榜

环境：curly-swordfish-d0fg5hnq69a77751，函数arenaWeekly。2026-11-27通过CloudBase插件更新并复核Active，超时60秒；六集合与权限、周榜索引已就绪。真实云数据库的隔离集成7项通过，微信真机身份链路未验，不能当作完整发布验收。[本批报告](../../docs/reports/ARENA-CLOUD-12.md)。

## 当前链路

1. start：从微信上下文取身份，服务器随机发180张牌局seed及唯一attemptId；同nonce重试复用同一局。
2. chunk：分块上传正式GameSession成功命令，不允许覆盖已写入的同序号内容。
3. submit：服务器按种子和同版本纯规则重建牌局，逐命令重放，重算基础／连击分。客户端总分、身份和结算时间不作为依据。
4. 周结算：凭据、周积分、云端历史分和验证状态原子提交；周一北京时间00:00换周，以成功事务中的服务器业务结算时间整局归周。
5. list：只返回当前周前50名及本人名次／分数，昵称复用已授权world_scores资料，无资料用匿名名称。周榜同分暂并列显示，不新增奖励排序政策。

客户端核心ArenaCloudQueue持久化原attempt及操作记录；微信平台适配使用双文件＋小Storage指针，避免较大物理记录写入单键。响应丢失保留记录，重启／页面停留时重试，首次成功凭据固定归属周。

## 部署和初始化

```sh
node tools/build-arena-weekly.mjs
node tools/check-arena-weekly.mjs
node tools/check-arena-cloud.mjs
node tools/check-arena-cloud-storage.mjs
```

build脚本使用现有Creator TypeScript，生成weekly-core.js和单文件rules.js，不安装打包器。rules.js重用Game的Application／Domain／Config，与客户端同一规则源。不要手改生成文件。

实际云函数为Nodejs16.13、60秒超时、256MB；配置通过插件应用，cloudbaserc.arena.json记录同一目标。部署SDK使用项目已有wx-server-sdk 5.0.1-beta.1。重放保留原始逐帧顺序，最多100000条命令、128个分块；已独立验证37501条的十分钟计时与结束记录，避免旧30000条上限拒绝正常长局。

在云控制台测试输入：

```json
{"action":"initialize"}
```

initialize不依赖微信OPENID，只创建下述固定六集合，不接受集合名、分数、权限或玩家数据，不覆盖已有记录。真正start／submit／list／status／settle均要求微信身份；控制台无微信身份的业务调用返回身份不可用是正常行为，不能伪造OPENID做真实账号验收。

六集合已通过DescribeDatabaseACL逐个复核ADMINONLY（客户端禁止直接读写）；PG环境的通用DescribeResourcePermission接口不适用，使用官方文档数据库ACL接口，不使用CUSTOM规则：

- arena_attempts：服务器发牌凭据，按attemptId的SHA256键存储。
- arena_trace_chunks：操作记录，按attemptId＋index键存储。
- arena_verified_attempts：服务器规则重算后的合法成绩，客户端没有创建verified记录接口。
- arena_settlements：不可变首次成功凭据，不能每周清理。
- arena_weekly_scores：按玩家＋periodId保存周积分；period_points复合索引已建立并复核，periodId升序、points降序。
- arena_totals：云端已验证历史累计分，与原本地历史分不混用。

数据库返回的客户端_openid标记记录会被拒绝，榜单也过滤该标记；这只是额外保护，不能替代权限设置。集合未就绪／权限错误时应显式失败，不能临时改成客户端直写。

## 业务边界

- 目前接入的是首摆对局的云端验证及周榜；发布擂台／分享挑战／真实守擂事件仍待接入，不把首摆当守擂发奖。
- 胡牌仍按现有空分值接口，未擅自增加分；超时补时等参数沿用已有代码，不另行定稿。
- 重放验证库存、容量、组合、事件计分及基本服务器时长上界；客户端物理帧来源、暂停真实性、视频及道具支付凭据还没有独立平台认证，不能宣称完全防作弊。
- 原本地历史分保留在钱包及主页，不自动导入云周榜；云端历史只累计接入后验证成功的成绩。周榜清零不清理旧周流水或资源。
- 不设置HTTP公共入口，不提供客户端传入任意分数写榜的接口。SDK身份和数据库权限需真实微信端验证。

## 已知交付限制

本批Web和微信本地构建Finished；微信构建配置已固定正式AppID，不再每次生成touristappid后手工修正。总包68226695字节，仍超过项目检查器30MB预算，主要是game-arena美术包38921537字节；未改检查阈值，未上传发布。周榜API返回前50名，页面每页7名、本人独立显示；远程授权头像沿用核心平台适配、页面退出释放，失败保留默认头像。微信主页累计积分读取云端已验证历史分，本地旧记录保留但不自动导入云榜。两微信真账号、真实微信客户端成绩与权限拒绝、真机重试、远程头像实际下载仍待验；隔离真实事务测试不等于两微信真账号验收。

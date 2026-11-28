# RESOURCE-PACKAGING-01：无损资源优化与远程分包

日期：2026-11-27。负责人授权：在保留视觉效果的基础上压缩、合图、同步必要代码、设置分包并验证流程。

## 实际结果

| 指标 | 本批前 | 最终验证构建 |
| --- | ---: | ---: |
| 微信主包 | 2,827,958 B | 2,829,074 B |
| 微信上传部分（含本地分包） | 68,226,695 B | 25,743,432 B |
| 远程擂台资源 | 无 | 23,915,740 B |
| 本地与远程合计 | 68,226,695 B | 49,659,172 B |

上传部分低于项目30,000,000 B门禁；全部内容较原构建减少约27.2%。这些是磁盘文件统计，微信实际上传统计仍须在开发者工具复核。

## 资源处理

- 43项历史资源移至 `temp/resource-optimization-v1/unused/`，约18.96 MB；包括旧公共按钮/榜单行预制体和仅由它们引用的旧图集。移动前核对了当前场景、页面、脚本与元数据引用。
- 34张大图使用现有 `cwebp -lossless -exact` 无损编码，保留UUID、尺寸、RGBA像素。使用sharp逐张解码比较Buffer完全相等，源码文件减少11,414,815 B；构建总收益以表格为准，不能把源码收益直接累加为构建收益。
- 新增6个擂台自动图集：主页、榜单、胜利、发起、金色字图、默认头像；另新增1个HUD图集，容纳24个UI切片。保持SpriteFrame UUID与预制体节点布局。
- 现有功能页plist图集、位图字体专属图集和动画序列继续使用原有的专门组织方式。整屏背景、3D字面及动画序列没有混进UI切片图集。
- 自动图集最大2048×2048，禁旋转、2像素间隔、边缘扩展、线性采样。合图旨在减少纹理切换，不保证每个局部目录都减小字节数；HUD合图使本地构建约增加0.89 MB，已计入最终25.74 MB。
- WebP减少传输与磁盘体积；没有据此宣称GPU解码后纹理内存降低。字体保留字体页PNG，避免位图字库依赖丢失。
- 原资源及配置备份：`temp/resource-optimization-v1/before.tgz`。未修改玩法、费用、计分或云端数据。

详细变换与RGBA哈希见 [assets.json](resource-optimization-v1/assets.json)。`tools/optimize-resources.mjs`是有重复执行保护的本批处理工具；新的美术交付需要重新审核动态引用后再建立新批次，不能直接覆盖这次清单。

## 分包与构建入口

`settings/v2/packages/builder.json`新增远程预设，`ArenaV1.meta`使用该预设；`game-arena`为远程Bundle，其余核心资源保留微信原生本地分包。微信平台的擂台脚本保留在 `src/bundle-scripts/game-arena`，没有远程下载执行脚本。开启MD5资源版本，避免更新后复用同URL旧资源。

新增入口：

```sh
npm run build:wechat -- --server https://你的资源域名/majing/版本目录
```

该命令需要现有Cocos Creator 3.8.8；可用 `MAJING_CREATOR`覆盖可执行文件路径。服务器地址也可通过 `MAJING_RESOURCE_SERVER`传入。没有地址时明确失败，不生成假生产配置。命令会备份旧输出再干净构建，为 `project.config.json`增加远程目录上传排除规则，并执行分包门禁。

仅本机联调：

```sh
npm run build:wechat -- --local-test --server http://127.0.0.1:8896
```

本轮已实际执行该本机命令。输出是 `build/resource-wechat-validation/`，里面服务器地址只用于电脑本机验证，不能用作线上或手机体验版。`build/majing-wechat-subpackages/`旧产物未冒充本批验证包。

远程交付包：`build/resource-upload-v1/remote-resources.zip`，ZIP完整性实际检查通过。解压后将整个 `remote/` 目录上传到构建时指定的服务器基础路径，保留相对路径。单个URL示意：`https://你的资源域名/majing/版本目录/remote/game-arena/config.<hash>.json`。

正式上线顺序：提供HTTPS地址→用该地址重新构建→先上传本次remote目录→检查本次清单文件与资源可达→配置微信后台下载所需合法域名→使用相配的小游戏本地包真机验收。保留旧版本远程文件，避免仍运行旧代码的用户发生404。不能把两个构建版本的清单和资源混用。

`temp/resource-optimization-v1/remote-manifest.json`记录本次远程文件大小与SHA256，且明确标记 `localTestOnly`。未部署或上传任何线上资源。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| Creator微信干净构建与MD5配置 | 产物生成，构建日志Finished；构建入口通过 |
| `node tools/check-wechat-packages.mjs build/resource-wechat-validation` | 通过：主包/总量、本地分包、远程排除、开放数据域、四页预制体和12个动态金字路径 |
| `node tools/check-framework.mjs` | strict 158个源文件及框架边界扫描通过 |
| `node tools/check-resource-flow-web.mjs` | 最终Web构建10项通过，运行错误0，1条环境屏幕方向警告 |
| `node tools/check-resource-network-web.mjs` | 5项通过，运行异常0 |
| 无损像素与ZIP完整性 | 34张逐像素一致；ZIP无损坏 |

流程回归覆盖：180张真实物理发牌、27种单牌/联牌牌面、满槽继续、模拟视频复活、拒绝后胜利结算、发起页真实分数、关闭/规则/取消、再战费用及广告回退、超时结算、普通模式324张发牌。测试调用诊断入口和隔离测试钱包，不代表真实广告或云端成绩验收。

网络回归覆盖：首页不提前请求擂台远程资源、阻断远程URL后返回首页、恢复网络后重试、150ms延迟/2MB每秒下加载、排行榜往返、同会话重复打开没有新增远程请求。阻断测试有意触发加载失败，不能计作正常联网运行报错。

证据：[流程与截图](resource-optimization-v1/flow/web-matrix.json)、[网络请求与结果](resource-optimization-v1/network.json)。

## 尚未验证

未提供正式CDN/HTTPS域名；尚未验证微信开发者工具真实下载、微信iOS/Android真机、弱网进程中断后重启、磁盘缓存满、CDN版本切换与回滚。当前复用Cocos完成文件缓存；没有实现字节级断点续传。Web缓存复用检查不等于微信磁盘缓存验收。

Creator日志仍有既有 `GameState → TerminalRules → GameState` 循环依赖构建警告和构建子进程结束的SIGTERM调试信息；本批未修改相关业务模块。最终产物与运行检查通过，不把这些日志写成已修复。

本批结论：资源优化、分包配置和本机远程流程完成；正式CDN及微信真机验收待服务器地址配置后进行。

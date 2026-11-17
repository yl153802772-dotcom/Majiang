# Majiang · Cocos 微信小游戏

Cocos Creator **3.8.8** + TypeScript strict。正式场景为 `assets/scenes/Main.scene`。本目录包含构建和预览所需的源码、运行资源与工程配置。微信真机验收待完成。

## 克隆与运行

```sh
git clone https://github.com/yl153802772-dotcom/Majiang.git
```

1. 使用 **Cocos Creator 3.8.8**，在 Dashboard 中添加克隆目录下的现有工程；该目录包含 `package.json`、`assets` 和 `settings`。
2. 等待首次资源导入完成。`library`、`temp`、`profiles` 由编辑器自动生成，无需从仓库下载，也无需安装 npm 依赖。
3. 打开 **`assets/scenes/Main.scene`**，点击编辑器预览运行。
4. Main 根节点的 `GameBootstrap.layoutOnly` 应关闭，运行真实 MVP；勾选时只查看 UI 和背景，不能取牌。

## 工程内容

| 路径 | 用途 |
|---|---|
| `assets/` | Main 场景、运行代码、预制体、有效资源及配套 `.meta` |
| `settings/` | Creator 工程与微信分包设置 |
| `tools/` | 微信构建预设、类型和包体检查 |
| `需求设计/`、`AGENTS.md`、`开发日志.md` | 当前定稿、协作规则和实际验证记录 |

## 可选命令行检查

先用 Creator 打开工程，生成 `temp/tsconfig.cocos.json`；使用支持 `node --import` 的 Node.js。检查器复用已安装 Creator 的 TypeScript，不需要 `npm install`。

```sh
npm run check
npm run check:game
```

macOS 默认查找 Creator 3.8.8 安装目录。Windows/Linux 或自定义安装位置需将 `COCOS_TYPESCRIPT` 指向该 Creator 自带的 `typescript/lib/typescript.js`，随后运行命令；不要提交本机绝对路径或生成的 `temp`。

## 微信小游戏分包

从工程的真实目录路径使用 Creator 3.8.8 的构建预设。Creator CLI 在构建日志显示 Finished 时返回 36。

```sh
cd -P .
"/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator" \
  --project "$PWD" --build "configPath=$PWD/tools/wechat-build.json"
npm run check:wechat
```

把 `build/majing-wechat-subpackages` 导入微信开发者工具。预设使用游客 AppID，真机调试时在构建面板填入项目 AppID。按以下顺序验收。

1. 清缓存后进首页，只下载启动场景、引擎依赖和 `game-home`。首页和暂停、规则、失败静态页共用一张图集。
2. 点「开始游戏」后才请求 `game-3d`。下载期间保留首页和暂停状态，失败后点击重试。进入牌局后后台准备 `game-vfx`，未准备好时先显示基础反馈。
3. 分别通关和失败，每次只请求对应的 `game-result-success` 或 `game-result-failure`。动画就绪前保留静态插画，结算按钮可以照常使用。离开结果页后通过作用域释放图集引用。

业务资源通过 Cocos `loadBundle` 和项目 `ResManager` 从微信本地分包加载。麻将模型、动效和结算的资源路径以各自 Bundle 根目录为准。

## 备份还原

本机 `.archive/` 中的项目归档包含历史美术、预览、测试、报告、旧构建与缓存。归档内沿用整理前的相对路径，同目录的 SHA-256 清单列出归档成员。先解压到独立目录，再按需恢复原路径，避免覆盖当前工程设置。可用 `zstd -dc <归档文件> | tar -xf - -C <还原目录>` 解压。

后续协作先遵守 [AGENTS.md](AGENTS.md)，再读 [当前需求](需求设计/01_需求定稿/MVP_FINAL.md) 和 [接口契约](需求设计/02_架构与接口/MVP_V2_CONTRACTS.md)。

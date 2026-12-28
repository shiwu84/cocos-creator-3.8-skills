# Cocos Creator 3.8.8 独立 Agent 工具包

可直接复制到任意 **Cocos Creator 3.8.8** 游戏工程根目录使用的独立规范与辅助工具包。无外部 npm 依赖，无额外常驻服务；所有规范严格基于官方 `'cc'` / `'cc/env'` API 与 Node.js >= 18。

## 快速接入

将本仓库中的以下内容复制到目标游戏工程根目录（保留原目录层级）：

- [`AGENTS.md`](AGENTS.md)
- [`.agents/skills/cocos-creator-3.8/`](.agents/skills/cocos-creator-3.8/SKILL.md)

复制后即可让 Agent 在游戏根目录自动识别工程规范与按需参考手册；若目标工程已存在自己的 `AGENTS.md`，将本仓库 `AGENTS.md` 中的强制不变量与技能入口链接合并进去即可。

## 目录结构

```text
.
├── AGENTS.md                                      # Agent 顶层入口与强制不变量
├── README.md                                      # 工具包说明与使用方式
├── .gitignore                                     # 基础忽略规则（保留 .agents/）
├── LICENSE
└── .agents/skills/cocos-creator-3.8/
    ├── SKILL.md                                   # 技能路由与开工/验收顺序
    ├── references/
    │   ├── rules.md                               # 工程硬规则、WYSIWYG 边界与资产检查
    │   ├── core-architecture.md                   # 场景/节点/组件/预制体/脚本五柱架构
    │   ├── split-screen.md                        # 1280×720 双人左右各半屏分屏方案
    │   ├── scene-transition-persist.md            # 常驻根过场节点与防重入状态机
    │   ├── bundle-and-preload.md                  # Asset Bundle 配置、预加载与两步卸载
    │   ├── ui-adaptation.md                       # 动态策略防黑边、Widget 与 SafeArea
    │   ├── api-3.8.8.md                           # 3.8.8 API 查证、迁移与差异警示
    │   ├── gameplay.md                            # 玩法闭环、输入、物理射线、音频与存档
    │   ├── effect-material.md                     # .effect 编写、材质实例化与程序化贴图
    │   ├── spine.md                               # Spine 3.8 运行时规范（排雷 3.8.75/4.2）
    │   ├── render-pipeline.md                     # 自定义渲染管线、MSAA、Batcher2D 与动态网格
    │   └── build-platform-verify.md               # 官方 CLI 构建、小游戏、Android/HarmonyOS 验收
    ├── scripts/
    │   ├── check-assets.cjs                       # .meta/UUID/Bundle/__id__ 资产检查
    │   ├── capabilities.cjs                       # 声明/配置/源码检索（支持中文别名）
    │   ├── scene-hint.cjs                         # 多场景与挂载脚本盘点
    │   └── serve-web.cjs                          # 本地 127.0.0.1 Web 构建产物托管
    └── examples/
        ├── SplitScreenController.ts               # 单屏 ↔ 双人左右半屏切换与输入路由
        ├── SceneTransitionManager.ts              # 常驻根过场与 Bundle 预加载管理
        ├── TapRound.ts                            # 最小可玩回合与重开闭环
        ├── KeyboardMovement2D.ts                  # 读取编辑器锚点的 2D 键盘移动
        ├── PlatformSmoke.ts                       # 平台特性与安全区尺寸冒烟诊断
        └── hit-flash.effect                       # 3.8.8 受击闪白着色器模板
```

## 核心工程约定

- **分辨率与双人分屏**：统一 `1280×720`（16:9 横屏），动态切换 `FIXED_HEIGHT` / `FIXED_WIDTH` 防黑边（禁用 `SHOW_ALL`）；双人模式固定为左右各半屏（1P `Rect(0, 0, 0.5, 1)`，2P `Rect(0.5, 0, 0.5, 1)`），配合百分比 `Widget` HUD（`左屏HUD`、`右屏HUD`、`分屏分割线`）。
- **编辑器所见即所得（WYSIWYG）**：静态 UI、面板、按钮、道具、出生点锚点、预制体层级、初始 Transform、`UITransform`、`Widget` 与默认相机均在 `.scene`/`.prefab` 编辑器配置；代码仅负责运行时位移、物理速度、`Camera.rect`/跟随/震动、`tween`、状态切换与动态实例化/`NodePool`。
- **中文 `@property` 与中文命名**：每个暴露给编辑器的 `@property` 均写明中文 `displayName` 与 `tooltip`；所有业务场景节点（内置 `Camera`、`Canvas` 除外）及 `.prefab` 文件名与根节点均使用中文。
- **常驻过场与分包预加载**：过场节点直接置于 `Scene` 根并调用 `director.addPersistRootNode`；共享资产归入 `common` Bundle，切换完成后严格按 `releaseAll()` → `removeBundle()` 两步释放旧包。
- **官方 3.8.8 API**：严格使用 `'cc'` 与 `'cc/env'` 模块导入；废弃 API 迁移与非 3.8.8 差异见 [`.agents/skills/cocos-creator-3.8/references/api-3.8.8.md`](.agents/skills/cocos-creator-3.8/references/api-3.8.8.md)。

## 独立辅助脚本（Node.js >= 18）

在目标 **Cocos Creator 3.8.8 游戏工程根目录**执行：

```sh
# 1. 盘点全部场景、autoReleaseAssets 及挂载脚本
node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs --project .
node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs --project . --json

# 2. 检索 3.8.8 API 声明、项目配置、引擎特性与源码（支持中文别名）
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs Node.addComponent --project . --kind api --exact
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs 分屏 --project .
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs designResolution --project . --kind config --json

# 3. 检查 Git 暂存区资产（--all 为全量扫描 assets/）
node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs
node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs --all

# 4. 托管 Web 构建产物用于本地预览与多分辨率验收
node .agents/skills/cocos-creator-3.8/scripts/serve-web.cjs --dir build/web-mobile --port 8765
```

所有脚本均支持 `--help` 查看完整参数。

## 验收基准

交付涉及画面、UI、分屏或过场的改动时，需在真实预览或构建中核验 `1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）四档视口无黑边、无拉伸、无关键 HUD 裁切，且对应玩家交互正常。

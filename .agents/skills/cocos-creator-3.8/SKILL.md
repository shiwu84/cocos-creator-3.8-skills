---
name: cocos-creator-3.8
description: Cocos Creator 3.8.8 游戏开发与工程规范。用于 1280×720 16:9 横屏与双人左右各半屏分屏、常驻根过场节点、Asset Bundle 分包与场景预加载、Widget/SafeArea 多分辨率防黑边、编辑器所见即所得（WYSIWYG）边界、中文 @property 与中文节点/预制体命名、对象池与组件架构、Gameplay/物理/输入、Spine 3.8、Effect 材质、自定义渲染管线（CRP），以及官方 CLI 构建与多平台验证。
---

面向 **Cocos Creator 3.8.8** 的独立工程技能包。所有业务脚本统一从 `'cc'` 与 `'cc/env'` 导入，并遵守本目录的工程红线与所见即所得边界。

## 开工顺序

1. **先读项目上下文**：用 `node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs --project .` 盘点场景、脚本挂载与 `autoReleaseAssets`；涉及陌生 API 时用 `node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs <符号或中文主题> --project .` 核验 `temp/declarations/cc.d.ts`。
2. **锁定硬规则**：涉及资产编辑、UI、分屏、预制体或脚本新建时，先按 [工程硬规则](references/rules.md) 对齐基准。
3. **按分支加载参考**：只打开与当前任务匹配的参考手册与示例代码，避免一次性读入无关文档。
4. **交付前核验**：完成资产变更后运行 `node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs`（未暂存时加 `--all`），并在真实预览/构建中核验 `1280×720`、超宽（`1680×720`）与偏方（`1024×768`、`1152×720`）画面无黑边及对应玩家交互。

## 强制基线（单源摘要）

- **引擎 API**：仅用 Cocos Creator 3.8.8 官方 `'cc'` / `'cc/env'`；疑难迁移与禁用旧 API 查 [3.8.8 API 核验与迁移](references/api-3.8.8.md)。
- **分辨率与分屏**：统一 `1280×720`（16:9 横屏），动态 `FIXED_HEIGHT` / `FIXED_WIDTH` 防黑边；双人模式固定为左右各半屏（1P `Rect(0, 0, 0.5, 1)`，2P `Rect(0.5, 0, 0.5, 1)`）。
- **所见即所得（WYSIWYG）**：静态 UI、锚点、初始 Transform、`UITransform`、`Widget` 与默认相机在 `.scene`/`.prefab` 编辑器配置；代码仅负责运行时位移、物理速度、`Camera.rect`/跟随/震动、`tween` 与对象池/动态生成；勿与 `Widget.AlignMode.ALWAYS` 争抢位置尺寸。
- **中文注解与命名**：每个 `@property` 均写明中文 `displayName` 与 `tooltip`；所有业务场景节点（内置 `Camera`、`Canvas` 例外）及 `.prefab` 文件名与根节点均使用中文。

## 参考手册路由

| 任务分支 | 参考文档 |
| --- | --- |
| 强制规范、WYSIWYG 边界、中文 `@property`/命名、提交前资产检查 | [references/rules.md](references/rules.md) |
| 场景/节点/组件/预制体/脚本五柱架构、生命周期、`NodePool`、事件解耦 | [references/core-architecture.md](references/core-architecture.md) |
| `1280×720` 双人左右半屏分屏、双相机参数、百分比 `Widget` HUD、双人输入与射线 | [references/split-screen.md](references/split-screen.md) |
| 常驻根节点过场、独立高优先级过场相机、单例守卫、防重入状态机与旧包释放 | [references/scene-transition-persist.md](references/scene-transition-persist.md) |
| 内置/自定义 Asset Bundle、压缩与分包、`preloadScene`、引用计数与两步卸载 | [references/bundle-and-preload.md](references/bundle-and-preload.md) |
| `1280×720` 设计分辨率、动态策略防黑边、`Widget` 模式、`SafeArea` 分层与尺寸监听 | [references/ui-adaptation.md](references/ui-adaptation.md) |
| 3.8.8 特性、`temp/declarations/cc.d.ts` 查证、2.x/旧 3.x 废弃迁移与版本差异 | [references/api-3.8.8.md](references/api-3.8.8.md) |
| 玩法状态机与重开、2D/3D 输入与物理射线、动画音频、本地存档、`Label` 描边阴影 | [references/gameplay.md](references/gameplay.md) |
| `.effect` 编写与 GLSL 移植、UBO 对齐、`getMaterialInstance(0)`、程序化贴图 | [references/effect-material.md](references/effect-material.md) |
| Spine 3.8 导入与导出（排除 3.8.75 原生与 4.2）、实时模式、换装与中断清理 | [references/spine.md](references/spine.md) |
| 自定义渲染管线（CRP）、WebGL2/WebGPU 离屏 MSAA、`Batcher2D`、动态网格与 GFX | [references/render-pipeline.md](references/render-pipeline.md) |
| 官方 CLI 构建（36/32/34）、小游戏、Android 16KB、HarmonyOS NEXT API 21 与验收 | [references/build-platform-verify.md](references/build-platform-verify.md) |

## 独立辅助脚本（Node.js >= 18，零依赖）

| 脚本 | 用途 |
| --- | --- |
| [scripts/check-assets.cjs](scripts/check-assets.cjs) | 检查 Git 暂存区（或 `--all` 全量 `assets/`）的 `.meta` 配对、Bundle 标记、UUID 与 `__id__` 越界 |
| [scripts/capabilities.cjs](scripts/capabilities.cjs) | 检索 `temp/declarations/*.d.ts`、`settings/v2/packages/*.json`、引擎与 `assets/` 源码（支持中文别名） |
| [scripts/scene-hint.cjs](scripts/scene-hint.cjs) | 扫描所有 `.scene` 与 `.ts.meta`，列出 `autoReleaseAssets` 及挂载脚本组件状态 |
| [scripts/serve-web.cjs](scripts/serve-web.cjs) | 以 `127.0.0.1` 本地静态服务托管 Web 构建产物，便于预览与冒烟验收 |

## 可复用示例代码

| 示例 | 适用场景 |
| --- | --- |
| [examples/SplitScreenController.ts](examples/SplitScreenController.ts) | `1280×720` 单屏全屏 ↔ 双人左右各半屏切换、动态防黑边、双人键鼠/手柄/分半屏触摸路由 |
| [examples/SceneTransitionManager.ts](examples/SceneTransitionManager.ts) | `director.addPersistRootNode` 常驻根过场、Bundle 预加载进度、`tween` 淡入淡出与安全卸载 |
| [examples/TapRound.ts](examples/TapRound.ts) | 最小可玩回合与重开闭环（WYSIWYG 绑定、中文 `@property`、对称监听注销） |
| [examples/KeyboardMovement2D.ts](examples/KeyboardMovement2D.ts) | 读取编辑器初始坐标的 2D 键盘移动（支持 1P WASD / 2P 方向键） |
| [examples/PlatformSmoke.ts](examples/PlatformSmoke.ts) | 平台特性、窗口/可视/安全区尺寸与尺寸变更监听冒烟诊断 |
| [examples/hit-flash.effect](examples/hit-flash.effect) | Creator 3.8.8 兼容受击闪白着色器模板（配合 `getMaterialInstance(0)` 独立控制） |

---
name: cocos-creator-3-8
description: Cocos Creator 3.8.8 游戏开发闭环技能包 v2：提供三层知识库（core/domains/playbooks）、manifest.json 智能路由、P0/P1/P2 分级规范、工程洞察（Project Inspector）、端到端验证流水线（Verify Pipeline）、API 查证（capabilities）、14 项基准自检与 14 项路由/API 评测及经验迭代。覆盖双人左右各半屏分屏（通用分辨率，默认 1700×720）、常驻根过场、Asset Bundle 预加载、Widget/SafeArea 防黑边、UI 精准布局与视觉规范、WYSIWYG 边界、中文 @property 与命名、Spine 3.8、Effect、CRP、DrawCall 合批、内存泄漏、Box2D 物理排障、小游戏 4MB 首包瘦身、黑屏排障与音效并发防截断。
---

面向 **Cocos Creator 3.8.8** 的闭环工程技能包（`schemaVersion: 2`，`version: 2.0.0`）。所有业务脚本统一从 `'cc'` 与 `'cc/env'` 导入，并严格遵守 [`manifest.json`](manifest.json) 与 [工程硬规则](knowledge/core/rules.md) 定义的 P0/P1/P2 分级规范。

## 五步闭环开工顺序

1. **工程洞察与任务路由（Inspect）**：运行 `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs inspect --project . --for "<当前任务>"` 一次读懂版本、目标设计分辨率、Bundle、分屏相机、预制体、脚本、近期 `open` 经验及匹配的 Top 知识文档；陌生 API 用 `cocos-skill.cjs api <符号> --project .` 核验。
2. **锁定优先级与基线（Prioritize）**：对照 [knowledge/core/rules.md](knowledge/core/rules.md) 对齐 P0/P1/P2 与冲突裁决顺序（`P0 > P1 > P2`；实际 `cc.d.ts` > 文档；`.scene/.prefab` > 静态假设；`.cocos-skill.json` 仅可覆盖 P1/P2，禁跳过 P0）。
3. **按层按需实施（Route & Implement）**：只读取当前任务命中的 `knowledge/core/`、`knowledge/domains/` 或 `knowledge/playbooks/` 文档与对应 `examples/` 模板，避免一次性读入无关内容。
4. **端到端验证与自修（Verify）**：完成编辑后运行 `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .`（增量加 `--files a.ts,b.ts`），发现 P0 阻断原地修复至通过；涉画面/UI/分屏时再在真实预览或构建核验项目基准比例（默认 `1700×720`）及 `1280×720`、`1680×720`、`1024×768`、`1152×720` 无黑边及交互正常。
5. **沉淀与回归评测（Iterate & Eval）**：真实踩坑或用户纠正写入 `evolution/lessons.jsonl`（`record-lesson.cjs add`）；修改本技能包后执行 `cocos-skill.cjs eval --mode self`（14/14，含 `edge-cases-project` 零误报与 14 项路由/API 测试），再用 `sync-skill.cjs` 双向同步。

## 强制基线（单源摘要）

- **引擎 API（P0）**：仅用 Cocos Creator 3.8.8 官方 `'cc'` / `'cc/env'`；疑难迁移与禁用旧 API 查 [knowledge/core/api-3.8.8.md](knowledge/core/api-3.8.8.md)。
- **分辨率与分屏（P0/P1）**：设计分辨率以 `settings/v2/packages/project.json` 为准（支持 `.cocos-skill.json` 覆盖，默认 `1700×720` 横屏），按实际宽高比动态 `FIXED_HEIGHT` / `FIXED_WIDTH` 防黑边（禁用 `SHOW_ALL` / `EXACT_FIT`）；双人固定左右各半屏（1P `Rect(0, 0, 0.5, 1)`，2P `Rect(0.5, 0, 0.5, 1)`，默认单侧 `850×720`）。
- **所见即所得（WYSIWYG，P0/P1）**：静态 UI、锚点、初始 Transform、`UITransform`、`Widget` 与默认相机在 `.scene`/`.prefab` 配置；代码仅驱动运行时位移（用 `setPosition` 禁直改 `position.x/y/z`）、`Camera.rect`/跟随/震动、`tween` 与 `instantiate`/`NodePool`，勿与 `Widget.AlignMode.ALWAYS` 争抢位置尺寸。
- **中文注解与命名（P1）**：每个 `@property` 均写明中文 `displayName` 与 `tooltip`；业务场景节点（`Canvas`/`Camera` 例外）与 `.prefab` 文件名/根节点均使用中文。
- **资产与 Bundle（P0）**：成对维护 `.meta` 与 UUID；释放旧 Bundle 严格先 `bundle.releaseAll()` 再 `assetManager.removeBundle(bundle)`。

## 三层知识库路由表

完整文档列表与中英文触发词注册于 [`manifest.json`](manifest.json)。

### 核心层（`knowledge/core/`）

| 任务分支 | 文档 |
| --- | --- |
| P0/P1/P2 优先级矩阵、冲突裁决、`.cocos-skill.json`、WYSIWYG 与资产规范 | [knowledge/core/rules.md](knowledge/core/rules.md) |
| 3.8.8 API 查证、`temp/declarations/cc.d.ts`、2.x/旧 3.x 废弃迁移与差异警示 | [knowledge/core/api-3.8.8.md](knowledge/core/api-3.8.8.md) |
| 场景/节点/组件/预制体/脚本五柱架构、生命周期、`NodePool` 与事件解耦 | [knowledge/core/core-architecture.md](knowledge/core/core-architecture.md) |
| 闭环迭代、经验三级晋升、`manifest.json` 维护与跨项目同步 | [knowledge/core/skill-iteration.md](knowledge/core/skill-iteration.md) |

### 领域层（`knowledge/domains/`）

| 任务分支 | 文档 |
| --- | --- |
| 双人左右半屏分屏（默认 `1700×720`）、双相机参数、百分比 `Widget` HUD、双人输入与射线 | [knowledge/domains/split-screen.md](knowledge/domains/split-screen.md) |
| 常驻根节点过场、独立高优先级过场相机、单例守卫、防重入状态机与旧包释放 | [knowledge/domains/scene-transition-persist.md](knowledge/domains/scene-transition-persist.md) |
| 内置/自定义 Asset Bundle、压缩与分包、`preloadScene`、引用计数与两步卸载 | [knowledge/domains/bundle-and-preload.md](knowledge/domains/bundle-and-preload.md) |
| 通用设计分辨率、动态策略防黑边、`Widget` 模式、`SafeArea` 分层与尺寸监听 | [knowledge/domains/ui-adaptation.md](knowledge/domains/ui-adaptation.md) |
| UI 精准布局、九宫格赋值顺序、视觉层次、截图自审闭环与世界/UI 遮挡关系 | [knowledge/domains/ui-visual-craft.md](knowledge/domains/ui-visual-craft.md) |
| 玩法状态机与重开、2D/3D 输入与物理射线、动画音频、本地存档、`Label` 描边阴影 | [knowledge/domains/gameplay.md](knowledge/domains/gameplay.md) |
| `.effect` 编写与 GLSL 移植、UBO 对齐、`getMaterialInstance(0)`、程序化贴图 | [knowledge/domains/effect-material.md](knowledge/domains/effect-material.md) |
| Spine 3.8 导入导出（排除 3.8.75 原生与 4.2）、实时模式、换装与中断清理 | [knowledge/domains/spine.md](knowledge/domains/spine.md) |
| 自定义渲染管线（CRP）、WebGL2/WebGPU 离屏 MSAA、`Batcher2D`、动态网格与 GFX | [knowledge/domains/render-pipeline.md](knowledge/domains/render-pipeline.md) |
| 官方 CLI 构建（36/32/34）、小游戏、Android 16KB、HarmonyOS NEXT API 21 与验收 | [knowledge/domains/build-platform-verify.md](knowledge/domains/build-platform-verify.md) |

### 实战剧本层（`knowledge/playbooks/`）

| 问题场景 | 剧本 |
| --- | --- |
| UI DrawCall 过高、合批打断、`Batcher2D`、`dynamicAtlas` 与 `Label.CacheMode` 优化 | [knowledge/playbooks/ui-drawcall-batching.md](knowledge/playbooks/ui-drawcall-batching.md) |
| 切场景后显存/内存暴涨、`RenderTexture`/`addRef`/`decRef`/`NodePool` 泄漏审计 | [knowledge/playbooks/memory-leak-audit.md](knowledge/playbooks/memory-leak-audit.md) |
| Box2D 2D 碰撞回调销毁刚体锁死、3D 穿透/隧道效应、触发器与延迟队列 | [knowledge/playbooks/physics-2d-3d-pitfalls.md](knowledge/playbooks/physics-2d-3d-pitfalls.md) |
| 微信/抖音小游戏 4MB 首包瘦身、`start-scene`、分包/远程 Bundle 与 ASTC/MD5 Cache | [knowledge/playbooks/minigame-first-screen.md](knowledge/playbooks/minigame-first-screen.md) |
| 启动黑屏、无法点击、闪退、黑边、`localSetLayout` 等运行时报错分诊排障 | [knowledge/playbooks/debugging-triage.md](knowledge/playbooks/debugging-triage.md) |
| 高频 `playOneShot` 音效截断、小游戏 `InnerAudioContext` 延迟/泄漏、语音池与并发限流 | [knowledge/playbooks/audio-concurrency-truncation.md](knowledge/playbooks/audio-concurrency-truncation.md) |

## 清单、评测与进化资产

| 文件 | 用途 |
| --- | --- |
| [manifest.json](manifest.json) | v2 技能清单：优先级定义、冲突裁决、20 篇知识文档与中英文触发词、脚本与评测路径 |
| [evals/cases.json](evals/cases.json) | 14 道含优先级标注（P0/P1/P2）的 Cocos Creator 3.8.8 基准评测用例 |
| [evals/routing-cases.json](evals/routing-cases.json) | 14 道中文意图路由与 API 查证准确度测试用例 |
| [evals/rubric.md](evals/rubric.md) | P0 门禁评分、零误报/100% 召回标准、A/B 回归对比与合并门槛 |
| [evolution/lessons.jsonl](evolution/lessons.jsonl) | 真实项目踩坑与纠正的只追加经验台账（`open` → `promoted` → `archived`） |

## 统一入口与独立脚本（Node.js >= 18，零依赖）

推荐通过 [scripts/cocos-skill.cjs](scripts/cocos-skill.cjs) 统一调用：

| 脚本 | 用途 |
| --- | --- |
| [scripts/cocos-skill.cjs](scripts/cocos-skill.cjs) | **统一门面入口**：分发 `inspect` / `api` / `validate` / `verify` / `eval` / `assets` / `scenes` / `lesson` / `sync` / `serve` |
| [scripts/inspect-project.cjs](scripts/inspect-project.cjs) | **Project Inspector**：工程全景洞察与 `--for "<任务>"` 智能知识文档推荐 |
| [scripts/capabilities.cjs](scripts/capabilities.cjs) | 检索 `temp/declarations/*.d.ts`、配置、源码与内置 3.8.8 API 索引（支持中文主题、继承成员与拼写纠错） |
| [scripts/validate-project.cjs](scripts/validate-project.cjs) | **Validation**：基于共享规则注册表自动校验 `V00–V09` 并输出 P0/P1/P2 分级结果 |
| [scripts/verify-pipeline.cjs](scripts/verify-pipeline.cjs) | **Verify Pipeline**：串联资产、静态规则与 TypeScript 检查，生成修复计划与验证回执 |
| [scripts/run-evals.cjs](scripts/run-evals.cjs) | **Evals**：14 项 `--mode self` 自检、P0 门禁 `--mode grade` 评分与 `--mode compare` 回归对比 |
| [scripts/check-assets.cjs](scripts/check-assets.cjs) | 检查 Git 暂存区（或 `--all` 全量 `assets/`）的 `.meta` 配对、Bundle 标记、UUID 与 `__id__` 越界 |
| [scripts/scene-hint.cjs](scripts/scene-hint.cjs) | 扫描所有 `.scene` 与 `.ts.meta`，列出 `autoReleaseAssets` 及挂载脚本组件状态 |
| [scripts/record-lesson.cjs](scripts/record-lesson.cjs) | 记录、查询、晋升或归档 `evolution/lessons.jsonl` 中的踩坑经验 |
| [scripts/sync-skill.cjs](scripts/sync-skill.cjs) | 在游戏工程与中心 Skill 仓库之间安全对比与双向同步（智能合并经验台账） |
| [scripts/serve-web.cjs](scripts/serve-web.cjs) | 以 `127.0.0.1` 本地静态服务托管 Web 构建产物，便于预览与冒烟验收 |
| [scripts/lib/fs-utils.cjs](scripts/lib/fs-utils.cjs) · [rule-registry.cjs](scripts/lib/rule-registry.cjs) · [api-index-3.8.8.cjs](scripts/lib/api-index-3.8.8.cjs) | 共享底层模块：文件遍历与安全路径、P0/P1/P2 规则注册与 `.cocos-skill.json` 解析、3.8.8 API 索引 |

## 可复用示例代码

| 示例 | 适用场景 |
| --- | --- |
| [examples/SplitScreenController.ts](examples/SplitScreenController.ts) | 单屏全屏 ↔ 双人左右各半屏切换（默认 `1700×720`，可配）、动态防黑边、双人键鼠/手柄/分半屏触摸路由 |
| [examples/SceneTransitionManager.ts](examples/SceneTransitionManager.ts) | `director.addPersistRootNode` 常驻根过场、Bundle 预加载进度、`tween` 淡入淡出与安全卸载 |
| [examples/TapRound.ts](examples/TapRound.ts) | 最小可玩回合与重开闭环（WYSIWYG 绑定、中文 `@property`、对称监听注销） |
| [examples/KeyboardMovement2D.ts](examples/KeyboardMovement2D.ts) | 读取编辑器初始坐标的 2D 键盘移动（支持 1P WASD / 2P 方向键） |
| [examples/PlatformSmoke.ts](examples/PlatformSmoke.ts) | 平台特性、窗口/可视/安全区尺寸与尺寸变更监听冒烟诊断 |
| [examples/hit-flash.effect](examples/hit-flash.effect) | Creator 3.8.8 兼容受击闪白着色器模板（配合 `getMaterialInstance(0)` 独立控制） |

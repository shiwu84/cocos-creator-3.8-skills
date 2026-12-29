# Cocos Creator 3.8.8 独立 Agent 工具包 v2

可直接复制到任意 **Cocos Creator 3.8.8** 游戏工程根目录使用的独立规范与闭环工具包（`v2.0.0`，`schemaVersion: 2`）。无外部 npm 依赖，无常驻服务；所有规范严格基于官方 `'cc'` / `'cc/env'` API 与 Node.js >= 18。

## 快速接入

将本仓库中的以下内容复制到目标游戏工程根目录（保留原目录层级）：

- [`AGENTS.md`](AGENTS.md)
- [`.agents/skills/cocos-creator-3.8/`](.agents/skills/cocos-creator-3.8/SKILL.md)

复制后即可让 Agent 在游戏根目录自动识别精简规范入口、[`manifest.json`](.agents/skills/cocos-creator-3.8/manifest.json) 清单与三层知识库；若目标工程已有 `AGENTS.md`，合并本仓库的优先级声明与技能入口链接即可。

## 七大支柱（v2）

1. **三层知识架构**：`knowledge/core/`（核心硬规则与架构）、`knowledge/domains/`（9 大领域参考）、`knowledge/playbooks/`（5 篇高频实战排障剧本）。
2. **`manifest.json` 机器可读清单**：统一登记 `schemaVersion: 2`、P0/P1/P2 定义、4 条冲突裁决顺序、18 篇文档触发词、脚本、示例与评测集。
3. **P0 / P1 / P2 规范优先级**：P0 阻断交付且禁静默覆盖；P1/P2 支持 `.cocos-skill.json` 显式项目级覆盖。
4. **工程自感知与智能路由**：`cocos-skill.cjs inspect --for "<任务>"` 一次输出工程特征、近期 `open` 经验与 Top 匹配文档。
5. **端到端验证流水线**：`cocos-skill.cjs verify` 串联资产完整性、`V00–V09` 静态规范与 TypeScript 检查，生成修复计划与 `.cocos-skill/` 验证回执。
6. **统一门面与共享底座**：`cocos-skill.cjs` 收敛全部命令；`scripts/lib/` 抽象 `fs-utils`、`rule-registry` 与 `api-index-3.8.8`。
7. **防误报评测与闭环进化**：14 道基准题、12 道中文路由/API 测试、零误报夹具 `edge-cases-project` 与 `lessons.jsonl` 智能合并同步。

## 目录结构

```text
.
├── AGENTS.md                                      # 精简 Agent 顶层入口与强制不变量
├── README.md                                      # 工具包说明与统一命令速查
├── .gitignore                                     # 忽略临时报告与 .cocos-skill/，保留 fixture temp/
├── LICENSE
└── .agents/skills/cocos-creator-3.8/
    ├── SKILL.md                                   # 技能入口、五步闭环与三层路由表
    ├── manifest.json                              # v2 机器可读清单与 18 篇触发词索引
    ├── knowledge/
    │   ├── core/                                  # 核心层（4 篇）
    │   │   ├── rules.md                           # P0/P1/P2 优先级矩阵、冲突裁决与硬规则
    │   │   ├── api-3.8.8.md                       # 3.8.8 API 查证、迁移与差异警示
    │   │   ├── core-architecture.md               # 场景/节点/组件/预制体/脚本五柱架构
    │   │   └── skill-iteration.md                 # 闭环迭代、经验晋升与跨项目同步
    │   ├── domains/                               # 领域层（9 篇）
    │   │   ├── split-screen.md                    # 双人左右各半屏分屏方案（公司默认 1700×720）
    │   │   ├── scene-transition-persist.md        # 常驻根过场节点与防重入状态机
    │   │   ├── bundle-and-preload.md              # Asset Bundle 配置、预加载与两步卸载
    │   │   ├── ui-adaptation.md                   # 动态策略防黑边、Widget 与 SafeArea
    │   │   ├── gameplay.md                        # 玩法闭环、输入、物理射线、音频与存档
    │   │   ├── effect-material.md                 # .effect 编写、材质实例化与程序化贴图
    │   │   ├── spine.md                           # Spine 3.8 运行时规范（排雷 3.8.75/4.2）
    │   │   ├── render-pipeline.md                 # 自定义渲染管线、MSAA、Batcher2D 与动态网格
    │   │   └── build-platform-verify.md           # 官方 CLI 构建、小游戏、Android/HarmonyOS 验收
    │   └── playbooks/                             # 实战剧本层（5 篇）
    │       ├── ui-drawcall-batching.md            # UI DrawCall 合批与 Batcher2D 优化
    │       ├── memory-leak-audit.md               # 内存/显存/RenderTexture/NodePool 泄漏审计
    │       ├── physics-2d-3d-pitfalls.md          # Box2D 碰撞回调锁死与 2D/3D 物理避坑
    │       ├── minigame-first-screen.md           # 小游戏 4MB 首包瘦身与分包/压缩优化
    │       └── debugging-triage.md                # 黑屏、无法点击、闪退、黑边与报错排障
    ├── evals/
    │   ├── cases.json                             # 14 道含优先级标注的基准评测用例
    │   ├── routing-cases.json                     # 12 道中文意图路由与 API 准确度测试
    │   ├── rubric.md                              # P0 门禁评分、零误报与 A/B 回归门禁
    │   └── fixtures/
    │       ├── good-project/                      # 标准合规夹具（0 ERROR / 0 WARN）
    │       ├── bad-project/                       # 植入 V01–V07 + V09 违规的反例夹具
    │       └── edge-cases-project/                # 嵌套注解/注释边界零误报夹具
    ├── evolution/
    │   └── lessons.jsonl                          # 真实项目踩坑与纠正台账
    ├── scripts/
    │   ├── cocos-skill.cjs                        # 统一 CLI 门面入口
    │   ├── inspect-project.cjs                    # Project Inspector：工程洞察与按任务推荐文档
    │   ├── capabilities.cjs                       # 声明/配置/源码/3.8.8 API 索引检索
    │   ├── validate-project.cjs                   # Validation：V00–V09 P0/P1/P2 规则检查
    │   ├── verify-pipeline.cjs                    # Verify Pipeline：多阶段验证与修复计划回执
    │   ├── run-evals.cjs                          # Evals：14 项 self 自检 / grade / compare
    │   ├── check-assets.cjs                       # .meta/UUID/Bundle/__id__ 资产检查
    │   ├── scene-hint.cjs                         # 多场景与挂载脚本盘点
    │   ├── record-lesson.cjs                      # 经验台账增查晋升与归档
    │   ├── sync-skill.cjs                         # 游戏工程与中心仓库双向安全同步
    │   ├── serve-web.cjs                          # 本地 127.0.0.1 Web 构建产物托管
    │   └── lib/
    │       ├── fs-utils.cjs                       # 共享文件/路径/JSON 工具
    │       ├── rule-registry.cjs                  # P0/P1/P2 规则注册表与 .cocos-skill.json 加载
    │       └── api-index-3.8.8.cjs                # 3.8.8 API 索引、废弃提示与继承映射
    └── examples/
        ├── SplitScreenController.ts               # 单屏 ↔ 双人左右半屏切换与输入路由
        ├── SceneTransitionManager.ts              # 常驻根过场与 Bundle 预加载管理
        ├── TapRound.ts                            # 最小可玩回合与重开闭环
        ├── KeyboardMovement2D.ts                  # 读取编辑器锚点的 2D 键盘移动
        ├── PlatformSmoke.ts                       # 平台特性与安全区尺寸冒烟诊断
        └── hit-flash.effect                       # 3.8.8 受击闪白着色器模板
```

## 统一 `cocos-skill.cjs` 命令速查（Node.js >= 18）

在目标 **Cocos Creator 3.8.8 游戏工程根目录**执行：

```sh
# 1. 工程洞察 + 按任务意图推荐 Top 知识文档
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs inspect --project . --for "双人分屏 HUD 黑边"

# 2. 检索 3.8.8 API（支持中文主题、继承方法、废弃告警与拼写建议）
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs api LabelOutline --project .
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs api 分屏 --project .

# 3. 端到端验证流水线（资产 + V00–V09 + TS）并输出修复计划与回执
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs verify --project .
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs validate --project . --files assets/scripts/Demo.ts

# 4. Evals：14 项套件自检（含 12 项路由/API 与零误报）、评分与 A/B 回归对比
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs eval --mode self
node .agents/skills/cocos-creator-3.8/scripts/run-evals.cjs --mode grade --case all --dir "<submission-dir>" --out .agents/skills/cocos-creator-3.8/evals/reports/candidate.json
node .agents/skills/cocos-creator-3.8/scripts/run-evals.cjs --mode compare baseline.json candidate.json

# 5. 资产、场景、经验台账、同步与本地 Web 预览（各子脚本仍可直接运行）
node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs --all
node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs --project .
node .agents/skills/cocos-creator-3.8/scripts/record-lesson.cjs add --category api --title "标题" --symptom "现象" --fix "方案"
node .agents/skills/cocos-creator-3.8/scripts/sync-skill.cjs diff --project "<游戏工程目录>" --repo "<本Skills仓库目录>"
node .agents/skills/cocos-creator-3.8/scripts/serve-web.cjs --dir build/web-mobile --port 8765
```

## 可选 `.cocos-skill.json` 项目级配置示例

放置在目标游戏工程根目录，仅允许对 **P1 / P2** 规则显式配置豁免或历史英文节点白名单（**试图禁用任意 P0 规则会触发 `V00_P0_OVERRIDE_FORBIDDEN` 并阻断验证**）：

```json
{
  "allowedEnglishNodes": ["CustomAnchor"],
  "disabledRules": ["V09_HOT_PATH_ANTI_PATTERN"]
}
```

## 验收基准

交付涉及画面、UI、分屏或过场的改动时，需在真实预览或构建中核验项目基准分辨率（公司默认 `1700×720`）及常见比例 `1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）无黑边、无拉伸、无关键 HUD 裁切，且对应玩家交互正常。

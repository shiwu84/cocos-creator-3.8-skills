# Cocos Creator 3.8.8 Agent 工具包 v2

面向 **Cocos Creator 3.8.8** 游戏工程的独立 AI Agent 规范与闭环工具包（`v2.0.0` · `schemaVersion: 2`）。

- **零依赖**：纯 Node.js（>= 18）脚本，无 npm 依赖，无常驻服务
- **官方 API 为准**：严格使用 `'cc'` / `'cc/env'`，调用前可查本地 `temp/declarations/cc.d.ts` 与内置 3.8.8 索引
- **双人分屏即开即用**：内置左右各半屏分屏、常驻根过场、Asset Bundle 两步卸载与动态防黑边策略（设计分辨率可配置，默认 `1700×720`）
- **自感知 → 验证 → 进化**：一套 CLI 串联工程洞察、智能知识路由、门禁校验、基准评测与经验台账回流

---

## 快速开始

### 1. 接入游戏工程

将以下两项复制到任意 **Cocos Creator 3.8.8** 工程根目录（保留目录层级）：

- [`AGENTS.md`](AGENTS.md)
- [`.agents/skills/cocos-creator-3-8/`](.agents/skills/cocos-creator-3-8/SKILL.md)

若目标工程已有 `AGENTS.md`，合并其中的规范优先级声明与技能入口链接即可。

### 2. 运行首次工程洞察与校验

在游戏工程根目录执行：

```sh
# 工程自感知 + 按任务推荐相关文档与历史经验
node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs inspect --project . --for "双人分屏 HUD 黑边"

# 端到端验证（资产完整性 + V00–V09 规范 + TS）
node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .
```

---

## 闭环工作流

```mermaid
flowchart LR
    A["1. 工程洞察<br/>inspect --for"] --> B["2. 核验 API 与规则<br/>api / knowledge"]
    B --> C["3. 实施改动<br/>WYSIWYG + 脚本"]
    C --> D["4. 门禁验证<br/>verify / validate"]
    D -->|"P0 失败"| C
    D -->|"通过"| E["5. 经验沉淀<br/>lesson add"]
    E --> F["6. 自检与同步<br/>eval / sync"]
```

---

## 规范优先级与冲突裁决

| 级别 | 定位 | 覆盖策略 | 代表规则 |
| --- | --- | --- | --- |
| **P0** | 阻断级不变量 | **禁止豁免**（静默或显式禁用均触发 `V00_P0_OVERRIDE_FORBIDDEN`） | 废弃 API、直接改 `node.position.x`、`SHOW_ALL`/`EXACT_FIT`、跳过 `releaseAll()` 删 Bundle、资产/`.meta`/UUID 损坏、TS 编译错误 |
| **P1** | 高优工程规范 | 支持在 `.cocos-skill.json` 显式覆盖 | 中文 `@property`（`displayName` + `tooltip`）、中文节点/预制体命名、WYSIWYG 边界、`Widget.AlignMode.ALWAYS` 冲突、目标设计分辨率（默认 `1700×720`） |
| **P2** | 稳定性与性能建议 | 可按项目实测调整或豁免 | 事件监听配对、常驻根节点单例守卫、`update`/`lateUpdate` 热路径反模式 |

**冲突裁决顺序**：

1. `P0 > P1 > P2`
2. 工程实际 `temp/declarations/cc.d.ts` > 文档缓存
3. 编辑器所见即所得（`.scene` / `.prefab`）> 脚本静态假设
4. `.cocos-skill.json` 显式 P1/P2 覆盖 > 默认规则（禁止跳过 P0）

---

## 命令速查（`cocos-skill.cjs`）

所有命令在目标游戏工程根目录运行（Node.js >= 18）：

| 场景 | 命令 |
| --- | --- |
| **工程洞察与文档路由** | `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs inspect --project . --for "<任务>"` |
| **API / 主题检索** | `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs api LabelOutline --project .` |
| **中文主题检索** | `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs api 分屏 --project .` |
| **端到端验证流水线** | `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .` |
| **定向文件规范校验** | `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs validate --project . --files assets/scripts/Demo.ts` |
| **资产与 `.meta` 检查** | `node .agents/skills/cocos-creator-3-8/scripts/check-assets.cjs --all` |
| **多场景与挂载脚本盘点** | `node .agents/skills/cocos-creator-3-8/scripts/scene-hint.cjs --project .` |
| **Skill 套件自检（14/14）** | `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs eval --mode self` |
| **记录踩坑 / 纠正经验** | `node .agents/skills/cocos-creator-3-8/scripts/record-lesson.cjs add --category api --title "标题" --symptom "现象" --fix "方案"` |
| **跨项目差异对比与同步** | `node .agents/skills/cocos-creator-3-8/scripts/sync-skill.cjs diff --project "<游戏工程>" --repo "<本仓库>"` |
| **本地 Web 构建预览** | `node .agents/skills/cocos-creator-3-8/scripts/serve-web.cjs --dir build/web-mobile --port 8765` |

### 评测评分与回归对比

```sh
# 评分
node .agents/skills/cocos-creator-3-8/scripts/run-evals.cjs --mode grade --case all --dir "<submission-dir>" --out .agents/skills/cocos-creator-3-8/evals/reports/candidate.json

# A/B 对比
node .agents/skills/cocos-creator-3-8/scripts/run-evals.cjs --mode compare baseline.json candidate.json
```

---

## 项目级配置（可选 `.cocos-skill.json`）

放在目标游戏工程根目录，可自定义目标设计分辨率、历史英文节点白名单或显式关闭 **P1 / P2** 规则：

```json
{
  "designResolution": { "width": 1700, "height": 720 },
  "allowedEnglishNodes": ["CustomAnchor"],
  "disabledRules": ["V09_HOT_PATH_ANTI_PATTERN"]
}
```

- 未配置 `designResolution` 时，校验与冒烟默认使用 **`1700×720`**（双人左右各半屏 `850×720`）。
- 其他比例项目（如 `1280×720`）只需在 `.cocos-skill.json` 中显式声明 `designResolution`，即可零误报通过。
- 若在 `disabledRules` 中包含任意 **P0** 规则，验证器会立即阻断并报告 `V00_P0_OVERRIDE_FORBIDDEN`。

---

## 知识库与示例索引

完整触发词索引见 [`manifest.json`](.agents/skills/cocos-creator-3-8/manifest.json)，入口见 [`SKILL.md`](.agents/skills/cocos-creator-3-8/SKILL.md)。

### 知识库（3 层共 20 篇）

| 层级 | 内容 |
| --- | --- |
| **核心层** `knowledge/core/`（4 篇） | [rules.md](.agents/skills/cocos-creator-3-8/knowledge/core/rules.md)（P0/P1/P2 矩阵）· [api-3.8.8.md](.agents/skills/cocos-creator-3-8/knowledge/core/api-3.8.8.md)（API 查证与迁移）· [core-architecture.md](.agents/skills/cocos-creator-3-8/knowledge/core/core-architecture.md)（五柱架构）· [skill-iteration.md](.agents/skills/cocos-creator-3-8/knowledge/core/skill-iteration.md)（闭环迭代） |
| **领域层** `knowledge/domains/`（10 篇） | [split-screen.md](.agents/skills/cocos-creator-3-8/knowledge/domains/split-screen.md) · [scene-transition-persist.md](.agents/skills/cocos-creator-3-8/knowledge/domains/scene-transition-persist.md) · [bundle-and-preload.md](.agents/skills/cocos-creator-3-8/knowledge/domains/bundle-and-preload.md) · [ui-adaptation.md](.agents/skills/cocos-creator-3-8/knowledge/domains/ui-adaptation.md) · [ui-visual-craft.md](.agents/skills/cocos-creator-3-8/knowledge/domains/ui-visual-craft.md) · [gameplay.md](.agents/skills/cocos-creator-3-8/knowledge/domains/gameplay.md) · [effect-material.md](.agents/skills/cocos-creator-3-8/knowledge/domains/effect-material.md) · [spine.md](.agents/skills/cocos-creator-3-8/knowledge/domains/spine.md) · [render-pipeline.md](.agents/skills/cocos-creator-3-8/knowledge/domains/render-pipeline.md) · [build-platform-verify.md](.agents/skills/cocos-creator-3-8/knowledge/domains/build-platform-verify.md) |
| **剧本层** `knowledge/playbooks/`（6 篇） | [ui-drawcall-batching.md](.agents/skills/cocos-creator-3-8/knowledge/playbooks/ui-drawcall-batching.md) · [memory-leak-audit.md](.agents/skills/cocos-creator-3-8/knowledge/playbooks/memory-leak-audit.md) · [physics-2d-3d-pitfalls.md](.agents/skills/cocos-creator-3-8/knowledge/playbooks/physics-2d-3d-pitfalls.md) · [minigame-first-screen.md](.agents/skills/cocos-creator-3-8/knowledge/playbooks/minigame-first-screen.md) · [debugging-triage.md](.agents/skills/cocos-creator-3-8/knowledge/playbooks/debugging-triage.md) · [audio-concurrency-truncation.md](.agents/skills/cocos-creator-3-8/knowledge/playbooks/audio-concurrency-truncation.md) |

### 可运行示例（`examples/`）

- [SplitScreenController.ts](.agents/skills/cocos-creator-3-8/examples/SplitScreenController.ts) — 单屏 ↔ 双人左右半屏切换、动态分辨率策略与输入路由
- [SceneTransitionManager.ts](.agents/skills/cocos-creator-3-8/examples/SceneTransitionManager.ts) — 常驻根过场、防重入状态机与 Bundle 预加载
- [TapRound.ts](.agents/skills/cocos-creator-3-8/examples/TapRound.ts) — 最小可玩回合与重开闭环
- [KeyboardMovement2D.ts](.agents/skills/cocos-creator-3-8/examples/KeyboardMovement2D.ts) — 读取编辑器锚点的 2D 键盘移动
- [PlatformSmoke.ts](.agents/skills/cocos-creator-3-8/examples/PlatformSmoke.ts) — 平台特性与安全区尺寸冒烟诊断
- [hit-flash.effect](.agents/skills/cocos-creator-3-8/examples/hit-flash.effect) — 3.8.8 受击闪白着色器模板

---

## 目录结构

```text
.
├── AGENTS.md                        # Agent 顶层入口与强制不变量
├── README.md                        # 本说明文档
├── .gitignore                       # 忽略临时报告与 .cocos-skill/，保留 fixture temp/
├── LICENSE
└── .agents/skills/cocos-creator-3-8/
    ├── SKILL.md                     # 技能入口与三层路由表
    ├── manifest.json                # schemaVersion 2 机器可读清单
    ├── knowledge/
    │   ├── core/                    # 核心规范与架构（4 篇）
    │   ├── domains/                 # 领域参考（10 篇）
    │   └── playbooks/               # 高频排障剧本（6 篇）
    ├── scripts/
    │   ├── cocos-skill.cjs          # 统一 CLI 门面
    │   ├── *.cjs                    # 洞察/API/校验/验证/评测/资产/场景/经验/同步/预览
    │   └── lib/                     # 共享底座（fs-utils / rule-registry / api-index-3.8.8）
    ├── examples/                    # 5 个 TS 示例 + 1 个 .effect 模板
    ├── evolution/
    │   └── lessons.jsonl            # 真实项目踩坑与纠正台账
    └── evals/
        ├── cases.json               # 14 道基准评测用例
        ├── routing-cases.json       # 14 道中文路由与 API 测试
        ├── rubric.md                # 评分与回归门禁
        └── fixtures/                # good-project / bad-project / edge-cases-project
```

---

## 验收基准

涉及画面、UI、分屏或过场的改动，交付前需在预览或构建中核验以下比例均**无黑边、无拉伸、无关键 HUD 裁切、交互正常**：

- 默认基准：`1700×720`（双人左右各半屏 `850×720`）
- 常见兼容比例：`1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）

## 许可

见 [LICENSE](LICENSE)。

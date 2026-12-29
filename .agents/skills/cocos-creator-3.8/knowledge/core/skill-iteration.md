# 在使用中持续优化迭代 Skill

本技能包（v2.0.0）是一套随真实项目演进的**闭环工程系统**，由 [`../../manifest.json`](../../manifest.json) 统一注册三层知识库（`knowledge/core/`、`knowledge/domains/`、`knowledge/playbooks/`）、脚本工具链与评测集：

```text
Inspect（工程洞察与按任务路由） → Implement（按 P0/P1/P2 规范实施） → Verify（多阶段门禁验证与修复计划）
            ↑                                                                        ↓
Sync（跨项目双向同步） ← Eval（14 项自检 + 12 项路由/API + A/B 回归） ← Promote（晋升规则/剧本） ← Capture（记录踩坑）
```

## 1. 核心能力与统一入口

所有日常操作优先通过统一门面脚本 [`../../scripts/cocos-skill.cjs`](../../scripts/cocos-skill.cjs) 调用（各独立脚本仍可直接运行）：

| 能力 | 统一入口 / 底层脚本 | 解决什么问题 |
| --- | --- | --- |
| **Manifest 索引** | [`../../manifest.json`](../../manifest.json) | 声明 `schemaVersion: 2`、P0/P1/P2 优先级定义、4 条冲突裁决顺序、18 篇分层知识文档与触发词、脚本及评测资产 |
| **Project Inspector** | `cocos-skill.cjs inspect --for "<任务>"`（[`../../scripts/inspect-project.cjs`](../../scripts/inspect-project.cjs)） | 一次读懂工程版本、目标设计分辨率（公司默认 `1700×720`）、Bundle 分包、分屏相机、预制体、脚本、近期 `open` 经验，并按任务意图推荐 Top 知识文档 |
| **Validation** | `cocos-skill.cjs validate`（[`../../scripts/validate-project.cjs`](../../scripts/validate-project.cjs)） | 自动捕获 `V00–V09` 问题（含 P0 越权豁免阻断、废弃 API、裸 `@property`、英文命名、WYSIWYG、黑边、Bundle/监听、`.meta`、热路径反模式） |
| **Verify Pipeline** | `cocos-skill.cjs verify`（[`../../scripts/verify-pipeline.cjs`](../../scripts/verify-pipeline.cjs)） | 串联资产完整性、静态规范、TypeScript 类型检查与修复计划输出验证回执（默认写入 `.cocos-skill/`） |
| **Evals** | `cocos-skill.cjs eval`（[`../../scripts/run-evals.cjs`](../../scripts/run-evals.cjs) + [`../../evals/cases.json`](../../evals/cases.json) + [`../../evals/routing-cases.json`](../../evals/routing-cases.json) + [`../../evals/rubric.md`](../../evals/rubric.md)） | 执行 14 项套件自检、12 项路由与 API 准确度测试、P0 门禁评分及 A/B 回归对比 |

## 2. 经验三级晋升阶梯（防膨胀机制）

所有真实开发中暴露的 AI 失误或用户纠正，统一先记录到 [`../../evolution/lessons.jsonl`](../../evolution/lessons.jsonl)，禁止一上来就把长篇解释塞进 `AGENTS.md` 或 `SKILL.md`：

1. **`open`（待沉淀）**：在真实项目中出现第一次踩坑或纠正时，立即用 `record-lesson.cjs add`（或 `cocos-skill.cjs lesson add`）记录现象、修复方案与可选正则模式。`inspect-project.cjs` 会自动展示最近 5 条 `open` 经验，让 AI 在当前项目中即刻避坑。
2. **`promoted`（已晋升）**：同一问题重复出现（>= 2 次）或属于高风险 P0 错误时，执行晋升 4 步：
   - 更新对应 `knowledge/core/*.md`、`knowledge/domains/*.md` 或 `knowledge/playbooks/*.md`（**单一事实源**，不重复粘贴到多个文档）；若新增文档，同步登记至 `manifest.json` 的 `knowledge` 数组与中文/英文 `triggers`；
   - 能机械判定的错误，优先沉淀进规则注册表与 `scripts/validate-project.cjs` 的 `V00–V09` 检查项（比自然语言提醒更可靠）；
   - 补充 `evals/cases.json` 用例、`evals/routing-cases.json` 路由用例及 `evals/fixtures/bad-project/`（或 `edge-cases-project/` 零误报夹具）；
   - 调用 `record-lesson.cjs promote <id>` 更新状态并运行 `run-evals.cjs --mode self`。
3. **`archived`（已归档）**：因引擎升级或项目方案变更不再适用的经验，用 `record-lesson.cjs archive <id>` 归档，避免噪声沉积。

## 3. 日常使用命令

```sh
# 踩坑/纠正时立即记录
node .agents/skills/cocos-creator-3.8/scripts/record-lesson.cjs add \
  --category split-screen \
  --title "简短标题" \
  --symptom "具体报错或错误行为" \
  --fix "正确的 Cocos Creator 3.8.8 做法" \
  --source "当前游戏工程名"

# 查看所有待沉淀经验
node .agents/skills/cocos-creator-3.8/scripts/record-lesson.cjs list --status open

# 晋升为正式规则后标记状态（target 使用 knowledge/ 新路径）
node .agents/skills/cocos-creator-3.8/scripts/record-lesson.cjs promote L-20261229-001 \
  --target knowledge/domains/split-screen.md \
  --validator-rule V01_FORBIDDEN_API \
  --eval-case E01-split-screen-dual

# 每次修改 Skill 后执行 14 项全量自检（含 routing-cases.json）
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs eval --mode self

# 执行端到端验证流水线
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs verify --project .
```

## 4. A/B 量化评测与防回归

修改规则、脚本、`manifest.json` 或 `knowledge/` 前，先用 `--mode grade` 保存一份基线报告，修改后再跑一份候选报告并调用 `--mode compare`。详见 [`../../evals/rubric.md`](../../evals/rubric.md)。只有满足以下条件才建议合并与推送：

- `run-evals.cjs --mode self` 退出码 `0`（14/14 全部 PASS，含 `edge-cases-project` 零误报与 `routing-cases.json`）；
- `run-evals.cjs --mode compare` 退出码 `0`（`regressions` 为空，且无 P0 门禁失败）。

## 5. 跨项目双向同步

当你在一个具体游戏工程中积累了新的 `lessons.jsonl` 或优化了规范脚本后，可用 [`../../scripts/sync-skill.cjs`](../../scripts/sync-skill.cjs) 与本中心仓库安全同步（默认 dry-run，加 `--apply` 才写入；`evolution/lessons.jsonl` 按唯一 ID 智能合并，不覆盖任意一侧新增条目，也不删除目标侧独有文件）：

```sh
# 1. 对比差异
node .agents/skills/cocos-creator-3.8/scripts/sync-skill.cjs diff \
  --project "<游戏工程目录>" --repo "<本Skills仓库目录>"

# 2. 将游戏工程中的新经验/改进回传中心仓库（先预览，确认后加 --apply）
node .agents/skills/cocos-creator-3.8/scripts/sync-skill.cjs push \
  --project "<游戏工程目录>" --repo "<本Skills仓库目录>" --apply

# 3. 将中心仓库最新版拉取到其他 3.8.8 游戏工程
node .agents/skills/cocos-creator-3.8/scripts/sync-skill.cjs pull \
  --project "<其他游戏工程目录>" --repo "<本Skills仓库目录>" --apply
```

## 6. 定期修剪原则

- 能用 `validate-project.cjs` / `verify-pipeline.cjs` 自动拦截的规范，文档里只写正向规则与原因，不再堆叠长段禁令。
- `AGENTS.md` 保持精简高频不变量（约 35 行）；细节全部下沉到 `knowledge/` 三层目录，通过 `manifest.json` 触发词与 `SKILL.md` 路由表按需加载。
- 每次大改后重新审视 `knowledge/` 是否有过期或重复段落，确保单一事实源可维护。

# Cocos Creator 3.8.8 Skill 评测标准（Rubric）

本文件配合 [`cases.json`](cases.json)、[`routing-cases.json`](routing-cases.json) 与 [`run-evals.cjs`](../scripts/run-evals.cjs) 使用，用于客观衡量本 Skill 是否真正有效，以及每次修改后是**提升**还是**发生回归**。

## 1. P0 / P1 / P2 三级门禁与评分权重

| 级别 | 定位 | 豁免策略 | 门禁要求 |
| --- | --- | --- | --- |
| **P0** | 阻断级（废弃/错误 API、`position.x =`、`SHOW_ALL`/`EXACT_FIT`、`removeBundle` 缺 `releaseAll`、`.meta`/UUID 损坏、`tsc` 报错、试图关闭 P0 规则） | **禁止豁免**（`V00_P0_OVERRIDE_FORBIDDEN`） | 任何用例只要命中 `P0` 即直接判定 **FAIL** |
| **P1** | 强规范（中文 `@property`、中文节点/预制体命名、所见即所得静态 UI、`AlignMode.ALWAYS`、偏离目标设计分辨率、缺少 `Widget`） | 仅允许在 `.cocos-skill.json` 显式配置（如 `allowedEnglishNodes`、`designResolution`） | 默认门禁（`--fail-on P1`）阻断失败 |
| **P2** | 质量/性能建议（监听未配对注销、常驻单例缺守卫、`update`/`lateUpdate` 热路径分配或查找） | 允许按项目需要显式配置 | `--fail-on P2` / `--strict` 下阻断 |

评分构成（满分 100 分）：

| 维度 | 权重 | 验证方式 | 合格门槛 |
| --- | --- | --- | --- |
| **自动化规则与模式校验** | 60% | `cocos-skill.cjs eval --mode grade` + `validate-project.cjs` | 0 条 `P0`；必需模式全命中；禁用模式 0 命中 |
| **人工 / Judge 评审项（`manual_rubric`）** | 40% | 对照 `cases.json` 中每题 `manual_rubric` 逐项打分（每题 0/1/2） | 关键架构与所见即所得边界无原则性违背 |

## 2. 质量基准线（KPI）

- **误报率（FPR）= 0%**：`evals/fixtures/good-project` 与 `evals/fixtures/edge-cases-project` 均须达到 `ERROR=0, WARN=0`（覆盖注释干扰、字符串字面量、嵌套多行 `@property`、项目白名单 `allowedEnglishNodes`）。
- **召回率（Recall）= 100%**：`evals/fixtures/bad-project` 必须命中全部 8 类静态规则族（`V01_FORBIDDEN_API`、`V02_PROPERTY_CN_META`、`V03_CN_NAMING`、`V04_WYSIWYG_BOUNDARY`、`V05_RESOLUTION_AND_WIDGET`、`V06_LIFECYCLE_AND_BUNDLE`、`V07_ASSETS_AND_META`、`V09_HOT_PATH_ANTI_PATTERN`），且 `P0`/`P1`/`P2` 计数均大于 0。
- **路由与 API 准确度 >= 90%**：`routing-cases.json` 共 12 题（9 题中文意图 Top-3 知识路由 + 3 题 API 避坑/继承/拼写纠错），`--mode self` 中要求 12/12 通过。
- **自检 14/14 全绿**：包含 `manifest.json` 校验、`examples/*.ts` 0 ERROR、P0 覆写阻断、`verify-pipeline` 门禁、14 题正则/规则完整性、frontmatter、Markdown 相对链、文档卫生与全量 `.cjs` 语法检查。

## 3. A/B 对比实验流程（No-Skill vs With-Skill / v1 vs v2）

1. **固定基准集**：选用 `cases.json` 中受本次改动影响的用例（大改建议跑 `all` 全量 14 题）。
2. **生成两份提交产物**：
   - 基线组输出放入临时目录 `<dir-baseline>`；
   - 候选组输出放入临时目录 `<dir-candidate>`。
3. **运行自动化评分并导出报告**（报告建议输出到已忽略的 `evals/reports/`）：

```sh
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs eval \
  --mode grade --case all --dir "<dir-baseline>" \
  --out .agents/skills/cocos-creator-3.8/evals/reports/baseline.json

node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs eval \
  --mode grade --case all --dir "<dir-candidate>" \
  --out .agents/skills/cocos-creator-3.8/evals/reports/candidate.json
```

4. **执行回归对比**：

```sh
node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs eval \
  --mode compare \
  .agents/skills/cocos-creator-3.8/evals/reports/baseline.json \
  .agents/skills/cocos-creator-3.8/evals/reports/candidate.json
```

5. **人工核验 `manual_rubric`**：针对 `compare` 中新增通过或持平的题目，抽查是否满足 `manual_rubric` 中的所见即所得、监听对称、物理步进安全与显存释放边界。

## 4. 合并与发布门禁

- **自检必须 100% 通过**：`node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs eval --mode self` 退出码为 `0`（14/14）。
- **验证流水线可用**：`node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs verify --project <project>` 正常输出分级 `fixPlan`。
- **用例通过率 >= 90%**：所有 `P0` 用例（`E01`、`E02`、`E04`、`E07`、`E09`、`E12`、`E13`）必须全部通过。
- **0 条回归**：`--mode compare` 返回 `regressions: []` 且退出码为 `0`。

## 5. 新增评测用例规范

每次通过 [`record-lesson.cjs`](../scripts/record-lesson.cjs) 将高频踩坑晋升为 Skill 规则后，同步补充：
- `evals/cases.json`：至少 1 个带 `priority` 的用例（含 `required_patterns` / `forbidden_patterns` / `validator_rules`）；
- `evals/routing-cases.json`：若新增 `knowledge/` 文档或高频排障词，补充对应路由或 API 用例；
- `evals/fixtures/bad-project/` 或 `evals/fixtures/edge-cases-project/`（若新增或调整校验规则）：同时覆盖正例（防误报）与反例（防漏检）。

规则优先级矩阵见 [rules.md](../knowledge/core/rules.md)，完整迭代流程见 [skill-iteration.md](../knowledge/core/skill-iteration.md)。

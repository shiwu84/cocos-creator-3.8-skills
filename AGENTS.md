# AGENTS.md — Cocos Creator 3.8.8 独立开发工具包 v2

面向 **Cocos Creator 3.8.8** 游戏项目的独立工程规范与闭环技能入口。主索引与三层知识路由见 [`.agents/skills/cocos-creator-3-8/SKILL.md`](.agents/skills/cocos-creator-3-8/SKILL.md) 与 [`manifest.json`](.agents/skills/cocos-creator-3-8/manifest.json)。

## 规范优先级与冲突裁决

- **三级优先级**：**P0**（阻断级不变量：废弃 API、直接改 `position`、`SHOW_ALL`/`EXACT_FIT`、跳过 `releaseAll()` 删 Bundle、资产/`.meta`/UUID、TS 编译、禁止静默覆盖 P0） > **P1**（中文 `@property`、中文命名、WYSIWYG 边界、`Widget.AlignMode.ALWAYS`、目标设计分辨率与 `Widget` 适配） > **P2**（监听配对、常驻单例守卫、热路径反模式）。
- **裁决顺序**：`P0 > P1 > P2` · `工程实际 temp/declarations/cc.d.ts > 文档缓存` · `编辑器所见即所得（.scene/.prefab）> 脚本静态假设` · `.cocos-skill.json 显式 P1/P2 覆盖 > 默认规则（禁止静默跳过 P0）`。

## 强制不变量

1. **官方 3.8.8 API**：脚本统一从 `'cc'` 与 `'cc/env'` 导入；调用陌生符号前用 `cocos-skill.cjs api <符号> --project .` 核验。
2. **双人左右各半屏分屏与通用设计分辨率（默认 `1700×720`）**：设计分辨率以 `settings/v2/packages/project.json` 为准（可在 `.cocos-skill.json` 通过 `designResolution` 显式指定，默认 `1700×720` 横屏），运行时按实际宽高比动态 `FIXED_HEIGHT` / `FIXED_WIDTH` 防黑边（禁用 `SHOW_ALL` / `EXACT_FIT`）；双人模式固定 1P `Rect(0, 0, 0.5, 1)`、2P `Rect(0.5, 0, 0.5, 1)`（默认单侧 `850×720`），配百分比 `Widget` HUD（`左屏HUD`、`右屏HUD`、`分屏分割线`）。
3. **所见即所得（WYSIWYG）与代码边界**：静态 UI、锚点、预制体结构、初始 Transform、`UITransform`、`Widget` 与默认相机在 `.scene`/`.prefab` 配置；代码仅驱动运行时位移、`Camera.rect`/跟随、`tween` 与 `instantiate`/`NodePool`，勿与 `Widget.AlignMode.ALWAYS` 争抢位置尺寸。
4. **中文 `@property` 与中文命名**：每个 `@property` 均写明中文 `displayName` 与 `tooltip`；业务场景节点（`Canvas`/`Camera` 除外）与 `.prefab` 文件名/根节点均使用中文。
5. **资产与 `.meta`/UUID 完整性**：移动/重命名/删除资产及 Asset Bundle 时成对处理 `.meta`；释放旧 Bundle 严格先 `releaseAll()` 再 `removeBundle()`。
6. **`Sprite` 组件 `Size Mode` 规范（防换图尺寸异常）**：`Sprite` 的 `Size Mode`（`sprite.sizeMode`）**尽可能使用 `TRIMMED`**，**避免使用 `CUSTOM`**。当前阶段暂无正式美术资源、后期将统一替换图片；若使用 `CUSTOM` 自定义宽高会导致后续替换美术图片时出现拉伸、比例失真或尺寸异常（仅全屏铺满背景、九宫格拉伸底板、纯色占位等确实无法使用原始裁剪尺寸的场景，经明确确认后才例外处理）。

## 统一闭环工作流（洞察 → 实施 → 验证 → 迭代）

1. **工程自感知**：改动前运行 `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs inspect --project . --for "<任务>"`，一次掌握工程状态、近期 `open` 经验与 Top 知识文档。
2. **自动化验证**：改动后运行 `node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .`（支持 `--files a.ts,b.ts`）；出现 P0 失败原地修复至通过。
3. **沉淀与评测**：踩坑/纠正用 `cocos-skill.cjs lesson add` 写入 `evolution/lessons.jsonl`；改完 Skill 运行 `cocos-skill.cjs eval --mode self`（14/14）再用 `sync-skill.cjs` 双向同步。

## 统一入口（Node.js >= 18）

- 洞察与任务路由：`node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs inspect --project . --for "<任务>"`
- API 与配置检索：`node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs api <查询词> --project .`
- 端到端门禁验证：`node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .`
- 独立规范/资产检查：`node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs validate --project .` · `check-assets.cjs --all`
- 评测、经验与同步：`cocos-skill.cjs eval --mode self` · `record-lesson.cjs --help` · `sync-skill.cjs --help` · `serve-web.cjs --dir build/web-mobile --port 8765`

## 验收基准

- 完整规则与优先级矩阵见 [`.agents/skills/cocos-creator-3-8/knowledge/core/rules.md`](.agents/skills/cocos-creator-3-8/knowledge/core/rules.md)。
- 涉及画面、UI 或分屏改动时，需核验项目基准比例（默认 `1700×720`）及常见比例 `1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）无黑边且交互正常。

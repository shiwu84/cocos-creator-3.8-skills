# AGENTS.md — Cocos Creator 3.8.8 独立开发工具包

面向 **Cocos Creator 3.8.8** 游戏项目的独立工程规范与技能入口。涉及场景、预制体、分屏、过场、Bundle、UI 适配、脚本、Shader、Spine、渲染管线或构建验证时，按分支阅读 [`.agents/skills/cocos-creator-3.8/SKILL.md`](.agents/skills/cocos-creator-3.8/SKILL.md)。

## 强制不变量

1. **官方 3.8.8 API**：脚本统一从 `'cc'` 与 `'cc/env'` 导入。调用陌生符号前核对 `temp/declarations/cc.d.ts` 或运行 `node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs <符号> --project .`。迁移与禁用清单见 [`.agents/skills/cocos-creator-3.8/references/api-3.8.8.md`](.agents/skills/cocos-creator-3.8/references/api-3.8.8.md)。
2. **`1280×720` 横屏与双人左右各半屏分屏**：统一 16:9 横屏（`settings/v2/packages/project.json` → `general.designResolution`: `1280×720`），采用动态 `FIXED_HEIGHT` / `FIXED_WIDTH` 防黑边（禁用 `SHOW_ALL` / `EXACT_FIT`）。双人分屏固定 1P `Rect(0, 0, 0.5, 1)`、2P `Rect(0.5, 0, 0.5, 1)`，配合百分比 `Widget` HUD（`左屏HUD`、`右屏HUD`、`分屏分割线`）。
3. **编辑器所见即所得（WYSIWYG）与代码边界**：静态 UI 布局、按钮、文本、面板、静态道具、出生点锚点、预制体层级、初始 Transform、`UITransform`、`Widget` 与默认相机在 `.scene` / `.prefab` 编辑器配置；代码仅负责运行时位移/速度、相机 `rect`/跟随/震动、`tween` 与 `instantiate` / `NodePool` 动态生成。勿对 `Widget.AlignMode.ALWAYS` 节点直接 `setPosition` / `setContentSize`。
4. **中文 `@property`**：每个暴露给编辑器的 `@property` 均写明中文 `displayName` 与 `tooltip`（例如 `@property({ type: Node, displayName: '玩家1出生点', tooltip: '编辑器摆放的1P初始出生锚点' })`）。
5. **中文节点与预制体命名**：所有业务场景节点（内置 `Camera`、`Canvas` 除外）及 `.prefab` 文件名与根节点均使用中文。
6. **资产与 `.meta`/UUID 完整性**：移动/重命名/删除资产及 Asset Bundle 时成对处理 `.meta`；提交前在游戏根目录运行 `node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs`（工作区全量扫描加 `--all`）。

## 常用独立脚本（Node.js >= 18）

- 盘点场景与挂载脚本：`node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs --project .`
- 检索 API/配置/源码：`node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs <查询词或中文主题> --project .`
- 检查资产与 Bundle：`node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs --all`
- 托管 Web 构建产物：`node .agents/skills/cocos-creator-3.8/scripts/serve-web.cjs --dir build/web-mobile --port 8765`

## 验收要求

- 完整规则与自检表见 [`.agents/skills/cocos-creator-3.8/references/rules.md`](.agents/skills/cocos-creator-3.8/references/rules.md)。
- 交付涉及画面、UI 或分屏的改动时，需在预览或构建中核验 `1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）无黑边且交互正常。

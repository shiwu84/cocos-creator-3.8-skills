# Cocos Creator 3.8.8 API 核验与迁移参考

本手册提供 Cocos Creator 3.8.8 的 API 查证流程、核心变更摘要、2.x / 旧 3.x 废弃 API 迁移对照表，以及与非 3.8.8 工具链/版本的差异警示。

## 1. 3.8.8 API 查证工作流

在编写或升级不熟悉的引擎调用前，按“先工程声明、后源码/文档”顺序查证，避免凭记忆写出废弃或不存在的接口：

1. **查看工程生成的声明文件**：打开 `<游戏根目录>/temp/declarations/cc.d.ts`。若该文件仅含 `/// <reference path="..." />`，顺着引用路径定位实际 `cc.d.ts`。
2. **使用本工具包的独立查询脚本**：

```sh
# 按精确符号查询（类名.方法名 或类名）
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs Node.addComponent --project . --kind api --exact
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs Label.enableOutline --project . --kind api --exact

# 按中文主题检索（内置：分屏、相机、常驻节点、过场、预加载、Bundle、Widget、适配、安全区、对象池、Spine 等）
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs 分屏 --project .
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs 描边 --project .

# 核对项目设置与资产源码，或输出 JSON 供自动解析
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs designResolution --project . --kind config
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs director.addPersistRootNode --project . --kind source --json
```

3. **查继承成员时回到基类**：如 `Sprite.getComponent` 不直接声明在 `Sprite` 上，改查 `Component.getComponent`。
4. **盘点当前场景挂载关系**：

```sh
node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs --project .
```

5. **结合运行时验证**：类型声明存在不代表当前构建目标已启用对应 feature，平台能力须按 [../domains/build-platform-verify.md](../domains/build-platform-verify.md) 实测。

---

## 2. Cocos Creator 3.8.8 核心特性与变更摘要

| 领域 | 3.8.8 关键特性 / 约束 | 参考文档 |
| --- | --- | --- |
| 文本描边与阴影 | `Label` 内置 `enableOutline`、`outlineColor`、`outlineWidth`、`enableShadow`、`shadowColor`、`shadowOffset`、`shadowBlur`（3.8.2+ 取代独立组件）；仅支持系统字体 / TTF，且避免 `CacheMode.CHAR` | [../domains/gameplay.md](../domains/gameplay.md) |
| Spine 运行时 | 内置 **Spine 3.8** 运行时；**不支持 `3.8.75` 原生导出**；**Spine 4.2 非内置**；编辑器支持 Inspector 预览（3.8.5+） | [../domains/spine.md](../domains/spine.md) |
| 自定义渲染管线（CRP） | 支持 WebGL2 与 WebGPU 离屏 MSAA，以及 Render Pass 自动合并优化 | [../domains/render-pipeline.md](../domains/render-pipeline.md) |
| 2D 合批（Batcher2D） | 项目设置宏 `BATCHER2D_MEM_INCREMENT` 支持配置更大值，扩展单批最大顶点容量 | [../domains/render-pipeline.md](../domains/render-pipeline.md) |
| Android 构建 | 支持 16KB 内存页大小对齐，并提供 `PROP_ENABLE_COMPRESS_SO` 控制 `.so` 动态库压缩 | [../domains/build-platform-verify.md](../domains/build-platform-verify.md) |
| HarmonyOS NEXT | 新增原生 Game Controller（手柄）支持，并完成 API 21（HarmonyOS SDK 6.0.1）适配 | [../domains/build-platform-verify.md](../domains/build-platform-verify.md) |
| 官方 CLI 构建 | `CocosCreator --project "<dir>" --build "platform=...;debug=..."`；退出码：`36` 成功、`32` 参数无效、`34` 构建失败 | [../domains/build-platform-verify.md](../domains/build-platform-verify.md) |

---

## 3. 2.x / 旧 3.x 废弃 API → 3.8.8 迁移对照表

> **警告**：左列仅用于识别旧代码与迁移排查，**严禁在任何新代码或示例中使用**。右列为 Cocos Creator 3.8.8 唯一推荐写法。

| 禁用（2.x / 旧 3.x 废弃 API） | 3.8.8 官方替代写法 | 说明 |
| --- | --- | --- |
| `cc.Component`、`cc.Node` 等全局命名空间 | `import { Component, Node } from 'cc';` | 严格模块化导入，环境宏从 `'cc/env'` 导入 |
| `node.width` / `node.height` / `node.anchorX` / `node.anchorY` | `node.getComponent(UITransform)` 的 `contentSize` / `anchorPoint` | 2D 尺寸与锚点由 `UITransform` 管理 |
| `node.opacity = 128` | `node.getComponent(UIOpacity).opacity = 128` | 透明度由 `UIOpacity` 管理 |
| `node.zIndex = 10` | `node.setSiblingIndex(10)` | 渲染层级顺序由同父节点索引控制 |
| `node.position.x = 100` | `node.setPosition(100, pos.y, pos.z)` | 必须通过 `setPosition` 触发脏标记与矩阵更新 |
| `node.rotation = 90`（2.x 数值角度） | `node.setRotationFromEuler(0, 0, -90)` 或 `node.setRotation(quat)` | 3.8 中 `node.rotation` 为只读语义四元数；2D 平面角可用 `node.angle` |
| `cc.game.addPersistRootNode(node)` | `director.addPersistRootNode(node)` | 常驻根节点 API 归属 `director`，且须为场景根节点 |
| `cc.game.removePersistRootNode(node)` | `director.removePersistRootNode(node)` | 同步使用 `director.isPersistRootNode(node)` 判断 |
| `systemEvent.on(...)` | `input.on(Input.EventType.KEY_DOWN, ...)` | 全局输入系统已统一到 `input` 与 `Input` |
| `cc.loader.loadRes(...)` / `cc.loader.load(...)` | `assetManager.loadBundle(...)` + `bundle.load(...)` / `resources.load(...)` | 资源管线已统一到 `assetManager`（优先自定义 Bundle） |
| `LabelOutline` 组件 | `label.enableOutline = true` + `outlineColor` / `outlineWidth` | 3.8.2+ 已废弃独立组件，内置于 `Label` |
| `LabelShadow` 组件 | `label.enableShadow = true` + `shadowColor` / `shadowOffset` / `shadowBlur` | 3.8.2+ 已废弃独立组件，内置于 `Label` |
| `tweenUtil(...)` | `tween(target)...start()` | 使用 `'cc'` 导出的 `tween` 与 `Tween.stopAllByTarget` |
| `node.runAction(...)` / `cc.moveTo(...)` | `tween(node).to(...).start()` | 旧 Action 系统已移除 |
| `cc.winSize` / `cc.view.getFrameSize()` | `view.getVisibleSize()` / `screen.windowSize` | 屏幕与可视尺寸拆分到 `screen` 与 `view` |
| `cc.macro.ENABLE_MULTI_TOUCH` 旧全局写法 | `macro.ENABLE_MULTI_TOUCH`（从 `'cc'` 导入） | 核对 3.8.8 `cc.d.ts` 中 `macro` 字段 |
| `ResolutionPolicy.SHOW_ALL` | `FIXED_HEIGHT` / `FIXED_WIDTH` 按项目设计比例（公司默认 `1700/720`）动态切换 | `SHOW_ALL` 会产生黑边，违反本项目防黑边规则 |

---

## 4. 非 3.8.8 / 外部工具链差异警示表

> **警告**：以下条目属于 Cocos 4.0 或其他外部 CLI/宿主工具的专用概念，**在纯 Cocos Creator 3.8.8 工程中不存在或禁止依赖**。

| 非 3.8.8 / 外部禁用项 | 3.8.8 工程中的正确做法 |
| --- | --- |
| `cocos tools ...`、`cocos agent ...`、`cocos start-mcp-server` | 使用本技能包独立 Node 脚本（`node .agents/skills/cocos-creator-3.8/scripts/*.cjs`）与官方 `CocosCreator --build` CLI |
| `settings/cocos.config.json` | 3.8.8 项目配置位于 `settings/v2/packages/*.json`（如 `project.json`、`builder.json`） |
| `pink_*` 工具或工作流指令 | 不依赖特定外部宿主插件；直接用 Creator 编辑器资产、官方 CLI 与标准预览验收 |
| 将 `WorkerPool` 当作 Creator 3.8.8 内置模块 | `WorkerPool` 并非 3.8.8 标准内置 API；如需多线程，先查工程 `temp/declarations/cc.d.ts`，或使用标准 Web Worker / 微信 `wx.createWorker` 并做能力检测 |
| `4.0.0-alpha` / `4.0.0-beta` / Cocos 4.0 专用管线或 API | 始终以当前工程 3.8.8 `temp/declarations/cc.d.ts` 和编辑器能力为准 |
| Spine 4.2 原生内置假设 | 3.8.8 内置 Spine 3.8（且原生不支持 `3.8.75`）；勿直接导入 Spine 4.2 导出资产 |

---

## 5. `@property` 与导入快速自检模板

```ts
import { _decorator, Component, Label, Color, Vec2 } from 'cc';
import { DEV } from 'cc/env';
const { ccclass, property } = _decorator;

@ccclass('文本样式示例')
export class LabelStyleSample extends Component {
    @property({ type: Label, displayName: '标题文本', tooltip: '需绑定使用系统字体或 TTF 且非 CHAR 缓存模式的 Label' })
    public titleLabel: Label | null = null;

    @property({ displayName: '描边宽度', tooltip: '文字描边像素宽度' })
    public outlineWidth: number = 2;

    protected start(): void {
        if (!this.titleLabel) {
            return;
        }
        this.titleLabel.enableOutline = true;
        this.titleLabel.outlineColor = new Color(20, 20, 20, 255);
        this.titleLabel.outlineWidth = this.outlineWidth;

        this.titleLabel.enableShadow = true;
        this.titleLabel.shadowColor = new Color(0, 0, 0, 160);
        this.titleLabel.shadowOffset = new Vec2(2, -2);
        this.titleLabel.shadowBlur = 2;

        if (DEV) {
            this.titleLabel.string = '3.8.8 样式已生效';
        }
    }
}
```

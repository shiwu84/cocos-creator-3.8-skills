# 高频故障快速分诊手册（Cocos Creator 3.8.8）

遇到运行时异常、画面错位或构建失败时，先用 **60 秒分诊顺序** 快速收敛，再对照下方 **12 个高频故障决策矩阵** 精准修复。

## 0. 60 秒前置分诊命令

```sh
# 1. 一键洞察工程配置（设计分辨率、Bundle、相机分屏、脚本与 open 经验）
node .agents/skills/cocos-creator-3.8/scripts/inspect-project.cjs --project .

# 2. 自动规范与资产自检（捕捉废弃 API、裸 @property、中文命名、WYSIWYG、防黑边、.meta/UUID）
node .agents/skills/cocos-creator-3.8/scripts/validate-project.cjs --project .

# 3. 怀疑 API 签名错误时核验当前工程声明
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs <符号名> --project . --kind api --exact
```

---

## 1. 12 大高频故障决策矩阵（现象 → 根因排查 → 修复与验证）

| # | 现象 | 高概率根因排查 | 修复方案与验证方式 | 详查手册 |
| --- | --- | --- | --- | --- |
| **1** | **全黑屏 / 只有背景无场景物体** | ① 相机 `visibility` 未包含物体节点 `layer`；② UI 相机 `clearFlags` 误设为 `SOLID_COLOR` 清掉了下层游戏画面；③ 3D 模型处于相机近/远裁切面（`near`/`far`）外或背面；④ 过场遮罩 `opacity=255` 忘关或 `alpha` 动画中断；⑤ CRP 自定义管线名未注册或 Pass 读写纹理同名。 | 游戏相机 `visibility` 排除 `UI_2D` 保留业务层；UI 相机改 `Camera.ClearFlag.DEPTH_ONLY` 且 `priority` 高于游戏相机；检查 `过场遮罩.active` 与 `UIOpacity`；CRP 在 `setup` 打一次性日志核对。**验证**：编辑器与预览均可见主体与背景。 | [split-screen.md](../domains/split-screen.md) · [render-pipeline.md](../domains/render-pipeline.md) |
| **2** | **双人分屏右相机覆盖左相机 / 画面只剩半屏** | ① `玩家2相机.rect` 未设为 `(0.5, 0, 0.5, 1)` 或复用了左相机的同一个 `Rect` 引用；② `玩家1相机` 仍为 `(0, 0, 1, 1)`；③ `玩家2相机` 未开启（`enabled=false`）或 `clearFlags` 虽为 `SOLID_COLOR` 但因 `rect` 重叠擦除左屏；④ `左屏HUD`/`右屏HUD` 未用百分比 `Widget` 锚定。 | 分别传入独立 `Rect` 实例：`1P = new Rect(0, 0, 0.5, 1)`、`2P = new Rect(0.5, 0, 0.5, 1)`（`.clone()` 赋值）；`左屏HUD` 设 `isAbsoluteRight=false, right=0.5`，`右屏HUD` 设 `isAbsoluteLeft=false, left=0.5`。**验证**：`1700×720`、`1280×720` 与 `1680×720` 均严格左右对半、`分屏分割线` 居中。 | [split-screen.md](../domains/split-screen.md) |
| **3** | **UI 按钮/触摸无法点击或点击穿透** | ① 上层隐藏未关闭 `active` 的全屏透明节点挂有 `BlockInputEvents`（如 `过场遮罩`）；② 按钮节点 `UITransform` 宽高为 `0` 或被兄弟节点遮挡（`siblingIndex` 较低）；③ 按钮 `interactable = false`；④ 场景误删 `Event` / `Canvas` 关联相机或 `Layer` 不匹配；⑤ 触摸穿透是因为模态弹窗未挂 `BlockInputEvents`。 | 确认过场结束后 `过场遮罩.active = false`；给模态遮罩挂 `BlockInputEvents`；检查按钮 `UITransform` 覆盖文案与点击热区；核对 `Button.EventType.CLICK` 绑定是否对称。**验证**：弹窗下层不可误触，关闭后上层按钮恢复单次触发。 | [gameplay.md](../domains/gameplay.md) · [scene-transition-persist.md](../domains/scene-transition-persist.md) |
| **4** | **不同分辨率（21:9 / 4:3 / 16:10）出现黑边或拉伸** | ① `settings/v2/packages/project.json` 同时勾选了 `fitWidth` 与 `fitHeight`（等同 `SHOW_ALL`）；② 代码使用了 `SHOW_ALL` 或 `EXACT_FIT`；③ `全屏背景` 或 `过场遮罩` 被错误放进 `SafeArea` 内部；④ 静态 `FIXED_HEIGHT` 在窄屏裁切了左右 HUD。 | `project.json` 设为目标设计分辨率（公司默认 `1700×720`）、`fitHeight: true, fitWidth: false`，运行时按 `screenRatio >= designWidth / designHeight` 动态切 `FIXED_HEIGHT` / `FIXED_WIDTH`；背景与遮罩移到 `SafeArea` 外且 `Widget` 四边 `0px`。**验证**：`1700×720`、`1280×720`、`1680×720`、`1024×768`、`1152×720` 零黑边、无拉伸、无裁切。 | [ui-adaptation.md](../domains/ui-adaptation.md) · [rules.md](../core/rules.md) |
| **5** | **`Widget` 节点代码 `setPosition`/`tween` 抖动或无效** | 节点 `Widget.alignMode` 被设为 `AlignMode.ALWAYS`（序列化 `_alignMode = 2`），每帧强制覆盖脚本写入的坐标/尺寸；或 `ON_WINDOW_RESIZE` 节点在 resize 同帧被脚本读取未刷新的旧坐标。 | 禁止对 `AlignMode.ALWAYS` 节点执行 `setPosition` / `setContentSize` / 位置 `tween`。二选一：改为 `ONCE`/`ON_WINDOW_RESIZE`；或保持**外层空容器挂 `Widget`**，仅对**内层子节点**做动画。同帧读坐标前调用 `widget.updateAlignment()`。**验证**：运行 `validate-project.cjs` 无 `V04` 警告且动画丝滑无回弹。 | [ui-adaptation.md](../domains/ui-adaptation.md) · [core-architecture.md](../core/core-architecture.md) |
| **6** | **常驻过场节点切换后丢失或返回主菜单重复生成** | ① **丢失**：`过场管理器` 被误放进 `Canvas` 子树（`director.addPersistRootNode` 仅接受 `Scene` 直接根节点）；② **重复**：从战斗切回初始启动场景时，场景再次实例化第二份同名节点且无单例守卫。 | 把 `过场管理器` 移到 `Scene` 根层级（与 `Canvas` 同级）；`onLoad()` 首行校验静态单例，若已存在旧实例立即 `this.node.destroy(); return;` 再校验 `this.node.parent === director.getScene()`。**验证**：`启动 → 大厅 → 战斗 → 启动` 循环 3 次，场景根永远只有 1 个 `过场管理器`。 | [scene-transition-persist.md](../domains/scene-transition-persist.md) |
| **7** | **`Cannot read properties of undefined (reading 'localSetLayout')`** | ① 代码执行 `new Material().initialize({ effectName: '...' })`，但该 Effect 未被任何场景/Bundle 的 `.mtl` 显式引用，构建时被剔除导致 `EffectAsset.get()` 返回 `null`、`passes.length === 0`；② 自定义 Effect 编译报错（如 `EFX2205` / `EFX2001`）；③ 不兼容的灯光/RT/后处理 Pass 状态导致管线未构造出 `passes[0]`。 | 禁止裸字符串动态建材质而无依赖；在编辑器新建 `.mtl` 并绑定到场景组件或 `@property` 槽位建立打包依赖；绑定前校验 `mat.effectAsset && mat.passes.length > 0 && mat.passes[0]`；排查控制台首个 `EFX*` 编译报错。**验证**：`config.json` `uuids` 含目标 Effect UUID，运行无异常。 | [effect-material.md](../domains/effect-material.md) |
| **8** | **直接修改节点坐标分量（如 `position.x += ...`）无效** | Creator 3.8 中 `node.position` 返回的是只读语义向量副本（或未触发内部脏标记矩阵更新），直接写 `.x`/`.y`/`.z` 不会同步渲染世界矩阵或会被下一帧读取覆盖。 | 统一使用 `node.setPosition(x, y, z)`（读取时复用临时 `Vec3` 调用 `node.getPosition(this._tmpPos)`，算完再 `setPosition`）。**验证**：运行 `validate-project.cjs` 无 `V04_WYSIWYG_BOUNDARY` 报错，移动即时生效。 | [api-3.8.8.md](../core/api-3.8.8.md) · [core-architecture.md](../core/core-architecture.md) |
| **9** | **`Label` 开启描边/阴影不生效或显示残缺** | ① `Label.cacheMode` 误设为 `CacheMode.CHAR`（3.8.8 中 `CHAR` 模式与内置 `enableOutline` / `enableShadow` 不兼容）；② 误用了 3.8.2+ 已废弃的旧独立描边/阴影组件；③ 使用了不支持的位图字体或描边色与背景融合。 | 将 `cacheMode` 改为 `BITMAP`（静态/低频）或 `NONE`；直接在 `Label` 组件配置 `enableOutline`/`outlineColor`/`outlineWidth` 与 `enableShadow`/`shadowColor`/`shadowOffset`/`shadowBlur`；高频跳动带描边数字改用 BMFont。**验证**：预览中描边轮廓与阴影偏移清晰可见。 | [ui-drawcall-batching.md](ui-drawcall-batching.md) · [api-3.8.8.md](../core/api-3.8.8.md) |
| **10** | **Spine 帧事件丢失或 `entry === current` 恒为 `false`** | ① `AnimationCacheMode` 误设为 `SHARED_CACHE` / `PRIVATE_CACHE`（不支持完整轨道事件）；② Web/WASM 下每次跨边界返回不同 JS 包装对象，用 `===` 比较 `TrackEntry` 恒为 `false`；③ 同时注册全局与 track 事件造成重复或错乱；④ 原生构建误用了 Spine `3.8.75` 或误导入 `4.2` 资产。 | 统一用 `sp.Skeleton.AnimationCacheMode.REALTIME`；改用**递增播放序号（`activeSeq`）**识别归属（仅二选一注册 `setTrackEventListener`）；原生工程重新以 Spine `3.8` 非 `3.8.75` 版本导出 `.skel`。**验证**：完整播放、关键帧前抢断、连点重开均精确触发且仅计分一次。 | [spine.md](../domains/spine.md) |
| **11** | **切场景后异步回调报错 `previously destroyed` / `null`** | ① `bundle.load` / `resources.load`、`tween`、`scheduleOnce` 或网络回包在节点销毁后晚到，仍直接写入组件字段或操作 `this.node`；② 事件监听未在 `onDisable()` 对称 `.off()`，导致已销毁组件仍收到事件；③ `onLoad()` 里提前 `destroy()` 后未立刻 `return`。 | 在异步回调首行强制检查 `isValid(this.node, true) && token === this._loadToken`；`onDisable`/`onDestroy` 递增 `_loadToken`、执行 `unscheduleAllCallbacks()`、`Tween.stopAllByTarget(...)`（含 `UIOpacity`）并成对 `.off()`。**验证**：资源加载途中快速连点切换场景 5 次，控制台零异常。 | [memory-leak-audit.md](memory-leak-audit.md) · [bundle-and-preload.md](../domains/bundle-and-preload.md) |
| **12** | **Creator 3.8.8 CLI 构建退出码 `32` / `34`** | **`32`（参数无效）**：`--project` 路径不存在、`--build` 分号语法/引号转义错误，或 `configPath` JSON 不合法。<br>**`34`（构建意外错误）**：编辑器 UI 正打开同一工程锁住文件、`library/` 或 `temp/` 无写权限、脚本 TS/AssetDB 编译错误、某个 `.meta`/UUID 损坏或插件/模板缺失。 | `32` 改用构建面板导出的 `configPath=...buildConfig.json` 避免 shell 转义；`34` 先关闭占用的编辑器 UI，运行 `check-assets.cjs --all` 与 `validate-project.cjs --tsc`，再查看项目 `temp/logs/` 或 `logDest` 第一条 `ERROR`。**验证**：CLI 返回退出码 **`36`**（构建成功）。 | [build-platform-verify.md](../domains/build-platform-verify.md) |

---

## 2. 3.8.8 常用报错速查补丁（代码片段对照）

以下仅演示最常被写错的 **3.8.8 正确修复写法**：

```ts
import { _decorator, Camera, Component, isValid, Label, Rect, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('常见修复对照示例')
export class TriageFixSample extends Component {
    @property({ type: Camera, displayName: '玩家1相机', tooltip: '左半屏或全屏相机' })
    public player1Camera: Camera | null = null;

    @property({ type: Camera, displayName: '玩家2相机', tooltip: '右半屏相机' })
    public player2Camera: Camera | null = null;

    @property({ type: Label, displayName: '状态标签', tooltip: '非 CHAR 缓存模式的 Label 组件' })
    public statusLabel: Label | null = null;

    private readonly _tmpPos = new Vec3();
    private _token = 0;

    public applySplitViewports(): void {
        // 用独立 Rect 实例，防止双相机共享引用互擦
        if (this.player1Camera) {
            this.player1Camera.rect = new Rect(0, 0, 0.5, 1);
        }
        if (this.player2Camera) {
            this.player2Camera.enabled = true;
            this.player2Camera.rect = new Rect(0.5, 0, 0.5, 1);
        }
    }

    public moveRightSafely(deltaX: number): void {
        // 正确读取并写回位置（触发引擎脏标记）
        this.node.getPosition(this._tmpPos);
        this.node.setPosition(this._tmpPos.x + deltaX, this._tmpPos.y, this._tmpPos.z);
    }

    public applyTextSafe(nextText: string, requestToken: number): void {
        if (!isValid(this.node, true) || requestToken !== this._token || !this.statusLabel) {
            return;
        }
        if (this.statusLabel.cacheMode === Label.CacheMode.CHAR && (this.statusLabel.enableOutline || this.statusLabel.enableShadow)) {
            this.statusLabel.cacheMode = Label.CacheMode.BITMAP;
        }
        this.statusLabel.string = nextText;
    }

    protected onDestroy(): void {
        this._token++;
    }
}
```

> **经验沉淀**：若在真实项目中遇到本手册未覆盖的新坑，修复验证后立即通过 `node .agents/skills/cocos-creator-3.8/scripts/record-lesson.cjs add ...` 记录到 `evolution/lessons.jsonl`，并在复现 ≥2 次后按 [持续迭代指南](../core/skill-iteration.md) 晋升进校验规则或手册。

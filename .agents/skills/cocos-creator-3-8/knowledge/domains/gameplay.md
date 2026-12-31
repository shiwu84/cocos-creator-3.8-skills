# Cocos Creator 3.8.8 玩法开发参考

本文汇总 **Cocos Creator 3.8.8** 的玩法开发模式，面向 **可配置横屏设计分辨率（默认 `1700×720`）、支持单人全屏 ↔ 双人左右半屏（默认各 `850×720`）** 的项目架构。所有示例严格使用 `'cc'` / `'cc/env'` 官方 API，遵循编辑器所见即所得（WYSIWYG）、中文命名与 `@property` 中文元数据规范。

## 1. 职责边界：编辑器所见即所得 vs 代码驱动

从空白场景或已有工程起步时，先用一个可完整运行的最小回合打通“输入 → 状态变更 → 画面反馈 → 结算 → 重开”，再扩展关卡与表现。

| 游戏内容 | 配置位置 | 代码职责 | 验收方式 |
| --- | --- | --- | --- |
| 关卡布局、`Canvas`/`Camera`、HUD 容器、按钮、文本、出生点锚点、静态材质/灯光 | **Cocos Creator 编辑器**（`.scene` / `.prefab`） | 通过 `@property` 引用并读取编辑器摆放的 `position`/`rotation`/`scale`；**禁止用 `new Node()` 拼搭静态 UI 或硬编码覆盖静态摆放** | 关闭重开场景仍可可视化调整；节点与 Prefab 均为中文命名 |
| 计分、回合、胜负、冷却、计时、实体生成与回收 | 玩法脚本（纯状态逻辑与 `Component` 分离） | 结算只允许从“进行中”进入一次；重开统一重置模型、可交互状态、计时器和当前回合实体 | 连点不重复加分/结算；离开重进无残留监听或旧实体 |
| 角色移动、跳跃、受击闪白、Camera 分屏与跟随、动态特效 | 玩法脚本 + Prefab 实例化 / `NodePool` | 驱动运行时位移/速度、`Camera.rect`、`tween`、材质实例属性、Spine 状态机 | 帧率无关（使用 `dt`）；不与 `Widget(AlignMode.ALWAYS)` 抢写位置/尺寸 |
| 输入、音频、本地存档 | 工程统一服务或组件 | 将同一玩家意图映射为玩法方法；音效和动画不承担唯一规则判断 | 静音下规则仍成立；切后台恢复无卡键叠音；坏存档可恢复初始态 |

> **关联规范**：完整硬规则见 [../core/rules.md](../core/rules.md)；场景/节点/组件/预制体/脚本五柱最佳实践见 [../core/core-architecture.md](../core/core-architecture.md)；API 校验与弃用清单见 [../core/api-3.8.8.md](../core/api-3.8.8.md)。

## 2. 最小可玩闭环：三次命中小游戏

可直接参考随包示例 [../../examples/TapRound.ts](../../examples/TapRound.ts)。以下为符合 Creator 3.8.8 规范的完整接线步骤与核心模式：

1. **在编辑器搭建中文节点层级**（在横屏 `Canvas` 下，默认 `1700×720`）：
   - `Canvas`（挂载标准 2D `Camera`，保持 `UI_2D` 可见层）
   - `游戏控制器`（空节点，挂载回合脚本）
   - `命中按钮`（`Button` + `Widget`，尺寸覆盖中文文案“命中”）
   - `重开按钮`（`Button` + `Widget`，尺寸覆盖中文文案“重开”）
   - `得分文本`（`Label`，开启 `enableOutline` 增强可读性，局部位置在编辑器拖拽确认）
2. **编写并挂载脚本**：所有 `@property` 必须携带中文 `displayName` 与 `tooltip`，`onEnable` 与 `onDisable` 严格对称注册/注销事件。

```ts
import { _decorator, Button, Color, Component, Label } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('回合点击演示')
export class TapRoundDemo extends Component {
    @property({ type: Button, displayName: '命中按钮', tooltip: '玩家点击后增加回合得分的按钮组件' })
    public hitButton: Button | null = null;

    @property({ type: Button, displayName: '重开按钮', tooltip: '重置当前回合状态与得分的按钮组件' })
    public restartButton: Button | null = null;

    @property({ type: Label, displayName: '得分文本', tooltip: '显示当前命中进度与胜利提示的文本组件' })
    public scoreLabel: Label | null = null;

    @property({ displayName: '目标命中次数', tooltip: '触发回合胜利所需的命中次数' })
    public targetHits = 3;

    private score = 0;
    private finished = false;

    protected onEnable(): void {
        if (!this.hitButton || !this.restartButton || !this.scoreLabel || this.hitButton === this.restartButton) {
            console.error('[回合点击演示] 请在编辑器绑定两个不同的 Button 和一个 Label');
            return;
        }
        this.hitButton.node.on(Button.EventType.CLICK, this.onHit, this);
        this.restartButton.node.on(Button.EventType.CLICK, this.resetRound, this);
        this.applyLabelStyle();
        this.resetRound();
    }

    protected onDisable(): void {
        this.hitButton?.node.off(Button.EventType.CLICK, this.onHit, this);
        this.restartButton?.node.off(Button.EventType.CLICK, this.resetRound, this);
    }

    private applyLabelStyle(): void {
        if (!this.scoreLabel) return;
        // Creator 3.8.8 推荐直接配置 Label 内置描边/阴影，不再挂载已弃用的 LabelOutline/LabelShadow 组件
        this.scoreLabel.enableOutline = true;
        this.scoreLabel.outlineColor = new Color(18, 22, 32, 255);
        this.scoreLabel.outlineWidth = 2;
    }

    private onHit(): void {
        if (this.finished) return;
        this.score++;
        if (this.score >= this.targetHits) {
            this.finished = true;
        }
        this.refresh();
    }

    private resetRound(): void {
        this.score = 0;
        this.finished = false;
        this.refresh();
    }

    private refresh(): void {
        if (!this.hitButton || !this.scoreLabel) return;
        this.hitButton.interactable = !this.finished;
        this.scoreLabel.string = this.finished
            ? `${this.targetHits}/${this.targetHits} 胜利`
            : `${this.score}/${this.targetHits}`;
    }
}
```

3. **保存重开核对**：保存场景后关闭重开，确认 `命中按钮`、`重开按钮`、`得分文本` 三个组件引用均未丢失，再把场景加入构建列表。
4. **按玩家路径验收**：首屏显示 `0/3` → 点一次显示 `1/3` → 第三次显示 `3/3 胜利` → 再次点击不增加 → 点重开恢复 `0/3` 且可继续命中；退出场景重进后点击一次仍只加 1 分。

## 3. 输入系统与双人左右半屏路由

- **UI 控件**使用 `Button.EventType.CLICK`；**玩法级键鼠/触控/手柄**使用 `import { input, Input } from 'cc'`，在 `onEnable` 绑定、`onDisable` 以相同回调和 `target` 解绑。
- **防切后台卡键**：在 `onEnable` 监听 `game.on(Game.EVENT_HIDE, this.clearInput, this)`，在 `onDisable` 解绑并清空按住集合。参考完整示例 [../../examples/KeyboardMovement2D.ts](../../examples/KeyboardMovement2D.ts)。
- **WYSIWYG 出生点**：在 `onLoad()` 读取编辑器摆好的 `this.node.position` 作为出生原点 `origin`（或绑定场景锚点节点 `玩家1出生点`、`玩家2出生点`），重开时 `setPosition(this.origin)` 复位，禁止直接修改 `node.position.x`。
- **双人分屏输入映射**（详见 [split-screen.md](./split-screen.md) 与 [../../examples/SplitScreenController.ts](../../examples/SplitScreenController.ts)）：
  - **键盘**：玩家 1 使用 `WASD`（或自定义键位），玩家 2 使用方向键 `ARROW_*`。
  - **手柄**：监听 `Input.EventType.GAMEPAD_INPUT` / `GAMEPAD_CHANGE`，按 `gamepad.deviceId` 分配给玩家 1 或玩家 2（HarmonyOS NEXT 亦已在 3.8.8 原生支持游戏手柄，参见 [build-platform-verify.md](./build-platform-verify.md)）。
  - **触控**：按屏幕/画布中线（`visibleSize.width * 0.5`，默认 `1700×720` 下逻辑 x = `850`）将触点分配给左屏 `玩家1` 或右屏 `玩家2`，并按触点 ID 追踪多指操作。

## 4. 2D / 3D 物理碰撞与分屏射线拾取

### 4.1 2D 与 3D 碰撞基础

- **2D 物理**：使用 `Collider2D`、`RigidBody2D`、`Contact2DType`。确认项目所选 2D 物理后端、碰撞体 `enabledContactListener`、分组掩码矩阵一致。
- **3D 物理**：使用 `Collider`、`RigidBody` 和触发/碰撞事件（如 `onTriggerEnter`、`onCollisionEnter`）。
- **单次结算与锁步安全**：命中事件只触发一次状态变更；物理世界步进回调内**禁止直接销毁刚体或修改部分锁定物理状态**，应收集待处理节点并在本帧稍后（如 `lateUpdate` 或 `scheduleOnce(..., 0)`）统一执行回收/禁用。

### 4.2 双人左右半屏 3D 射线拾取

在左右半屏（默认 `1700×720`）下，左半屏（`0..850`）由 `玩家1相机`（`Rect(0, 0, 0.5, 1)`）渲染，右半屏（`850..1700`）由 `玩家2相机`（`Rect(0.5, 0, 0.5, 1)`）渲染。**必须使用实际渲染该半屏的 `Camera` 调用 `screenPointToRay`**，否则右侧视口拾取结果将严重偏移。

```ts
import { _decorator, Camera, Component, EventTouch, Input, input, MeshRenderer, Node, PhysicsSystem, view } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('双人射线拾取')
export class SplitScreenRayPicker extends Component {
    @property({ type: Camera, displayName: '玩家1相机', tooltip: '渲染左半屏（单人模式为全屏）的3D相机' })
    public player1Camera: Camera | null = null;

    @property({ type: Camera, displayName: '玩家2相机', tooltip: '渲染右半屏的3D相机，单人模式可禁用' })
    public player2Camera: Camera | null = null;

    @property({ displayName: '是否分屏模式', tooltip: '启用时按屏幕水平中点把点击分发给左/右玩家相机' })
    public isSplitScreen = true;

    @property({ displayName: '目标碰撞层掩码', tooltip: '射线检测允许命中的物理分组掩码（例如默认层+目标层）' })
    public targetMask = 0xffffffff;

    protected onEnable(): void {
        input.on(Input.EventType.TOUCH_START, this.onTouchStart, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.TOUCH_START, this.onTouchStart, this);
    }

    private onTouchStart(event: EventTouch): void {
        const picked = this.pickTarget(event);
        if (!picked) return;
        const renderer = picked.getComponent(MeshRenderer);
        // 仅修改该目标的材质实例，避免共享同一材质的其他目标一起变色
        const mat = renderer?.getMaterialInstance(0);
        if (mat) {
            mat.setProperty('flashAmount', 1.0);
        }
        this.node.emit('target-picked', picked);
    }

    private pickTarget(event: EventTouch): Node | null {
        const screenPos = event.getLocation();
        const uiPos = event.getUILocation();
        const cam = this.resolveCamera(uiPos.x);
        if (!cam) return null;
        // camera.screenPointToRay 接收屏幕坐标，并结合该相机自身视口 rect 计算射线
        const ray = cam.screenPointToRay(screenPos.x, screenPos.y);
        const physics = PhysicsSystem.instance;
        if (!physics.raycastClosest(ray, this.targetMask)) return null;
        return physics.raycastClosestResult.collider.node;
    }

    private resolveCamera(uiX: number): Camera | null {
        if (!this.isSplitScreen || !this.player2Camera?.enabledInHierarchy || !this.player1Camera) {
            return this.player1Camera;
        }
        // 使用 UI 坐标与可见宽度（同坐标系，规避 DPR 与 normalized viewport 混用）
        const visibleWidth = view.getVisibleSize().width;
        if (visibleWidth <= 0) return this.player1Camera;
        const p1Rect = this.player1Camera.rect;
        const normalizedX = uiX / visibleWidth;
        return normalizedX < p1Rect.x + p1Rect.width ? this.player1Camera : this.player2Camera;
    }
}
```

> **注意**：`camera.visibility`（`Layers.Enum`）决定相机能否看见节点，物理分组掩码决定射线能否命中。若需求是“墙壁挡住点击”，墙壁和目标都必须加入射线掩码，再判断最近命中节点（`raycastClosestResult.collider.node`）是否属于目标。双人场景材质独立变色详见 [effect-material.md](./effect-material.md)。

## 5. 动画与音频

- **普通动画**：通过 `@property({ type: Animation, displayName: '动画组件', tooltip: '受击或动作动画组件' })` 绑定编辑器配置好的 `Animation`，用 `play('clipName')` 播放；骨骼动画与时间线事件见 [spine.md](./spine.md)。
- **音频**：通过 `AudioSource` 的 `play()`、`playOneShot()`、`stop()` 播放，音频资源优先使用 `@property({ type: AudioClip, displayName: '...', tooltip: '...' })` 绑定或从当前关卡 Asset Bundle 加载。
- **平台限制**：Web 与小游戏需在首次用户手势后才能发声；在切后台 `Game.EVENT_HIDE` 暂停/静音或记录状态，恢复 `Game.EVENT_SHOW` 后验证无叠音。
- **双人分屏音频管理**：Creator 3.8.8 无内置 `AudioListener` 组件（仅提供 `AudioSource`）。双人分屏场景切勿在两台玩家相机或双方预制体中重复挂载并自动播放全局 BGM / 环境音 `AudioSource`，应统一挂载到单一管理节点；若确需 3D 空间化衰减，可自行基于 Web Audio `AudioContext.listener` 或按距最近玩家计算音量，详见 [split-screen.md](./split-screen.md)。
- **高频并发防截断**：小游戏及高频音效场景（连续触发 `playOneShot`）易引发并发截断、延迟与 `InnerAudioContext` 泄漏，使用独立 BGM 通道 + 固定容量语音池 + 优先级抢占 + 同音冷却，详见 [../playbooks/audio-concurrency-truncation.md](../playbooks/audio-concurrency-truncation.md)。

## 6. `Label` 文本样式与横屏分屏 HUD 布局安全

### 6.1 使用 `Label.enableOutline` / `enableShadow`

Creator 3.8.8 中统一在 `Label` 组件上直接启用描边与阴影（无论编辑器检查器还是脚本）：

```ts
import { Color, Label, Vec2 } from 'cc';

export function styleHudLabel(label: Label): void {
    label.enableOutline = true;
    label.outlineColor = new Color(16, 20, 28, 255);
    label.outlineWidth = 2;

    label.enableShadow = true;
    label.shadowColor = new Color(0, 0, 0, 160);
    label.shadowOffset = new Vec2(2, -2);
    label.shadowBlur = 2;
}
```

> 禁止新建或推荐已弃用的 `LabelOutline`、`LabelShadow` 组件，迁移对照见 [../core/api-3.8.8.md](../core/api-3.8.8.md)。

### 6.2 `Widget` 防黑边与局部坐标陷阱

- 工程设计分辨率在 `settings/v2/packages/project.json` 中显式配置（**默认 `1700×720` 横屏**，其他项目可通过 `.cocos-skill.json` 的 `designResolution` 覆盖），禁止使用 `SHOW_ALL` 产生黑边；贴边元素在编辑器挂载 `Widget`（双人分屏用百分比边距绑定 `左屏HUD`、`右屏HUD` 与 `分屏分割线`），交互控件置于 `SafeArea` 内，全屏背景置于 `SafeArea` 外。完整方案见 [ui-adaptation.md](./ui-adaptation.md)。
- 需要在同一帧读取 `Widget` 对齐后的位置或尺寸时，先调用 `widget.updateAlignment()`；读取动态可见区域使用 `view.getVisibleSize()` 和 `view.getVisibleOrigin()`。
- **嵌套局部坐标陷阱**：在居中原点 `Canvas`（如默认 `1700×720`）中，若 `顶栏` 已位于 `y = 310`，其子节点 `得分文本` 要与顶栏同高，局部坐标应设为 `y = 0`，而非再次设为 `y = 310`。
- **调试统计面板预留**：启用 `profiler.showStats()` 时，左下角会被性能面板覆盖，验收时确认关键按钮与提示文字不被遮挡。
- **动画与 `Widget` 不冲突**：需要飞入/震动/缩放 UI 时，给外层容器挂 `Widget`，对内层子节点执行 `tween` 或 `setPosition`；或将 `Widget.alignMode` 设为 `Widget.AlignMode.ONCE` / `ON_WINDOW_RESIZE`。

## 7. 多关卡切换、资源归属与异步安全

- 切场景与过场使用独立常驻根节点 `过场管理器`（`director.addPersistRootNode`），详见 [scene-transition-persist.md](./scene-transition-persist.md)。
- 关卡与共享资产按 Asset Bundle 拆分，后台静默预加载使用 `bundle.preloadScene` / `bundle.preloadDir`，卸载严格遵循 `bundle.releaseAll()` → `assetManager.removeBundle(bundle)` 两步释放，详见 [bundle-and-preload.md](./bundle-and-preload.md)。
- **异步防过期**：每次切场景/重开维护递增代次号 `roundEpoch`，在异步资源回调、延迟定时器中先校验 `epoch === this.roundEpoch && isValid(this.node, true)`，避免已销毁场景被晚到回调写入状态。

## 8. 版本化本地存档（`sys.localStorage`）

小型本地进度使用 `sys.localStorage`；**禁止把 `Node`、组件、函数或运行期会话对象写入存档**。联网玩法的权威结算留在服务端，客户端对超时、重复回包与离线状态给出明确提示。

```ts
import { sys } from 'cc';

interface SaveDataV1 {
    version: 1;
    bestScore: number;
    muted: boolean;
}

const SAVE_KEY = 'demo.game.save';

function createDefaultSave(): SaveDataV1 {
    return { version: 1, bestScore: 0, muted: false };
}

export function loadSave(): SaveDataV1 {
    try {
        const raw = sys.localStorage.getItem(SAVE_KEY);
        if (!raw) return createDefaultSave();
        const parsed = JSON.parse(raw) as Partial<SaveDataV1> & { version?: number; score?: number };
        if (parsed.version === 1 && typeof parsed.bestScore === 'number') {
            return {
                version: 1,
                bestScore: Math.max(0, Math.floor(parsed.bestScore)),
                muted: Boolean(parsed.muted),
            };
        }
        // 示例：旧版本（无 version 字段）迁移到 v1
        if (parsed.version === undefined && typeof parsed.score === 'number') {
            const migrated: SaveDataV1 = {
                version: 1,
                bestScore: Math.max(0, Math.floor(parsed.score)),
                muted: false,
            };
            persistSave(migrated);
            return migrated;
        }
    } catch (err) {
        console.warn('[存档] 读取或解析失败，回退默认存档:', err);
    }
    return createDefaultSave();
}

export function persistSave(data: SaveDataV1): void {
    try {
        sys.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (err) {
        console.warn('[存档] 写入失败（可能超出配额或宿主禁用）:', err);
    }
}
```

验收存档逻辑时，至少覆盖：**空存档首启**、**已有存档恢复**、**损坏 JSON 字符串兜底**、**旧版本迁移**及**切后台恢复**。

## 9. 下一步与跨文档链接

- 需要双人左右分屏相机、HUD 与输入隔离：[split-screen.md](./split-screen.md)
- 需要跨场景过场加载与常驻节点：[scene-transition-persist.md](./scene-transition-persist.md)
- 需要自定义 Shader 受击闪白或材质实例：[effect-material.md](./effect-material.md)
- 需要 Spine 3.8 骨骼动画事件与抢断：[spine.md](./spine.md)
- 需要渲染管线调优与性能统计：[render-pipeline.md](./render-pipeline.md)
- 需要 CLI 构建、小游戏与多分辨率分屏验收：[build-platform-verify.md](./build-platform-verify.md)
- 需要解决高频 `playOneShot` 音效截断与小游戏并发限流：[../playbooks/audio-concurrency-truncation.md](../playbooks/audio-concurrency-truncation.md)

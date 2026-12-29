# 核心五柱架构（Cocos Creator 3.8.8）

本手册阐述 Cocos Creator 3.8.8 的五个核心柱石——**场景（Scene）**、**节点（Node）**、**组件（Component）**、**预制体（Prefab）**与**脚本（Script）**——以及所见即所得（WYSIWYG）和运行时动效的协作边界。

相关专题：[rules.md](rules.md)（硬规则）· [../domains/split-screen.md](../domains/split-screen.md)（左右分屏）· [../domains/scene-transition-persist.md](../domains/scene-transition-persist.md)（常驻过场）· [../domains/bundle-and-preload.md](../domains/bundle-and-preload.md)（分包预加载）· [../domains/ui-adaptation.md](../domains/ui-adaptation.md)（多分辨率适配）· [../domains/gameplay.md](../domains/gameplay.md)（玩法模式）。

---

## 编辑器所见即所得（WYSIWYG）vs 代码动态控制边界矩阵

| 维度 | 编辑器配置（`.scene` / `.prefab`） | 代码控制（运行时脚本） | 禁止行为 |
| --- | --- | --- | --- |
| 初始位置/旋转/缩放 | 所有静态节点、出生点、UI、相机的初始 Transform | 移动速度、加速度、击退、摇晃、相对初始坐标的 `tween` | 在 `onLoad`/`start` 中用魔法数字覆盖编辑器初始位置 |
| UI 布局与尺寸 | `UITransform`（`contentSize`/`anchorPoint`）、`Widget` 边距、`Layout` | 更新动态进度条 `progress`、滚动内容列表、显隐 `active` | 用 `new Node()` 手搓静态按钮、面板或 HUD |
| `Widget` 与动画 | 外层容器挂载 `Widget`（`ONCE`/`ON_WINDOW_RESIZE`/`ALWAYS`） | 对 `ONCE`/`ON_WINDOW_RESIZE` 或内层子节点执行位移/缩放 `tween` | 对 `AlignMode.ALWAYS` 节点直接 `setPosition`/`setContentSize` |
| 相机配置 | 位置、角度、FOV、`orthoHeight`、`clearFlags`、`visibility` | 切换 `Camera.rect`（单屏 ↔ 左右半屏）、平滑跟随（`lateUpdate`）、震动 | 每次场景启动强行重写默认 `fov`/`clearFlags` 掩盖编辑器问题 |
| 文本样式与材质 | `Label` 字号/颜色/描边/阴影、静态 `Material` 引用 | 改写动态文案、`getMaterialInstance(0)` 修改受击闪白等每实例参数 | 直接修改共享 `sharedMaterial` 导致双人同时变色 |
| 预制体实例化 | 制作嵌套结构与默认组件的中文 `.prefab` 模板 | 运行时 `instantiate(prefab)` / `NodePool` 取放与回收 | 运行时拼装复杂多层静态子节点替代预制体 |

---

## 1. 场景（Scene）

- **标准横屏层级骨架（公司默认 `1700×720`）**（内置 `Canvas`、`Camera` 保持英文，其余节点全部中文）：
  - `Camera`（默认世界/主相机；双人分屏场景再配 `副相机2P` 或 `玩家1相机`、`玩家2相机`）
  - `Canvas`
    - `全屏背景`（`SafeArea` 外层，`Widget` 四边 `0`）
    - `安全区域`（`SafeArea`）
      - `单屏HUD`
      - `左屏HUD`（`left=0, isAbsoluteRight=false, right=0.5`）
      - `右屏HUD`（`isAbsoluteLeft=false, left=0.5, right=0`）
    - `分屏分割线`（水平居中，上下贴边 `0`）
  - `游戏控制器`（挂载玩法与状态机脚本）
  - `玩家1出生点`、`玩家2出生点`、`敌人刷新点`（空节点锚点）
  - 常驻根过场节点 `过场管理器`（**必须**是 `Scene` 根直接子节点，**绝不能**挂在 `Canvas` 下，详见 [../domains/scene-transition-persist.md](../domains/scene-transition-persist.md)）。
- **自动释放策略**：场景节点属性 `autoReleaseAssets` 需结合 Bundle 策略决定；切换场景时依赖的资源若由 `common` Bundle 或常驻节点持有，避免误释放仍在使用的纹理或音频（详见 [../domains/bundle-and-preload.md](../domains/bundle-and-preload.md)）。
- **跨场景常驻节点**：使用 `director.addPersistRootNode(node)` / `director.removePersistRootNode(node)` / `director.isPersistRootNode(node)`，并设置单例守卫防止回到启动场景时重复创建。

---

## 2. 节点（Node）

- **变换 API 规范**：
  - `node.position` 返回只读语义向量，修改坐标必须调用 `node.setPosition(x, y, z)` 或 `node.setPosition(vec3)`；读取时复用临时 `Vec3`：`node.getPosition(this._tmpPos)`，减少高频 GC。
  - 旋转与缩放统一使用 `node.setRotationFromEuler(...)` / `node.setRotation(...)` 和 `node.setScale(...)`。
- **2D 尺寸与锚点（`UITransform`）**：通过 `node.getComponent(UITransform)` 读取或修改 `contentSize`、`anchorPoint` 与坐标转换（`convertToWorldSpaceAR` / `convertToNodeSpaceAR`）。
- **透明度（`UIOpacity`）**：2D/UI 节点淡入淡出统一挂载 `UIOpacity` 组件，操作 `uiOpacity.opacity`（`0~255`），可配合 `tween(uiOpacity)`。
- **渲染层级顺序**：同父节点下调整 2D/UI 绘制顺序使用 `node.setSiblingIndex(index)`（越大越靠上渲染），读回用 `node.getSiblingIndex()`。
- **节点生命周期判活**：异步回调（Bundle 加载、定时器、`tween` 完成回调、网络回包）访问节点或组件前，必须用 `isValid(node, true)`（第二参数严格校验 `isValid` 与销毁态）防止操作已销毁对象。

---

## 3. 组件（Component）

### 生命周期执行顺序

严格按引擎调度顺序编写职责，避免跨组件顺序假设：

1. `onLoad()`：节点首次激活时调用一次。缓存本节点组件引用、读取编辑器初始坐标（WYSIWYG 基线），初始化纯数据容器。
2. `onEnable()`：每次节点与组件启用时调用。对称注册 `input` / `EventTarget` / `screen` / `view` / `director` 事件监听。
3. `start()`：首次 `update` 前调用一次。可安全读取其他组件在 `onLoad` 完成的初始化状态。
4. `update(dt: number)`：每帧推进游戏逻辑、输入采样与非相机位移（`dt` 建议做上限钳制如 `Math.min(dt, 0.05)` 防切后台大跳帧）。
5. `lateUpdate(dt: number)`：所有 `update` 结束后执行。适合相机跟随、分屏视野微调、依赖角色最终位置的 HUD 投影。
6. `onDisable()`：节点或组件停用时调用。对称注销 `onEnable` 中注册的全部监听、暂停残留定时任务。
7. `onDestroy()`：销毁前调用一次。`Tween.stopAllByTarget(...)`、释放动态创建的 `RenderTexture`/`Material` 实例与对象池 `clear()`。

### 关键类装饰器

```ts
import { _decorator, Component, UITransform, UIOpacity } from 'cc';
const { ccclass, property, executionOrder, requireComponent, disallowMultiple } = _decorator;

@ccclass('受击反馈组件')
@executionOrder(10)
@requireComponent(UITransform)
@disallowMultiple()
export class HitFeedback extends Component {
    @property({ type: UIOpacity, displayName: '透明度组件', tooltip: '用于受击闪烁的 UIOpacity 组件（可选）' })
    public uiOpacity: UIOpacity | null = null;

    @property({ displayName: '闪烁时长', tooltip: '单次受击反馈持续时间，单位：秒' })
    public flashDuration: number = 0.12;
}
```

- `@executionOrder(n)`：数值越小越早执行 `onLoad`/`start`/`update`/`lateUpdate`（默认 `0`；不影响 `onDisable`/`onDestroy`）。
- `@requireComponent(Type)`：确保挂载本组件时自动补齐依赖组件，减少空引用。
- `@disallowMultiple()`：阻止同一节点重复挂载同类管理器或控制器。

---

## 4. 预制体（Prefab）与对象池（NodePool）

- **中文命名**：每个 `.prefab` 文件名与根节点均使用中文（如 `子弹预制体.prefab`、`敌人近战.prefab`、`过场动画层.prefab`）。
- **嵌套预制体（Nested Prefabs）与变体（Prefab Variants）**：通用部件（血条、角色底座、按钮样式）抽取为基础预制体；不同角色/关卡配置优先创建变体覆盖参数，保持层级同步与可维护性。
- **高频生成必须走 `NodePool`**：传入处理组件名或组件类构造 `NodePool('子弹回收器')`（或 `new NodePool(BulletPoolHandler)`），并在回收与复用钩子中**彻底清理 `tween` 与状态**。

```ts
import { _decorator, Component, Node, Prefab, NodePool, Tween, Vec3, instantiate, UIOpacity } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('子弹回收器')
export class BulletPoolHandler extends Component {
    private _velocity: Vec3 = new Vec3();

    /** 从对象池 put() 回收时自动触发：停止残留缓动并重置状态 */
    public unuse(): void {
        Tween.stopAllByTarget(this.node);
        const uiOpacity = this.getComponent(UIOpacity);
        if (uiOpacity) {
            Tween.stopAllByTarget(uiOpacity);
            uiOpacity.opacity = 255;
        }
        this._velocity.set(0, 0, 0);
        this.node.setScale(1, 1, 1);
    }

    /** 从对象池 get(...) 取出时自动触发：接收外部初始化参数 */
    public reuse(velocityX: number, velocityY: number): void {
        this._velocity.set(velocityX, velocityY, 0);
    }
}

@ccclass('子弹对象池')
export class BulletSpawner extends Component {
    @property({ type: Prefab, displayName: '子弹预制体', tooltip: '需在根节点挂载「子弹回收器」组件' })
    public bulletPrefab: Prefab | null = null;

    @property({ type: Node, displayName: '子弹父节点', tooltip: '编辑器中预留的动态子弹挂载容器' })
    public bulletContainer: Node | null = null;

    @property({ displayName: '预热数量', tooltip: '初始化时预先创建的子弹实例数' })
    public warmCount: number = 16;

    private _pool: NodePool = new NodePool('子弹回收器');

    protected onLoad(): void {
        if (!this.bulletPrefab) {
            return;
        }
        for (let i = 0; i < this.warmCount; i++) {
            this._pool.put(instantiate(this.bulletPrefab));
        }
    }

    public spawnAt(anchor: Node, vx: number, vy: number): Node | null {
        if (!this.bulletPrefab || !this.bulletContainer) {
            return null;
        }
        const fromPool = this._pool.size() > 0;
        const node = fromPool ? this._pool.get(vx, vy) : instantiate(this.bulletPrefab);
        if (!node) {
            return null;
        }
        const spawnWorld = anchor.getWorldPosition();
        node.setParent(this.bulletContainer);
        node.setWorldPosition(spawnWorld);
        if (!fromPool) {
            const handler = node.getComponent(BulletPoolHandler);
            handler?.reuse(vx, vy);
        }
        return node;
    }

    public recycle(node: Node): void {
        this._pool.put(node);
    }

    protected onDestroy(): void {
        this._pool.clear();
    }
}
```

> **提示**：上述 `spawnAt` 在池空首次 `instantiate` 后若未经过 `pool.get(...)`，须手动调用一次 `reuse(...)` 保证初始化路径完全一致；或直接先 `put` 再 `get`。`pool.put(node)` 会自动将节点从父节点移除。`poolHandlerComp` 字符串参数必须与 `@ccclass('...')` 注册名完全一致。

---

## 5. 脚本（Script）分层与解耦

### 纯逻辑与 `Component` 分离

- **纯逻辑层（不导入 `'cc'`）**：回合规则、伤害公式、冷却计时、棋盘/网格算法、状态转移、存档版本迁移数据结构。可脱离引擎直接做快速单元验证。
- **组件适配层（继承 `Component`）**：绑定编辑器节点（中文 `@property`）、采样输入、驱动 `Node`/`Sprite`/`Label`/`AudioSource`/`Animation`、在 `onDestroy` 中清理资源。

### 强类型 `EventTarget` 解耦

跨系统通信（如角色扣血 → 左右屏 HUD 刷新、计分 → 回合结束判定）优先使用独立的强类型事件总线，避免节点间硬耦合或深层 `getParent().getChildByName(...)` 查找。

```ts
import { EventTarget } from 'cc';

export const GameEvent = {
    SCORE_CHANGED: 'score-changed',
    ROUND_ENDED: 'round-ended',
} as const;

export type ScoreChangedPayload = {
    playerIndex: 0 | 1;
    score: number;
};

export const gameEvents = new EventTarget();
```

订阅端在 `onEnable()` 调用 `gameEvents.on(GameEvent.SCORE_CHANGED, this.onScoreChanged, this)`，并在 `onDisable()` 调用 `gameEvents.off(GameEvent.SCORE_CHANGED, this.onScoreChanged, this)`。

### 脚本组织建议

- 每个脚本文件单一职责，控制体量，禁止把 UI、物理、音效、资源加载全部堆进单个“上帝类”。
- 避免模块循环依赖：共享枚举、常量与事件定义单独抽离到轻量模块。
- 所有暴露给编辑器的属性按 [rules.md](rules.md) 第 4 节填写中文 `displayName` 与 `tooltip`。

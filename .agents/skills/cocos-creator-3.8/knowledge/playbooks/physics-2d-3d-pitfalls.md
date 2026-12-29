# 2D / 3D 物理常见坑位与实战手册（Cocos Creator 3.8.8）

本手册汇总 Cocos Creator 3.8.8 中 2D Box2D 与 3D 物理系统的高频踩坑点，重点覆盖 **Box2D 步进锁死安全队列**、`enabledContactListener`、碰撞矩阵与高速穿透 CCD、3D `isTrigger` 与 **双人左右分屏（公司默认 `1700×720`）射线路由**、对象池刚体状态复位以及 `DEBUG` 可视化调试。

关联手册：[玩法开发](../domains/gameplay.md) · [左右半屏分屏](../domains/split-screen.md) · [核心五柱架构](../core/core-architecture.md) · [工程硬规则](../core/rules.md)

---

## 1. 2D Box2D 步进锁死铁律（最高频崩溃源）

在 `Contact2DType.BEGIN_CONTACT`、`END_CONTACT`、`PRE_SOLVE`、`POST_SOLVE` 回调触发时，Box2D 物理世界正处于 **`step()` 步进锁死状态（World Locked）**。此时在回调内直接执行以下操作会触发断言崩溃、物理状态损坏或静默失效：

- `node.destroy()` / `node.active = false` / `node.removeFromParent()`；
- 直接修改 `RigidBody2D.type`、强制 `setPosition` / `setWorldPosition` 改变刚体变换；
- 切换 `Collider2D.enabled` 或动态 `addComponent(RigidBody2D)` / `removeComponent`；
- 直接回收进 `NodePool`（内部会触发 `removeFromParent`）。

### 标准解法：延迟命令队列 + `lateUpdate()` 安全排空

在碰撞回调内**只记录待执行命令**（同时做去重，防止一帧多次接触重复入队），在所有物理步进完成后的 `lateUpdate()` 统一安全执行销毁、禁用、改位或回池：

```ts
import { _decorator, Collider2D, Component, Contact2DType, IPhysics2DContact, isValid, Node, RigidBody2D } from 'cc';

const { ccclass, property } = _decorator;

type DeferredPhysicsCmd =
    | { kind: 'recycle'; node: Node; onRecycle?: (target: Node) => void }
    | { kind: 'disableCollider'; collider: Collider2D }
    | { kind: 'moveBody'; node: Node; x: number; y: number };

@ccclass('2D物理安全队列')
export class Physics2DSafeContact extends Component {
    @property({ type: Collider2D, displayName: '碰撞体组件', tooltip: '需在编辑器确保同节点 RigidBody2D 已勾选 enabledContactListener' })
    public collider: Collider2D | null = null;

    @property({ type: RigidBody2D, displayName: '刚体组件', tooltip: '承载当前节点 2D 物理模拟的 RigidBody2D 组件' })
    public body: RigidBody2D | null = null;

    @property({ displayName: '命中目标分组名', tooltip: '仅日志诊断与业务筛选参考，实际过滤由项目设置碰撞矩阵决定' })
    public targetTagLabel: string = '敌人';

    private readonly _pendingCmds: DeferredPhysicsCmd[] = [];
    private readonly _queuedNodes = new Set<Node>();

    protected onEnable(): void {
        if (!this.collider) this.collider = this.getComponent(Collider2D);
        if (!this.body) this.body = this.getComponent(RigidBody2D);
        if (this.body && !this.body.enabledContactListener) {
            // 默认为 false，若未开启则完全不会派发任何 BEGIN_CONTACT / END_CONTACT
            this.body.enabledContactListener = true;
        }
        this.collider?.on(Contact2DType.BEGIN_CONTACT, this.onBeginContact, this);
        this.collider?.on(Contact2DType.END_CONTACT, this.onEndContact, this);
    }

    protected onDisable(): void {
        this.collider?.off(Contact2DType.BEGIN_CONTACT, this.onBeginContact, this);
        this.collider?.off(Contact2DType.END_CONTACT, this.onEndContact, this);
        this._pendingCmds.length = 0;
        this._queuedNodes.clear();
    }

    private onBeginContact(selfCollider: Collider2D, otherCollider: Collider2D, _contact: IPhysics2DContact | null): void {
        const otherNode = otherCollider.node;
        if (!isValid(otherNode, true) || this._queuedNodes.has(otherNode)) {
            return;
        }
        // 严禁在此直接 destroy / 改刚体位置 / 改 collider.enabled！仅入队
        this._queuedNodes.add(otherNode);
        this._pendingCmds.push({ kind: 'disableCollider', collider: selfCollider });
        this._pendingCmds.push({ kind: 'recycle', node: otherNode });
        console.debug(`[2D物理] 入队命中 ${this.targetTagLabel} -> ${otherNode.name}`);
    }

    private onEndContact(_selfCollider: Collider2D, _otherCollider: Collider2D, _contact: IPhysics2DContact | null): void {
        // 同样仅更新纯业务计数或入队，避免直接改动 Box2D 内部状态
    }

    protected lateUpdate(): void {
        if (this._pendingCmds.length === 0) return;

        // 取出快照并清空，防止执行过程中重入死循环
        const batch = this._pendingCmds.splice(0, this._pendingCmds.length);
        this._queuedNodes.clear();

        for (const cmd of batch) {
            if (cmd.kind === 'disableCollider') {
                if (isValid(cmd.collider, true)) {
                    cmd.collider.enabled = false;
                }
            } else if (cmd.kind === 'moveBody') {
                if (isValid(cmd.node, true)) {
                    cmd.node.setPosition(cmd.x, cmd.y, cmd.node.position.z);
                }
            } else if (cmd.kind === 'recycle') {
                if (!isValid(cmd.node, true)) continue;
                if (cmd.onRecycle) {
                    cmd.onRecycle(cmd.node);
                } else {
                    cmd.node.active = false;
                }
            }
        }
    }
}
```

---

## 2. 2D 碰撞不触发检查表（`enabledContactListener` + 分组矩阵 + 高速穿透）

### 2.1 `enabledContactListener` 与分组位掩码矩阵

碰撞事件“完全不进回调”，按以下顺序 30 秒定位：

1. **`RigidBody2D.enabledContactListener`**：Creator 3.8.8 中默认值是 **`false`**！哪怕挂载了 `Collider2D` 并监听了 `BEGIN_CONTACT`，只要同节点 `RigidBody2D` 没勾选 `Enabled Contact Listener`，回调绝不会触发。
2. **项目设置碰撞矩阵**：打开 **`项目设置 → 物理 → 碰撞矩阵`**（对应 `settings/v2/packages/project.json` 中的 `physics.collisionGroups` 与 `physics.collisionMatrix`），确认 `self.group` 与 `other.group` 交叉项已勾选。
3. **两个 `Static` 刚体互不碰撞**：在 Box2D 中至少有一方必须是 `Dynamic` 或 `Kinematic`（仅传感器也建议让运动方为 `Dynamic`/`Kinematic`）。
4. **物理模块与缩放**：确认 `功能裁剪` 已勾选对应 2D 物理后端（Box2D）；尽量避免对挂载 `Collider2D` 的父节点做非等比缩放或负缩放。

### 2.2 高速子弹防穿透：CCD `bullet` 与 `PhysicsSystem2D.instance.raycast` 回退

- **开启连续碰撞检测（CCD）**：对高速子弹/投射物刚体在编辑器或初始化时设 `rigidBody2D.bullet = true`（仅对 `Dynamic` 有效，略增 CPU 开销，不要全场景盲目开启）。
- **超高速子弹（单帧位移 > 碰撞体直径）的射线补检**：若仍穿透薄墙，在 `update(dt)` 按 `上一帧位置 → 预期本帧位置` 调用 `PhysicsSystem2D.instance.raycast`：

```ts
import { ERaycast2DType, PhysicsSystem2D, Vec2 } from 'cc';

export function sweepFastBullet2D(
    prevPos: Vec2,
    nextPos: Vec2,
    targetGroupMask: number,
): { nodeName: string; hitPoint: Vec2 } | null {
    const hits = PhysicsSystem2D.instance.raycast(prevPos, nextPos, ERaycast2DType.Closest, targetGroupMask);
    if (hits.length === 0) return null;
    const closest = hits[0];
    return {
        nodeName: closest.collider.node.name,
        hitPoint: closest.point.clone(),
    };
}
```

> **单位注意**：`PhysicsSystem2D.instance.raycast` 接收的是**世界像素坐标**（`Vec2`），而 Box2D 内部使用米制（默认 `PHYSICS_2D_PTM_RATIO = 32`）。务必统一用节点世界坐标换算成 `Vec2`，不要手动混除 `32`。

---

## 3. 3D 触发器、刚体碰撞与双人左右分屏射线路由

### 3.1 `isTrigger` vs 实体碰撞

| 碰撞体配置 | 触发回调（监听在 `Collider`） | 产生物理反弹/阻挡 | 常见坑点 |
| --- | --- | --- | --- |
| `isTrigger = true`（触发器） | `onTriggerEnter` / `onTriggerStay` / `onTriggerExit` | 否 | 仍需至少一方含 `RigidBody`（或按后端规则含 `Kinematic` 刚体）；**不会**触发 `onCollisionEnter` |
| `isTrigger = false`（实体） | `onCollisionEnter` / `onCollisionStay` / `onCollisionExit` | 是 | **不会**触发 `onTriggerEnter`；两个静态无刚体模型互相穿越 |

### 3.2 `PhysicsSystem.instance.raycastClosest` 与双人左右半屏路由

双人分屏（公司默认 `1700×720`）下，左半屏由 `玩家1相机`（`Rect(0, 0, 0.5, 1)`）渲染，右半屏由 `玩家2相机`（`Rect(0.5, 0, 0.5, 1)`）渲染。**必须按点击位置选对对应相机调用 `screenPointToRay`**：

- **`screenPointToRay` 参数坐标系**：传入 **`event.getLocation()`**（屏幕坐标），**切勿**误传 `event.getUILocation()`（在 DPR / 动态缩放下两者单位不同，会造成严重偏移）。
- **分半屏判定**：用同坐标系的 `event.getUILocation().x < view.getVisibleSize().width * 0.5`（或 `event.getLocation().x < view.getVisibleSizeInPixel().width * 0.5`）判断左屏/右屏，绝不要把屏幕像素与 `850` / `640` 等半宽常数硬编码比较。

```ts
import { _decorator, Camera, Component, EventTouch, geometry, Input, input, Node, PhysicsSystem, view } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('3D分屏物理射线')
export class SplitScreenPhysicsRay extends Component {
    @property({ type: Camera, displayName: '玩家1相机', tooltip: '左半屏或单人全屏 3D 相机' })
    public player1Camera: Camera | null = null;

    @property({ type: Camera, displayName: '玩家2相机', tooltip: '右半屏 3D 相机（单人模式可禁用）' })
    public player2Camera: Camera | null = null;

    @property({ displayName: '是否分屏模式', tooltip: '开启时按水平中线路由到左/右半屏相机' })
    public isSplitScreen: boolean = true;

    @property({ displayName: '射线碰撞掩码', tooltip: '允许命中的 3D 物理分组位掩码（含遮挡墙体层以防穿墙拾取）' })
    public raycastMask: number = 0xffffffff;

    @property({ displayName: '最大检测距离', tooltip: '射线最远检测距离，单位：米' })
    public maxDistance: number = 100;

    @property({ displayName: '是否检测触发器', tooltip: 'false 时忽略 isTrigger 碰撞体' })
    public queryTrigger: boolean = false;

    private readonly _ray = new geometry.Ray();

    protected onEnable(): void {
        input.on(Input.EventType.TOUCH_START, this.onTouchStart, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.TOUCH_START, this.onTouchStart, this);
    }

    private onTouchStart(event: EventTouch): void {
        const hitNode = this.pickClosestNode(event);
        if (hitNode) {
            this.node.emit('physics-picked', hitNode);
        }
    }

    private pickClosestNode(event: EventTouch): Node | null {
        const screenPos = event.getLocation();
        const cam = this.resolveCamera(screenPos.x);
        if (!cam) return null;

        cam.screenPointToRay(screenPos.x, screenPos.y, this._ray);
        const hit = PhysicsSystem.instance.raycastClosest(
            this._ray,
            this.raycastMask,
            this.maxDistance,
            this.queryTrigger,
        );
        return hit ? PhysicsSystem.instance.raycastClosestResult.collider.node : null;
    }

    private resolveCamera(screenX: number): Camera | null {
        if (!this.isSplitScreen || !this.player2Camera?.enabledInHierarchy || !this.player1Camera) {
            return this.player1Camera;
        }
        const pixelWidth = view.getVisibleSizeInPixel().width;
        if (pixelWidth <= 0) return this.player1Camera;
        return screenX < pixelWidth * 0.5 ? this.player1Camera : this.player2Camera;
    }
}
```

---

## 4. `allowSleep` / `wakeUp()` 与 `NodePool` 刚体复位清单

物理对象放进 `NodePool` 复用时，最常见的鬼畜 Bug 是“刚生成的子弹还带着上一次死亡前的角速度飞偏，或者停在空中睡着不动”。

### 4.1 睡眠陷阱

- 默认开启 `allowSleep = true` 的刚体在静止片刻后会进入休眠；此时若只修改重力大小、动态删去下方地板或切换静态碰撞体，刚体可能**悬空不动**。
- **解法**：改变环境支承或对休眠刚体施加非冲量状态变更后，显式调用 `rigidBody2D.wakeUp()`（3D 为 `rigidBody.wakeUp()`）。

### 4.2 `NodePool` 刚体回收/取出复位清单

- [ ] **停止残留缓动**：`Tween.stopAllByTarget(this.node)`。
- [ ] **线速度归零**：2D `body.linearVelocity = Vec2.ZERO`（或缓存临时 `Vec2(0, 0)`）；3D `body.setLinearVelocity(Vec3.ZERO)`。
- [ ] **角速度归零**：2D `body.angularVelocity = 0`；3D `body.setAngularVelocity(Vec3.ZERO)`。
- [ ] **清除外力/冲量**：3D 调用 `body.clearState()`（包含清除残留力、扭矩与速度）。
- [ ] **重设位置后再启用/唤醒**：先 `node.setPosition(...)` / `setWorldPosition(...)`，确保 `collider.enabled = true`，再调用 `body.wakeUp()`（切勿在 `BEGIN_CONTACT` 锁步内同步执行，走第 1 节延迟队列）。
- [ ] **重设缩放与朝向**：`node.setScale(1, 1, 1)`、`node.setRotationFromEuler(0, 0, 0)`。

---

## 5. `DEBUG` 门控下的 2D 碰撞调试绘制

永远用 `'cc/env'` 的 `DEBUG` 宏包住调试绘制，避免发布包忘记关掉线框渲染：

```ts
import { _decorator, Component, EPhysics2DDrawFlags, PhysicsSystem2D } from 'cc';
import { DEBUG } from 'cc/env';

const { ccclass, property } = _decorator;

@ccclass('2D物理调试绘制')
export class Physics2DDebugDrawer extends Component {
    @property({ displayName: '绘制碰撞轮廓', tooltip: '仅在 DEBUG 构建下绘制 Shape 与 Joint 线框' })
    public drawShapes: boolean = true;

    @property({ displayName: '绘制AABB包围盒', tooltip: '是否同时绘制宽相位检测用的 AABB 包围盒' })
    public drawAabb: boolean = false;

    protected onEnable(): void {
        if (!DEBUG) return;
        let flags = EPhysics2DDrawFlags.None;
        if (this.drawShapes) {
            flags |= EPhysics2DDrawFlags.Shape | EPhysics2DDrawFlags.Joint;
        }
        if (this.drawAabb) {
            flags |= EPhysics2DDrawFlags.Aabb;
        }
        PhysicsSystem2D.instance.debugDrawFlags = flags;
    }

    protected onDisable(): void {
        if (!DEBUG) return;
        PhysicsSystem2D.instance.debugDrawFlags = EPhysics2DDrawFlags.None;
    }
}
```

> **提示**：3D 物理调试建议在编辑器查看碰撞框或使用调试构建临时几何辅助；在双人左右分屏（公司默认 `1700×720`）下核对线框时，确认 `玩家1相机` 与 `玩家2相机` 视野中的碰撞体与视觉模型严格重合。

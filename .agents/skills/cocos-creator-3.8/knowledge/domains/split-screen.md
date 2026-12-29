# Cocos Creator 3.8.8 左右半屏分屏开发指南

所有双人分屏项目默认采用可配置设计分辨率（通过 `settings/v2/packages/project.json` 与可选 `.cocos-skill.json` 的 `designResolution` 指定，**公司默认基准为 `1700×720` 横屏**），双人对战 / 合作模式一律使用 **左右各半屏（Left-Right Half-Screen）** 分屏架构：
- **1P 左半屏**：`Camera.rect = new Rect(0, 0, 0.5, 1)`，默认 `1700×720` 下逻辑可视区 `850×720`
- **2P 右半屏**：`Camera.rect = new Rect(0.5, 0, 0.5, 1)`，默认 `1700×720` 下逻辑可视区 `850×720`
- **单人 / 菜单 / 大厅全屏**：主相机 `Camera.rect = new Rect(0, 0, 1, 1)`，禁用 2P 相机

完整可运行示例见 [SplitScreenController.ts](../../examples/SplitScreenController.ts)；分辨率策略与 `Widget` 防黑边见 [ui-adaptation.md](./ui-adaptation.md)；核心节点与组件边界见 [../core/core-architecture.md](../core/core-architecture.md)。

> **硬性规范提醒**：以下所有代码严格使用 `'cc'` 官方 3.8.8 模块导入，所有 `@property` 均声明中文 `displayName` 与 `tooltip`，自定义节点与 `.prefab` 一律使用中文命名（标准 `Canvas`、`Camera` 除外）。禁止使用 `node.width/height/opacity/zIndex`、`node.position.x = ...`、`systemEvent`、`cc.*` 全局对象等废弃 API。

---

## 1. 所见即所得（WYSIWYG）与代码控制边界

| 职责 | 配置位置 | 说明 |
| --- | --- | --- |
| 相机初始位置、旋转、投影模式、层级 `visibility`、`priority`、`clearFlags` | **Cocos Creator 编辑器（`.scene`）** | 在场景中调好单人/双人初始机位与层过滤，脚本不硬编码机位偏移 |
| `左屏HUD`、`右屏HUD`、`单屏HUD`、`分屏分割线` 节点层级与 `Widget` 百分比边距 | **Cocos Creator 编辑器（`.scene` / `.prefab`）** | 编辑器内所见即最终布局，脚本绝不用 `new Node()` 拼接静态 HUD |
| 出生点锚点（`玩家1出生点`、`玩家2出生点`） | **Cocos Creator 编辑器（`.scene`）** | 运行时脚本读取锚点世界坐标放置玩家 |
| 视口 `Camera.rect` 切换、2P 相机启停、HUD 节点显隐 | **脚本运行时** | 在 `菜单/单人全屏 ↔ 双人左右分屏` 切换时动态更新 |
| 相机跟随（`lateUpdate`）、震屏偏移、射线拾取与多端输入路由 | **脚本运行时** | 动态行为只改运行态，不回写破坏 `Widget` 约束 |

---

## 2. 场景结构与双相机配置

### 2.1 推荐场景节点树（默认 `1700×720` 横屏，可按项目设计分辨率配置）

```text
场景根节点
├── 玩家1出生点
├── 玩家2出生点
├── 玩家1
├── 玩家2
├── 玩家1相机          # 主游戏相机 / 1P 相机（切勿在双相机上重复挂 BGM/全局 AudioSource）
├── 玩家2相机          # 2P 相机（默认在菜单/单人模式 disabled；勿重复挂全局 AudioSource）
├── 分屏控制器          # 挂载 SplitScreenController，@property 绑定上述节点与相机
└── Canvas             # 共享 UI 画布（默认 1700×720，挂载 UI 相机）
    ├── Camera         # UI 相机（仅渲染 UI_2D，priority 高于游戏相机，DEPTH_ONLY）
    ├── 单屏HUD         # 菜单 / 大厅 / 1P 专用 UI（Widget 四边 0）
    ├── 左屏HUD         # 2P 左侧半屏 UI 容器（percentage Widget: left=0, right=0.5）
    ├── 右屏HUD         # 2P 右侧半屏 UI 容器（percentage Widget: left=0.5, right=0）
    └── 分屏分割线      # 居中竖向分割线（horizontalCenter=0, top=0, bottom=0）
```

> 若需要隐藏或独立渲染某一方的 3D 指示器 / 描边标记（例如只有 1P 看得到的锁定框），在 **项目设置 → 功能裁剪 / 节点层（Layers）** 新增自定义层（如 `PLAYER_1_ONLY`、`PLAYER_2_ONLY`），切勿与 `UI_2D` 混用。

### 2.2 双相机核心参数对照表

| 属性 | `玩家1相机`（单人全屏 / 2P 左屏） | `玩家2相机`（2P 右屏） | 共享 UI `Camera`（`Canvas` 下） | 关键说明 |
| --- | --- | --- | --- | --- |
| `rect` | 单人：`(0, 0, 1, 1)`<br>双人：`(0, 0, 0.5, 1)` | 单人：组件 `enabled = false`<br>双人：`(0.5, 0, 0.5, 1)` | `(0, 0, 1, 1)` | 左右半屏宽度均为 `0.5`，高度均为 `1` |
| `priority` | `0` | `1` | `10` | 数值越小越先渲染；共享 UI 相机必须高于两侧游戏相机 |
| `clearFlags` | `SKYBOX`（3D 室外）或 `SOLID_COLOR`（2D / 室内） | 与 1P 相机一致：`SKYBOX` 或 `SOLID_COLOR` | `DEPTH_ONLY` | **关键陷阱**：由于两台游戏相机的 `rect` 互不重叠，各自清屏只影响自己的半屏；**共享 UI 相机绝不能设为 `SOLID_COLOR`**，否则会把已绘制的游戏画面整屏擦除！ |
| `visibility` | `Layers.makeMaskInclude([Layers.Enum.DEFAULT, ...])`（排除 `UI_2D` 与 `UI_TRANSITION`） | 同上，排除 `PLAYER_1_ONLY` / `UI_2D` / `UI_TRANSITION` | `Layers.makeMaskInclude([Layers.Enum.UI_2D])` | 游戏相机与 UI 相机、过场相机层位严格隔离，避免双倍绘制 |
| 3D `fovAxis` | `Camera.FOVAxis.VERTICAL` | `Camera.FOVAxis.VERTICAL` | 正交投影 `ORTHO` | 保持垂直 FOV 固定，避免分屏后上下视野突兀缩放 |
| 3D `fov` 校核 | `55° ~ 65°`（按需） | 与 1P 相同 | — | **半屏宽度视野校核**：见下方公式 |
| 2D `orthoHeight` | `360`（对应 `720px` 高） | `360`（对应 `720px` 高） | `360`（`Canvas` 自动维护） | 2D 左右分屏高度仍是 `720`，故 `orthoHeight` 仍为 `360`（`720 / 2`） |

#### 3D 半屏水平 FOV 校核公式

当 `Camera.fovAxis = Camera.FOVAxis.VERTICAL` 时，从全屏 `1700×720`（`aspect ≈ 2.361`）切到半屏 `850×720`（`aspect ≈ 1.181`），宽高比减半：

$$\text{HFOV} = 2 \cdot \arctan\left(\tan\left(\frac{\text{VFOV}}{2}\right) \cdot \text{aspect}\right)$$

| 垂直 `fov` | 全屏 `1700×720`（aspect=2.361）水平视野 | 半屏 `850×720`（aspect=1.181）水平视野 | 体验建议 |
| --- | --- | --- | --- |
| `45°` | `88.7°` | `52.0°` | 半屏略窄，视玩法调整 |
| `60°` | `107.4°` | `68.5°` | 常规 3D 动作/追尾推荐基准 |
| `65°` | `112.9°` | `73.7°` | 竞速/俯视角推荐，避免左右压迫 |

> **调优提示**：可在双人分屏切换时把两台 3D 相机 `fov` 适当提高 `5°~10°`（或略微后拉跟随距离），单人全屏时恢复原值；**切勿**直接切换为 `HORIZONTAL` 却不测超宽屏 `21:9` 下垂直裁切。

#### 层过滤掩码（`Layers`）示例

```ts
import { Camera, Layers } from 'cc';

function configureSplitCameraMasks(
    player1Camera: Camera,
    player2Camera: Camera,
    uiCamera: Camera,
    transitionLayer?: number
): void {
    const excludeForWorld: number[] = [Layers.Enum.UI_2D];
    if (transitionLayer !== undefined) {
        excludeForWorld.push(transitionLayer);
    }

    // 仅渲染场景层（排除 UI_2D 与自定义过场层）
    const worldMask = Layers.makeMaskExclude(excludeForWorld);
    player1Camera.visibility = worldMask;
    player2Camera.visibility = worldMask;

    // 共享 UI 相机仅渲染 UI_2D 层，并保证只清深度缓冲
    uiCamera.visibility = Layers.makeMaskInclude([Layers.Enum.UI_2D]);
    uiCamera.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
}
```

> 若项目有自定义层（如 `Layers.Enum.UI_TRANSITION`），务必先在 **项目设置 → 功能裁剪 / 节点层** 中定义，再通过 `Layers.nameToLayer('UI_TRANSITION')` 或 `Layers.Enum` 位值引用，避免在脚本里写魔法数字。

---

## 3. 模式切换完整生命周期（菜单/单人全屏 ↔ 双人左右分屏）

```text
启动 / 菜单 / 大厅（单人全屏）
  ├─ 玩家1相机.enabled = true, rect = Rect(0, 0, 1, 1)
  ├─ 玩家2相机.enabled = false
  ├─ 单屏HUD.active = true
  ├─ 左屏HUD.active = false, 右屏HUD.active = false, 分屏分割线.active = false
  └─ 视口点击射线统一走 玩家1相机
         │
         ▼  enterTwoPlayerSplitScreen()
双人游戏（左右各半屏）
  ├─ 玩家1相机.enabled = true, rect = Rect(0, 0, 0.5, 1)
  ├─ 玩家2相机.enabled = true, rect = Rect(0.5, 0, 0.5, 1)
  ├─ 单屏HUD.active = false
  ├─ 左屏HUD.active = true, 右屏HUD.active = true, 分屏分割线.active = true
  ├─ 若存在 Widget，必要时调用 widget.updateAlignment() 同步当帧尺寸
  └─ 输入与射线按 deviceId / 屏幕水平中线分流
         │
         ▼  enterSingleFullScreen()
结算 / 返回大厅（恢复单人全屏）
  └─ 必须重置 rect、关闭 玩家2相机、恢复 单屏HUD 并清理残留手柄/触摸 ID 映射
```

### 3.1 最小化核心控制器写法

完整生产级实现（含防黑边动态策略、resize 监听、输入分流与射线辅助）请直接参考 [SplitScreenController.ts](../../examples/SplitScreenController.ts)。以下展示关键切换骨架：

```ts
import { _decorator, Component, Camera, Node, Rect, Widget, Enum } from 'cc';
const { ccclass, property } = _decorator;

export enum SplitScreenMode {
    SINGLE_FULL = 0,
    TWO_PLAYER_SPLIT = 1,
}

@ccclass('分屏视图切换示例')
export class SplitScreenViewExample extends Component {
    @property({
        type: Camera,
        displayName: '玩家1相机',
        tooltip: '单人全屏与双人左半屏（0~0.5）共用的游戏相机',
    })
    public player1Camera: Camera | null = null;

    @property({
        type: Camera,
        displayName: '玩家2相机',
        tooltip: '双人右半屏（0.5~1）专用游戏相机，单人模式下禁用',
    })
    public player2Camera: Camera | null = null;

    @property({
        type: Node,
        displayName: '单屏HUD',
        tooltip: '菜单、大厅或单人模式使用的全屏 HUD 容器',
    })
    public singleHud: Node | null = null;

    @property({
        type: Node,
        displayName: '左屏HUD',
        tooltip: '编辑器内通过百分比 Widget 锚定左半屏的 1P HUD 容器',
    })
    public leftHud: Node | null = null;

    @property({
        type: Node,
        displayName: '右屏HUD',
        tooltip: '编辑器内通过百分比 Widget 锚定右半屏的 2P HUD 容器',
    })
    public rightHud: Node | null = null;

    @property({
        type: Node,
        displayName: '分屏分割线',
        tooltip: '编辑器内水平居中并上下贴边的分屏分割线节点',
    })
    public splitDivider: Node | null = null;

    @property({
        type: Enum(SplitScreenMode),
        displayName: '初始模式',
        tooltip: '场景进入时默认采用的视口模式',
    })
    public initialMode: SplitScreenMode = SplitScreenMode.SINGLE_FULL;

    private readonly _fullRect = new Rect(0, 0, 1, 1);
    private readonly _leftRect = new Rect(0, 0, 0.5, 1);
    private readonly _rightRect = new Rect(0.5, 0, 0.5, 1);

    protected start(): void {
        this.applyMode(this.initialMode);
    }

    public applyMode(mode: SplitScreenMode): void {
        const isSplit = mode === SplitScreenMode.TWO_PLAYER_SPLIT;

        if (this.player1Camera) {
            this.player1Camera.enabled = true;
            this.player1Camera.rect = isSplit ? this._leftRect.clone() : this._fullRect.clone();
        }
        if (this.player2Camera) {
            this.player2Camera.enabled = isSplit;
            if (isSplit) {
                this.player2Camera.rect = this._rightRect.clone();
            }
        }

        if (this.singleHud) this.singleHud.active = !isSplit;
        if (this.leftHud) this.leftHud.active = isSplit;
        if (this.rightHud) this.rightHud.active = isSplit;
        if (this.splitDivider) this.splitDivider.active = isSplit;

        if (isSplit) {
            this.leftHud?.getComponent(Widget)?.updateAlignment();
            this.rightHud?.getComponent(Widget)?.updateAlignment();
            this.splitDivider?.getComponent(Widget)?.updateAlignment();
        }
    }
}
```

> **注意**：`camera.rect` 在 Cocos Creator 3.8 中传给引擎底层时建议传入独立的 `Rect` 实例（或 `.clone()`），避免两侧相机意外共享同一对象引用导致互相覆盖。

---

## 4. 共享 `Canvas` 百分比 `Widget` HUD 布局（WYSIWYG）

在 `Canvas`（按项目设计分辨率，公司默认 `1700×720`）下，**所有分屏 HUD 容器必须在编辑器内使用百分比 `Widget` 锚定**，这样在 `1700×720`、`1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）下均严格贴合各自半屏，零错位、零硬编码坐标。

| 节点名 | `isAlignLeft` / `left` | `isAlignRight` / `right` | `isAlignTop` / `top` | `isAlignBottom` / `bottom` | `isAlignHorizontalCenter` | `alignMode` |
| --- | --- | --- | --- | --- | --- | --- |
| `单屏HUD` | `true` / `0` (px) | `true` / `0` (px) | `true` / `0` (px) | `true` / `0` (px) | `false` | `ON_WINDOW_RESIZE` |
| `左屏HUD` | `true` / `0` (`isAbsoluteLeft=true`) | `true` / `0.5` (**`isAbsoluteRight=false`**，50%) | `true` / `0` (px) | `true` / `0` (px) | `false` | `ON_WINDOW_RESIZE` |
| `右屏HUD` | `true` / `0.5` (**`isAbsoluteLeft=false`**，50%) | `true` / `0` (`isAbsoluteRight=true`) | `true` / `0` (px) | `true` / `0` (px) | `false` | `ON_WINDOW_RESIZE` |
| `分屏分割线` | `false` | `false` | `true` / `0` (px) | `true` / `0` (px) | `true` / `horizontalCenter=0` | `ON_WINDOW_RESIZE` |

- **在编辑器 Inspector 中的操作**：点击 `Widget` 边距单位开关（`px` ↔ `%`），将 `左屏HUD` 的 Right 设为 **`50%`**（对应反序列化属性 `isAbsoluteRight: false, right: 0.5`），将 `右屏HUD` 的 Left 设为 **`50%`**（`isAbsoluteLeft: false, left: 0.5`）。
- **禁止**在 `左屏HUD`、`右屏HUD`、`分屏分割线` 上挂载 `AlignMode.ALWAYS` 并同时在脚本里 `setPosition` 或播放位置 `tween`；动画应作用在其子节点上。
- 手机刘海/圆角避让时，将全屏底图留在 `SafeArea` 外，将两半屏的按钮/血条放入各自的 `安全区域` 子容器；详情见 [ui-adaptation.md](./ui-adaptation.md)。

---

## 5. 备选方案：`RenderTexture` 渲染到 UI 贴图

当需要为左右半屏分别挂载**独立后处理材质 / 边框遮罩 / 圆角裁剪 / 镜像翻转 / 震动偏移**时，可采用 `RenderTexture` 方案（性能开销略高于直绘 `Camera.rect`，因多了两次离屏到主帧缓冲拷贝）：

| 对比维度 | 原生双相机 `Camera.rect`（**默认推荐**） | `RenderTexture` → `Sprite` |
| --- | --- | --- |
| GPU 带宽与帧率 | 最优，直接绘制到主帧缓冲 | 较高，需额外离屏 RT + UI 采样绘制 |
| UI 遮罩 / 异形分屏 / 独立滤镜 | 不支持斜切/圆角/单独后处理 | 完全支持（可配合 `Mask` / 自定义 `Effect`） |
| 输入拾取 / 射线换算 | 直接使用 `camera.screenPointToRay` | 需把 UI 节点局部坐标反算回 RT 像素坐标 |
| 资源销毁要求 | 仅需关闭相机 | **必须**解绑 `targetTexture` 并调用 `destroy()` 释放显存 |

### 5.1 动态创建、自适应半屏尺寸与安全销毁

```ts
import { _decorator, Component, Camera, Rect, RenderTexture, Size, Sprite, SpriteFrame, screen, view } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('离屏分屏纹理绑定')
export class RenderTextureSplitBinding extends Component {
    @property({
        type: Camera,
        displayName: '目标相机',
        tooltip: '输出到离屏 RenderTexture 的玩家相机',
    })
    public targetCamera: Camera | null = null;

    @property({
        type: Sprite,
        displayName: '显示精灵',
        tooltip: '编辑器内已用百分比 Widget 锚定半屏的 Sprite 节点',
    })
    public displaySprite: Sprite | null = null;

    @property({
        displayName: '分辨率缩放倍率',
        tooltip: '控制离屏 RT 清晰度，默认 1 为物理像素半屏，低端机可降至 0.75',
        range: [0.5, 1.5, 0.05],
    })
    public resolutionScale: number = 1;

    private _renderTexture: RenderTexture | null = null;
    private _spriteFrame: SpriteFrame | null = null;

    protected onEnable(): void {
        this.createOrResizeTexture();
        screen.on('window-resize', this.onViewportResize, this);
        view.on('canvas-resize', this.onViewportResize, this);
    }

    protected onDisable(): void {
        screen.off('window-resize', this.onViewportResize, this);
        view.off('canvas-resize', this.onViewportResize, this);
        this.cleanupTexture();
    }

    private onViewportResize(): void {
        this.createOrResizeTexture();
    }

    private createOrResizeTexture(): void {
        if (!this.targetCamera || !this.displaySprite) return;

        const pixelSize = view.getVisibleSizeInPixel();
        const width = Math.max(1, Math.round(pixelSize.width * 0.5 * this.resolutionScale));
        const height = Math.max(1, Math.round(pixelSize.height * this.resolutionScale));

        if (!this._renderTexture) {
            const rt = new RenderTexture();
            rt.reset({ width, height });
            this._renderTexture = rt;

            const sf = new SpriteFrame();
            // 严禁动态渲染纹理进入动态图集（Dynamic Atlas），否则画面错乱或无法刷新
            sf.packable = false;
            sf.texture = rt;
            this._spriteFrame = sf;

            this.targetCamera.targetTexture = rt;
            this.displaySprite.spriteFrame = sf;
            // 注：部分 Creator 3.8 cc.d.ts 中 UIRenderer.updateMaterial 为 protected（可能触发 TS2445）；
            // 请以项目 temp/declarations/cc.d.ts 为准，若受保护可依赖重新赋值 spriteFrame 或调用 markForUpdateRenderData()
            this.displaySprite.markForUpdateRenderData();
        } else {
            this._renderTexture.resize(width, height);
            if (this._spriteFrame) {
                this._spriteFrame.reset(
                    {
                        texture: this._renderTexture,
                        rect: new Rect(0, 0, width, height),
                        originalSize: new Size(width, height),
                    },
                    false
                );
                this._spriteFrame.packable = false;
            }
            this.displaySprite.spriteFrame = this._spriteFrame;
            this.displaySprite.markForUpdateRenderData();
        }
    }

    private cleanupTexture(): void {
        // 先解除相机与 Sprite 对 RT 的引用，再执行 destroy()，防止悬空纹理报错
        if (this.targetCamera) {
            this.targetCamera.targetTexture = null;
        }
        if (this.displaySprite) {
            this.displaySprite.spriteFrame = null;
        }
        if (this._spriteFrame) {
            this._spriteFrame.destroy();
            this._spriteFrame = null;
        }
        if (this._renderTexture) {
            this._renderTexture.destroy();
            this._renderTexture = null;
        }
    }
}
```

> **平台提示**：使用 `RenderTexture` 时务必在目标平台（WebGL / 原生 Vulkan / Metal / 小游戏）验证画面上下方向；若某平台出现 Y 轴倒置，可按 `gfx` 后端特性处理 `sf.flipUVY`。

---

## 6. 分屏射线拾取与 3D→UI 坐标投影

### 6.1 按点击所属半屏选择相机生成射线

在双人分屏模式下，`event.getLocationX()` 是物理像素坐标（或屏幕窗口坐标，原点在左下角），`event.getUILocation().x` 是 UI 设计坐标（原点在左下角）。**必须先判定点击落在左半屏还是右半屏**，再用对应玩家相机调用 `screenPointToRay`：

```ts
import { Camera, EventTouch, geometry, PhysicsSystem, view } from 'cc';

const _tempRay = new geometry.Ray();

export function raycastHalfScreen(
    event: EventTouch,
    isSplitScreen: boolean,
    player1Camera: Camera,
    player2Camera: Camera
): { playerIndex: 0 | 1; hit: boolean } {
    const loc = event.getLocation(); // 物理/视口屏幕坐标，与 screenPointToRay 一致
    let playerIndex: 0 | 1 = 0;
    let targetCamera = player1Camera;

    if (isSplitScreen) {
        const visiblePixelWidth = view.getVisibleSizeInPixel().width;
        const isRightHalf = loc.x >= visiblePixelWidth * 0.5;
        playerIndex = isRightHalf ? 1 : 0;
        targetCamera = isRightHalf ? player2Camera : player1Camera;
    }

    targetCamera.screenPointToRay(loc.x, loc.y, _tempRay);
    const hit = PhysicsSystem.instance.raycastClosest(_tempRay);
    return { playerIndex, hit };
}
```

> **关键陷阱**：
> 1. `screenPointToRay` 接收的是**屏幕坐标**（`event.getLocation()`），**不要**误传 `event.getUILocation()`（两者在 DPR / 缩放下单位不同）。
> 2. 若需只拾取某个玩家自己的半屏按钮/拖拽，同时按 `touch.getID()` 记录归属，避免手指从左屏滑到右屏时串控。

### 6.2 3D 世界坐标投影到各自半屏 HUD（血条 / 名字牌）

```ts
import { Camera, Node, Vec3 } from 'cc';

const _uiPos = new Vec3();

export function updateOverheadHealthBar(
    playerCamera: Camera,
    worldAnchor: Node,
    hudContainer: Node,
    hpBarNode: Node
): void {
    // 引擎会根据 playerCamera.rect 自动换算到 hudContainer 局部坐标
    playerCamera.convertToUINode(worldAnchor.worldPosition, hudContainer, _uiPos);
    hpBarNode.setPosition(_uiPos);

    // 防止目标处于相机背面时血条反向镜像显示
    const forward = playerCamera.node.forward;
    const toTarget = Vec3.subtract(new Vec3(), worldAnchor.worldPosition, playerCamera.node.worldPosition);
    hpBarNode.active = Vec3.dot(forward, toTarget) > 0;
}
```

> 1P 角色头顶血条放在 `左屏HUD` 并由 `玩家1相机` 转换；2P 角色头顶血条放在 `右屏HUD` 并由 `玩家2相机` 转换。**切勿**用 1P 相机去转换 `右屏HUD` 中的标记。

---

## 7. 双人输入分流设计

### 7.1 键盘分流（1P `WASD` vs 2P 方向键）

| 玩家 | 移动键 | 常用动作键建议 | 说明 |
| --- | --- | --- | --- |
| **1P（左屏）** | `KeyCode.KEY_W / KEY_S / KEY_A / KEY_D` | `KEY_J / KEY_K / SPACE` | 左手区自然操作 |
| **2P（右屏）** | `KeyCode.ARROW_UP / ARROW_DOWN / ARROW_LEFT / ARROW_RIGHT` | `NUM_1 / NUM_2 / ENTER`（兼容小键盘与主键盘） | 右手区，避免与 1P 冲突 |

### 7.2 手柄分流（`GAMEPAD_CHANGE` / `GAMEPAD_INPUT`）

按 **`event.gamepad.deviceId`** 将物理手柄绑定到玩家槽位（`0` = 1P，`1` = 2P），断连时释放槽位：

```ts
import { EventGamepad, input, Input } from 'cc';

export class DualGamepadRouter {
    private readonly _deviceToPlayer = new Map<number, 0 | 1>();

    public register(): void {
        input.on(Input.EventType.GAMEPAD_CHANGE, this.onGamepadChange, this);
        input.on(Input.EventType.GAMEPAD_INPUT, this.onGamepadInput, this);
    }

    public unregister(): void {
        input.off(Input.EventType.GAMEPAD_CHANGE, this.onGamepadChange, this);
        input.off(Input.EventType.GAMEPAD_INPUT, this.onGamepadInput, this);
        this._deviceToPlayer.clear();
    }

    private onGamepadChange(event: EventGamepad): void {
        const device = event.gamepad;
        if (!device) return;
        if (device.connected) {
            this.assignSlot(device.deviceId);
        } else {
            this._deviceToPlayer.delete(device.deviceId);
        }
    }

    private onGamepadInput(event: EventGamepad): void {
        const device = event.gamepad;
        if (!device) return;
        const slot = this.assignSlot(device.deviceId);
        if (slot === null) return;
        const stick = device.leftStick.getValue();
        const moveX = stick.x;
        const moveY = stick.y;
        // 按 slot（0=1P，1=2P）派发给对应玩家控制器
        void moveX;
        void moveY;
    }

    private assignSlot(deviceId: number): 0 | 1 | null {
        const existing = this._deviceToPlayer.get(deviceId);
        if (existing !== undefined) return existing;
        const used = new Set(this._deviceToPlayer.values());
        if (!used.has(0)) {
            this._deviceToPlayer.set(deviceId, 0);
            return 0;
        }
        if (!used.has(1)) {
            this._deviceToPlayer.set(deviceId, 1);
            return 1;
        }
        return null;
    }
}
```

### 7.3 触屏左右半屏分流与多指 ID 追踪

触屏设备上必须用 **`touch.getID()`** 绑定归属半屏（`touch.getUILocation().x < view.getVisibleSize().width * 0.5` 为 1P，右侧为 2P）：
- `TOUCH_START`：根据 `touch.getUILocation().x` 与 `view.getVisibleSize().width * 0.5` 比较，将 `touchId → 0 | 1` 写入 `Map<number, 0 | 1>`；
- `TOUCH_MOVE`：只读取 `Map` 中已登记的归属玩家，**绝不**在滑动途中重新用 X 坐标判断（避免手指越界抢占另一名玩家输入）；
- `TOUCH_END` / `TOUCH_CANCEL`：必须删除对应 `touchId` 记录，防止多指锁死。

> 若双人同屏使用各自虚拟摇杆，直接把虚拟摇杆预制体放进 `左屏HUD` 和 `右屏HUD`，通过节点局部触摸事件也能天然隔离，但仍建议保留 `touchId` 状态清理。

---

## 8. 音频监听注意点（`AudioSource`）与上线检查清单

Cocos Creator 3.8.8 **没有内置 `AudioListener` 组件**（仅提供 `AudioSource`）。双相机分屏时切忌把 BGM 或全局环境音 `AudioSource` 同时挂在两台相机或两名玩家预制体上：

- [ ] **唯一全局音频源**：BGM 与全局环境音统一放在常驻根节点或单独的 `音频管理器` 节点上，只挂载一份 `AudioSource`；`玩家1相机` 与 `玩家2相机` 上**不要**重复挂载全局 `AudioSource`（以免双倍叠加音量或破音）。若项目确实需要基于双人中点的 3D 空间化衰减，可在支持 Web Audio 的平台自行维护 `AudioContext.listener` 或按距离手动调整 `AudioSource.volume` / 声像。
- [ ] **视口不互擦**：两台游戏相机 `rect` 严格不重叠（`0~0.5` 与 `0.5~1`），共享 UI 相机 `clearFlags = DEPTH_ONLY`，过场相机 `priority = 100` 且 `DEPTH_ONLY`。
- [ ] **层掩码隔离**：游戏相机排除 `UI_2D` 与自定义过场层；UI 相机仅渲染 `UI_2D`。
- [ ] **3D 视野校核**：已实测当前设计分辨率半屏（默认 `850×720`，`aspect ≈ 1.181`）下的水平视野不会遮挡操作目标。
- [ ] **百分比 `Widget` 校核**：在 `1700×720`、`1280×720`、`1680×720`、`1024×768`、`1152×720` 等比例下，左右 HUD 严格贴边中分且分割线居中，**零黑边**。
- [ ] **事件与 RT 清理**：`onDisable` 中成对注销 `input.off`、`screen.off('window-resize', ...)`、`view.off('canvas-resize', ...)`；若用了 `RenderTexture`，先置空 `targetTexture` 再 `destroy()`。
- [ ] **回切单人模式复位**：退出双人战斗返回大厅时，确认 `玩家1相机.rect` 已恢复为 `(0, 0, 1, 1)`、`玩家2相机.enabled = false`、`单屏HUD` 显示、`左屏HUD`/`右屏HUD`/`分屏分割线` 隐藏。

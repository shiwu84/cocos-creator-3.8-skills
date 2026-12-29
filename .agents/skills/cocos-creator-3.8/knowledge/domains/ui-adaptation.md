# Cocos Creator 3.8.8 多分辨率 UI 适配与防黑边指南

项目采用**通用可配置横屏设计分辨率**（通过 `settings/v2/packages/project.json` 与可选 `.cocos-skill.json` 的 `designResolution` 指定，**公司默认基准为 `1700×720`**），并以 **`Widget` + `SafeArea` + 动态适配策略** 实现零黑边、不拉伸、不裁切双人左右半屏 HUD 的全机型兼容方案。

左右半屏分屏视口与百分比 HUD 见 [split-screen.md](./split-screen.md)；过场遮罩满屏覆盖见 [scene-transition-persist.md](./scene-transition-persist.md)；核心架构与 WYSIWYG 原则见 [../core/core-architecture.md](../core/core-architecture.md)。

> **硬性规范提醒**：以下所有代码严格使用 `'cc'` 官方 3.8.8 模块导入，所有 `@property` 均含中文 `displayName` 与 `tooltip`，节点命名统一使用中文（标准 `Canvas`、`Camera` 除外）。禁止使用 `SHOW_ALL`（产生黑边）或 `EXACT_FIT`（画面变形）作为正式项目策略。

---

## 1. 设计分辨率配置（公司默认 `1700×720` 横屏）

### 1.1 编辑器与 `settings/v2/packages/project.json`

在 **项目设置 → 项目数据** 中配置设计分辨率（公司双人分屏项目默认为 `1700 × 720`；其他项目可通过 `.cocos-skill.json` 的 `designResolution` 显式覆盖），默认勾选 **`Fit Height`**（不勾选 `Fit Width`）。对应 `settings/v2/packages/project.json` 配置如下：

```json
{
  "general": {
    "designResolution": {
      "width": 1700,
      "height": 720,
      "fitWidth": false,
      "fitHeight": true
    }
  }
}
```

### 1.2 运行时动态切换策略（杜绝黑边且不裁切关键 2P HUD）

为什么仅靠单一静态 `fitHeight: true` 还不够？
以公司默认 `1700×720`（`aspect ≈ 2.361`）为例：
- 在比设计比例更宽的屏上，`fitHeight: true`（`FIXED_HEIGHT`）高度锁定 `720`，宽度按比例扩展，左右 HUD 贴边依然宽敞舒适、无黑边；
- 但在 **`1280×720`（16:9）**、**`1152×720`（16:10）** 或 **`1024×768`（4:3）** 上，如果继续锁高 `FIXED_HEIGHT`，可视逻辑宽度会小于设计宽度 `1700`，导致左右半屏关键 HUD 被裁出屏幕！

因此推荐 **按当前画布宽高比与项目设计比例 `designWidth / designHeight` 动态切换 `FIXED_HEIGHT` / `FIXED_WIDTH`**：

- 当 **`screenRatio >= designWidth / designHeight`（比设计比例更宽）** → 使用 `ResolutionPolicy.FIXED_HEIGHT`（锁高 `designHeight`，宽 ≥ `designWidth`）；
- 当 **`screenRatio < designWidth / designHeight`（比设计比例更窄/方）** → 使用 `ResolutionPolicy.FIXED_WIDTH`（锁宽 `designWidth`，高 > `designHeight`）。

这样**所有横屏比例下可视区域始终满足 `width >= designWidth` 且 `height >= designHeight`，既零黑边，又绝不裁切双人左右半屏 HUD！**

---

## 2. `ResolutionPolicy` 五种策略对比

| 策略 | 缩放方式 | 黑边 | 畸变 | 是否裁切设计区 | 推荐度 |
| --- | --- | --- | --- | --- | --- |
| **`FIXED_HEIGHT`** | 高度固定 `designHeight`（默认 `720`），宽度按屏幕比例伸缩 | 无 | 无 | 窄屏（`< designRatio`）裁左右 | 宽屏（`≥ designRatio`）推荐 |
| **`FIXED_WIDTH`** | 宽度固定 `designWidth`（默认 `1700`），高度按屏幕比例伸缩 | 无 | 无 | 宽屏（`> designRatio`）裁上下 | 窄屏（`< designRatio`）推荐 |
| **`NO_BORDER`** | 等比放大直到铺满全屏 | 无 | 无 | 任意非目标比例都可能裁切一边 | 仅纯全屏背景/展示图考虑，不适合紧贴边 UI |
| **`SHOW_ALL`** | 等比缩小以装下整个设计区 | **有黑边** | 无 | 无 | **严禁使用**（黑边破坏沉浸感） |
| **`EXACT_FIT`** | 独立拉伸 X/Y 轴铺满全屏 | 无 | **严重拉伸畸变** | 无 | **严禁使用** |

---

## 3. `Widget` 完整使用指南

### 3.1 绝对像素（`px`）vs 百分比（`%`）

| 场景 | 推荐单位 | 示例 |
| --- | --- | --- |
| 图标/按钮距屏幕边缘固定安全留白 | 绝对像素（`isAbsolute* = true`） | `left = 24px`、`top = 20px` |
| 全屏背景、遮罩、铺满容器 | 绝对像素四边 `0` | `left/right/top/bottom = 0px` |
| **双人左右半屏 HUD 容器** | **混合百分比** | `左屏HUD`：`left = 0px`、`right = 50%`（`isAbsoluteRight = false, right = 0.5`）<br>`右屏HUD`：`left = 50%`（`isAbsoluteLeft = false, left = 0.5`）、`right = 0px` |
| 居中分割线 | `horizontalCenter` + 上下贴边 | `isAlignHorizontalCenter = true, horizontalCenter = 0`，`top = 0px, bottom = 0px` |

### 3.2 `Widget.AlignMode` 三种模式与冲突规避

| 模式 | 触发时机 | 性能开销 | 与代码 `setPosition` / `tween` 冲突？ | 适用场景 |
| --- | --- | --- | --- | --- |
| `ONCE` | 节点启用时执行一次，随后自动停止更新 | 最低 | 不冲突（执行完即松手） | 启动定位后需要自由飞入/震动/拖拽的节点 |
| **`ON_WINDOW_RESIZE`**（推荐默认） | 初始化及窗口/画布尺寸变化时重算 | 低 | 仅在窗口 resize 时会覆盖位置 | 绝大部分静态 HUD、面板、背景、左右半屏容器、过场遮罩 |
| `ALWAYS` | **每一帧都强制重算并覆盖位置/尺寸** | 最高 | **严重冲突！** 代码 `setPosition`、位置 `tween` 会瞬间被拉回抖动 | 仅用于每帧尺寸都在动态变化的弹性父子联动布局 |

> **黄金做法（避免 `Widget` 打架）**：
> 1. **绝对不要**在 `AlignMode.ALWAYS` 节点上用代码调用 `setPosition`、`setContentSize` 或播放位置/尺寸 `tween`；
> 2. 若某 HUD 既要贴边适配窗口变化、又要播放入场滑入动画：**外层建一个空包装节点挂 `Widget`（`ON_WINDOW_RESIZE`），内层子节点不挂 `Widget` 专门承载 `tween` 动画！**
> 3. **同一帧读取节点尺寸/位置陷阱**：刚修改 `Widget` 参数、刚切换 `active` 或刚执行 `view.setDesignResolutionSize` 的同一帧，节点坐标尚未刷新；若需立即读取准确宽高或同步子布局，主动调用 **`widget.updateAlignment()`**。

---

## 4. `SafeArea` 刘海屏与挖孔屏分层模式

在异形屏（刘海、灵动岛、挖孔、底部手势条）上，**切勿把 `SafeArea` 直接挂在全屏背景或过场遮罩上**，否则左右/上下会露出黑条或空白带！必须拆分为两层：

```text
Canvas（默认 1700×720）
├── Camera                  # UI 相机（仅渲染 UI_2D，clearFlags = DEPTH_ONLY）
├── 全屏背景                # 【在 SafeArea 外部】Widget 四边 0px（ON_WINDOW_RESIZE），全出血铺满整个屏幕！
└── 安全区域                # 【挂 SafeArea 组件】自动缩进避开刘海/圆角/手势条
    ├── 单屏HUD             # 菜单按钮、标题、设置图标（均在安全区内，绝不被挖孔遮挡）
    ├── 左屏HUD             # 1P 血条/得分/按键（百分比 Widget: left=0, right=0.5）
    ├── 右屏HUD             # 2P 血条/得分/按键（百分比 Widget: left=0.5, right=0）
    └── 分屏分割线          # （视觉上若希望贯穿全出血边缘，也可将其移到 安全区域 外）
```

> **细节提醒**：
> - `全屏背景` 贴图或底色尺寸建议按 `1680×960` 级别的出血比例设计（或使用 `Sprite` 九宫格 / 拉伸覆盖），确保 `21:9` 和 `4:3` 都没边缘裁切缝隙。
> - `过场遮罩`（见 [scene-transition-persist.md](./scene-transition-persist.md)）同样必须放在 `SafeArea` 外部（独立 `过场画布`），四边 `Widget = 0px`，覆盖刘海区域无漏光。

---

## 5. `screen` 与 `view` Resize 监听与对称清理

在桌面浏览器拖拽窗口、移动设备旋转横屏、小游戏分屏/折叠屏展开时，务必对称注册与注销 `screen.on('window-resize', ...)` 与 `view.on('canvas-resize', ...)`，并确保使用 `onEnable` / `onDisable` 配对清理，避免节点销毁后继续收到回调。

```ts
import {
    _decorator,
    Component,
    Node,
    ResolutionPolicy,
    screen,
    view,
    Widget,
} from 'cc';
const { ccclass, property } = _decorator;

@ccclass('多分辨率动态适配')
export class DynamicResolutionAdapter extends Component {
    @property({
        displayName: '设计宽度',
        tooltip: '项目横屏基准设计宽度（公司默认 1700）',
    })
    public designWidth: number = 1700;

    @property({
        displayName: '设计高度',
        tooltip: '项目横屏基准设计高度（默认 720）',
    })
    public designHeight: number = 720;

    @property({
        type: [Node],
        displayName: '需立即对齐节点',
        tooltip: '策略切换后需要在同帧调用 updateAlignment 刷新布局的容器节点',
    })
    public alignTargets: Node[] = [];

    private _lastPolicy: number = -1;

    protected onEnable(): void {
        this.applyDynamicPolicy();
        screen.on('window-resize', this.onResize, this);
        view.on('canvas-resize', this.onResize, this);
    }

    protected onDisable(): void {
        screen.off('window-resize', this.onResize, this);
        view.off('canvas-resize', this.onResize, this);
    }

    private onResize(): void {
        this.applyDynamicPolicy();
    }

    private applyDynamicPolicy(): void {
        const frame = screen.windowSize;
        if (frame.width <= 0 || frame.height <= 0) return;

        const designRatio = this.designWidth / this.designHeight; // 默认 1700 / 720 ≈ 2.361
        const screenRatio = frame.width / frame.height;

        // 宽于或等于设计比例锁高（宽可扩展，不裁切不留黑边）；
        // 窄于设计比例锁宽（高可扩展，保证双人左右 HUD 完整可见）
        const policy =
            screenRatio >= designRatio
                ? ResolutionPolicy.FIXED_HEIGHT
                : ResolutionPolicy.FIXED_WIDTH;

        if (policy !== this._lastPolicy) {
            this._lastPolicy = policy;
            view.setDesignResolutionSize(this.designWidth, this.designHeight, policy);
        }

        // 若当帧有代码需要立即读取新布局尺寸，同步触发 Widget 刷新
        for (const target of this.alignTargets) {
            target?.getComponent(Widget)?.updateAlignment();
        }
    }
}
```

> **提示**：上述动态策略也可与 [SplitScreenController.ts](../../examples/SplitScreenController.ts) 集成在同一个常驻/场景控制器中，但**同一项目只保留一处调用 `view.setDesignResolutionSize`**，防止两个脚本相互覆盖造成 resize 震荡。若希望 Web 浏览器缩放时画布自动跟随，可在入口保持 `view.resizeWithBrowserSize(true)`（Creator 3.8 默认启用）。

---

## 6. 多比例 WYSIWYG 防黑边验证清单

在提交 UI 或分屏场景前，在 Cocos Creator 编辑器模拟视图或浏览器 DevTools 响应式预览中逐一检查以下典型横屏比例（以公司默认 `1700×720` 为例）：

| 分辨率 | 比例 | 预期策略 | 可视逻辑尺寸（约） | 必查验收项 |
| --- | --- | --- | --- | --- |
| **`1700×720`** | `≈2.36:1` | `FIXED_HEIGHT` | `1700 × 720` | 基准图 1:1 匹配；`左屏HUD`/`右屏HUD` 各占 `850×720`，分割线严丝合缝居中 |
| **`1280×720`** | `16:9` | `FIXED_WIDTH` | `1700 × 956` | `全屏背景` 与 `过场遮罩` 上下铺满**零黑边**；左右半屏 HUD 完整可见不被裁切 |
| **`1680×720`** | `21:9` | `FIXED_WIDTH` | `1700 × 729` | 零黑边；两侧 HUD 贴各自外边无悬浮漂移；分割线仍在正中 |
| **`1024×768`** | `4:3` | `FIXED_WIDTH` | `1700 × 1275` | `全屏背景` 与 `过场遮罩` 上下铺满**零黑边**；关键左右半屏按钮与血条完整可见 |
| **`1152×720`** | `16:10` | `FIXED_WIDTH` | `1700 × 1063` | 无黑边、无文本重叠、弹窗居中且高度不溢出 |

附加验收项：
- [ ] 全工程 `settings/v2/packages/project.json` 已确认与目标设计分辨率（公司默认 `1700×720`，或其他项目在 `.cocos-skill.json` 中配置的 `designResolution`）一致，未使用 `SHOW_ALL` 或 `EXACT_FIT`。
- [ ] 所有静态 UI、`Widget`、`SafeArea`、背景节点均在 `.scene`/`.prefab` 中所见即所得配置，未在脚本内用 `new Node()` 拼装静态界面。
- [ ] 存在刘海/挖孔模拟时，`全屏背景` 与 `过场遮罩` 仍铺满异形区边缘，而 `左屏HUD`、`右屏HUD` 与 `单屏HUD` 的可交互控件全部处于 `安全区域` 内。
- [ ] 没有任何 `AlignMode.ALWAYS` 节点被脚本每帧 `setPosition` 或 `tween` 改动位置/尺寸。
- [ ] `onDisable` 中已成对调用 `screen.off('window-resize', ...)` 与 `view.off('canvas-resize', ...)`。

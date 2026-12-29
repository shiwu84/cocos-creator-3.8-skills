# UI Draw Call 合批优化实战手册（Cocos Creator 3.8.8）

本手册面向 **双人左右半屏（公司默认 `1700×720`，即 `850×720` × 2）** 项目，拆解 `Batcher2D` 打断合批的根因、分层树重构模板、`Label.CacheMode` 选型、`DynamicAtlasManager` 边界、`UIOpacity` 开销与 `BATCHER2D_MEM_INCREMENT` 调优协议。

关联手册：[渲染管线与性能统计](../domains/render-pipeline.md) · [左右半屏分屏](../domains/split-screen.md) · [多分辨率适配](../domains/ui-adaptation.md) · [Effect 与材质](../domains/effect-material.md) · [工程硬规则](../core/rules.md)

---

## 1. `Batcher2D` 合批打断条件速查矩阵

Cocos Creator 3.8.8 的 2D UI 渲染按**场景树深度优先遍历顺序**提交顶点到 `Batcher2D`。只要相邻两个可渲染组件（`UIRenderer`）任一关键状态不一致，引擎就会**切分新批次（+1 Draw Call）**：

| 打断维度 | 典型触发场景 | 是否打断合批 | 根治方案 |
| --- | --- | --- | --- |
| **纹理 / 图集** | 两个 `Sprite` 采样不同散图或不同 `SpriteAtlas`（且未进动态图集） | 是 | 静态小图打进同一 `AutoAtlas`；散图满足条件时交由 `DynamicAtlasManager` 合并 |
| **材质 / 混合状态** | 自定义 `.mtl`、置灰（`grayscale = true`）、不同 `blendSrc`/`blendDst` | 是 | 仅对需要特效的节点挂载自定义材质；同效果共享同一 `Material` 实例 |
| **模板遮罩（`Mask`）** | `Mask` 启停自带 **Stencil 写入 + 内容绘制 + Stencil 恢复**（至少 3 个 Draw Call 起） | 是 | 少用多层嵌套 `Mask`；矩形裁剪优先 `Mask.Type.GRAPHICS_RECT`，能用预切圆角图替代就不用 `Mask` |
| **矢量绘制（`Graphics`）** | 穿插在 `Sprite` / `Label` 之间的 `Graphics` 框线或血条 | 是 | 把 `Graphics` 集中放到独立层或用九宫格 `Sprite` 替代简单矩形/分割线 |
| **文本字体与缓存模式** | 系统字体 vs TTF vs BMFont 切换；`CacheMode.NONE` vs `BITMAP` vs `CHAR` 穿插 | 是 | 统一同屏文本字体；将静态/高频文本分层放置；图标与数字尽量用同图集 BMFont |
| **节点层级交错** | `背景 → 图标 → 文本 → 背景 → 图标 → 文本`（双人分屏最常见杀手！） | 是（严重倍增） | 按 **“底板层 → 图标层 → 文本层 → 特效层”** 分层重构渲染顺序 |
| **顶点数超出单批上限** | 超大列表/大量 `Label` 触发 `MeshBuffer` 扩容或切批 | 是 | 视实测评估上调宏 `BATCHER2D_MEM_INCREMENT`（见第 6 节） |
| **`UIOpacity` / 节点变换** | 仅修改节点位移、旋转、缩放或 `UIOpacity`（未切换材质/纹理） | 通常不打断（仍占顶点乘色） | 但避免在大量静态子节点上套多层 `UIOpacity` 造成无谓递归（见第 5 节） |
| **Spine / 粒子穿插** | `sp.Skeleton`、`ParticleSystem2D` 夹在 UI 之间 | 是 | 将角色骨骼与粒子放在独立容器层，不要插进 `Sprite`/`Label` 列表中间 |

---

## 2. 双人左右半屏分层树重构（消除双倍 Draw Call）

双人分屏最常见的误区是把 `左屏HUD` 和 `右屏HUD` 做成两棵**按业务卡片打包**的子树，导致渲染顺序在左、右屏来回切换贴图与字体，Draw Call 直接翻倍。

### 2.1 重构前（交错层级，约 14~20+ Draw Call）

```text
Canvas（默认 1700×720）
├── 左屏HUD (Widget: left=0, right=50%)
│   ├── 玩家1血条底板 (图集A)       # DC 1
│   ├── 玩家1头像 (散图P1)          # DC 2 (打断)
│   ├── 玩家1名字文本 (TTF NONE)    # DC 3 (打断)
│   ├── 玩家1技能底板 (图集A)       # DC 4 (打断)
│   └── 玩家1得分文本 (TTF NONE)    # DC 5 (打断)
└── 右屏HUD (Widget: left=50%, right=0)
    ├── 玩家2血条底板 (图集A)       # DC 6 (打断！回到图集A)
    ├── 玩家2头像 (散图P2)          # DC 7 (打断)
    ├── 玩家2名字文本 (TTF NONE)    # DC 8 (打断)
    ├── 玩家2技能底板 (图集A)       # DC 9 (打断)
    └── 玩家2得分文本 (TTF NONE)    # DC 10 (打断)
```

### 2.2 重构后（同材质同图集分层，压缩至约 3~4 Draw Call）

在**编辑器内**按渲染材质把 `左屏HUD` 与 `右屏HUD` 拆为“逻辑定位保持不变、视觉按层合并”的节点树（保持全屏 `Widget` 四边 `0`，各层内部子节点仍按各自半屏锚点或 `Widget` 对齐，且**严格遵守 WYSIWYG 在 `.scene`/`.prefab` 中摆放**）：

```text
Canvas（默认 1700×720）
├── 全屏背景                              # SafeArea 外层，Widget 四边 0
├── 安全区域                              # 挂载 SafeArea
│   ├── UI合批底板层 (图集A)               # DC 1：双屏全部血条框、技能底板、面板底图一次合批
│   │   ├── 玩家1血条底板
│   │   ├── 玩家1技能底板
│   │   ├── 玩家2血条底板
│   │   ├── 玩家2技能底板
│   │   └── 分屏分割线 (优先放入图集A的九宫格/纯白拉伸 Sprite)
│   ├── UI合批图标层 (图集A 或 动态图集)    # DC 1（同图集A时甚至合并进 DC 1！）
│   │   ├── 玩家1头像
│   │   ├── 玩家1技能图标
│   │   ├── 玩家2头像
│   │   └── 玩家2技能图标
│   └── UI合批文本层 (同字体 + 同 CacheMode) # DC 2：左右屏所有 HUD 文本一次合批
│       ├── 玩家1名字文本
│       ├── 玩家1得分文本
│       ├── 玩家2名字文本
│       └── 玩家2得分文本
└── UI遮罩与弹窗层 (仅打开弹窗时 active)     # 平时隐藏，零常驻 Draw Call
```

> **WYSIWYG 实践建议**：如果左右屏需要整体一起显隐（例如菜单态切双人战斗态），无需放弃分层——保持 `UI合批底板层` / `UI合批图标层` / `UI合批文本层` 的显隐开关，或在战斗态使用独立 `双人战斗HUD` 预制体按层组织节点，切回单人时统一 `active = false`。
> **进阶注意**：双人半屏若仍需严格保留 `左屏HUD` / `右屏HUD` 两套独立编辑容器（方便美术拖拽），则**至少确保单个半屏容器内部**严格按“底板 → 图标 → 文本”分组，避免卡片内图文交替；实测 Draw Call 成为瓶颈时再拍平为跨半屏分层结构。

---

## 3. `Label.CacheMode` 选型与 3.8.8 描边/阴影限制

Creator 3.8.8 已废弃独立的描边/阴影组件，统一使用 `Label` 内置属性（`enableOutline`、`outlineColor`、`outlineWidth`、`enableShadow`、`shadowColor`、`shadowOffset`、`shadowBlur`）。**选错 `CacheMode` 是合批爆炸或特效失效的高频原因**：

| 模式 | 渲染机制 | 能否与不同文案合批 | 显存 / 纹理开销 | 适用场景 | 3.8.8 描边/阴影兼容性 |
| --- | --- | --- | --- | --- | --- |
| **`NONE`**（默认） | 每个 `Label` 单独生成一张离屏 `Canvas` 纹理 | **否**（每个独立 `Label` 占 1 Draw Call） | 随文本数量线性增长 | 大段说明、超低频变化文本、需精细排版的富样式标题 | **支持** `enableOutline` / `enableShadow` |
| **`BITMAP`** | 将当前文本光栅化到纹理并**尝试参与动态图集合批** | **满足 `maxFrameSize` 与动态图集开启时可合批** | 中（每段不同文本占图集一格；高频改字易塞满动态图集） | 静态按钮文字、固定玩家名、很少改动的 HUD 标签 | **支持** `enableOutline` / `enableShadow` |
| **`CHAR`** | **按单字符**缓存到全局字符图集（固定大小共享贴图） | **是**（多个 `CHAR` 文本天然合批） | 低且有上限（但满图集后触发清理或截断） | **高频跳动数字、倒计时、伤害飘字、大量短文本**（需无描边/阴影或改用 BMFont） | **不兼容 / 效果缺失！** 官方规则：开启 `enableOutline` / `enableShadow` 的 `Label` **避免使用 `CacheMode.CHAR`** |

> **关键坑点**：
> - `Label.CacheMode.CHAR` 下若直接打开 `label.enableOutline = true` 或 `label.enableShadow = true`，会出现描边/阴影不生效、边缘裁切或显示异常。需要带描边/阴影的高频跳动得分与倒计时，优先二选一：
>   1. 使用 **BMFont 位图字体**（导出时自带描边与阴影，合批最优、零运行时光栅化）；
>   2. 使用 **`BITMAP` + 适中字号**（并控制频繁变化文本数量，防止撑爆动态图集）或仅对静态标题使用 `NONE` / `BITMAP`。
> - 迁移提醒：禁止使用已废弃的旧 2.x/3.x 独立描边/阴影组件，统一查 [3.8.8 API 核验与迁移](../core/api-3.8.8.md)。

---

## 4. `DynamicAtlasManager` 配置边界与 `packable = false`

动态图集（`DynamicAtlasManager.instance`）会在运行时把散碎小图合并到大纹理中。**但它在小游戏/原生平台默认常常是关闭的**，原因是开启必须保留 CPU 侧原始像素缓存。

### 4.1 核心参数与前置条件

| 属性 / 宏 | 3.8.8 默认常见值 / 语义 | 实战建议 |
| --- | --- | --- |
| `macro.CLEANUP_IMAGE_CACHE` | Web 默认部分开启/小游戏与原生常为 `true` | **必须设为 `false`** 动态图集才能读取源像素合批；开启前务必评估小游戏 RAM 预算 |
| `DynamicAtlasManager.instance.enabled` | 随平台默认开关 | 若需强开，**必须在脚本最顶层（引擎初始化前、类定义之外）**设置 |
| `DynamicAtlasManager.instance.maxFrameSize` | 默认 `512`（px） | 仅宽与高都 `<= maxFrameSize` 的散图会进入动态图集；大图背景别调高它 |
| `DynamicAtlasManager.instance.textureSize` | 默认 `2048`（px） | 内存敏感小游戏建议 `1024`，减少单张空闲浪费 |
| `DynamicAtlasManager.instance.maxAtlasCount` | 默认 `5` | 限制上限防止无限扩张显存；切场景后按需 `reset()` |

> **严重误区**：把 `macro.CLEANUP_IMAGE_CACHE = false` 或 `DynamicAtlasManager.instance.enabled = true` 写在组件 `onLoad()` / `start()` 里通常**太晚**，启动期已加载的纹理不会重新入池。正确做法是在入口脚本模块顶层配置（**先权衡内存**，小游戏通常更推荐编辑器静态 `AutoAtlas` + 保持 `CLEANUP_IMAGE_CACHE = true`）。

### 4.2 程序化纹理与 `RenderTexture` 必须设 `packable = false`

以下 `SpriteFrame` **严禁**进入动态图集，否则会引发 `texSubImage2D` 报错、画面错乱或无法每帧刷新：

- `RenderTexture` 分屏输出帧（见 [左右半屏分屏](../domains/split-screen.md)）；
- `Texture2D.uploadData(...)` 运行时写入的像素数组（见 [Effect 与材质](../domains/effect-material.md)）；
- 远程动态下载的超大头像、截屏纹理或频繁变更内容的离屏缓冲。

```ts
import { Sprite, SpriteFrame, Texture2D } from 'cc';

export function bindNonPackableFrame(sprite: Sprite, texture: Texture2D): SpriteFrame {
    const frame = new SpriteFrame();
    frame.texture = texture;
    // 关键：禁止动态图集打包，避免程序化/RT 纹理异常或 texSubImage2D 报错
    frame.packable = false;
    sprite.spriteFrame = frame;
    return frame;
}
```

---

## 5. `UIOpacity` 嵌套乘积 vs `Sprite.color` Alpha

| 对比维度 | `UIOpacity` 组件 | `Sprite.color` / `Label.color` 的 `a` 通道 |
| --- | --- | --- |
| 作用范围 | 整棵子树（父节点 `opacity` 会**逐层相乘**传给所有子节点） | 仅当前单个 `UIRenderer` |
| 运行时开销 | 子节点较多时每帧/脏标记需递归计算最终不透明度乘积 | 直接写入当前组件顶点色，无子树遍历 |
| 适用场景 | 整块面板/过场遮罩（如 `过场遮罩`）整体淡入淡出 | 单个图标闪烁、单个血条透明渐变、粒子/按钮微调 |
| 常见陷阱 | 多层嵌套 `UIOpacity`（如父 180 × 子 180 ≈ 127）造成视觉暗淡且难以排查 | 对含多个子节点的面板仅改背景 `Sprite.color.a`，子节点不会跟随淡出 |

**优化准则**：
1. 静态永远是 `255` 的节点**不要**顺手挂 `UIOpacity`；
2. 淡入淡出只挂在最外层**单一动画容器**（例如 `过场遮罩`），避免祖父/父/子三层都挂；
3. 列表项或大量散落图标只需自身透明变化时，优先直接改 `Sprite.color`（克隆后赋值或缓存 `Color` 对象减少 GC）。

---

## 6. `BATCHER2D_MEM_INCREMENT` 调优与 `profiler` 前后对比协议

### 6.1 认识 `BATCHER2D_MEM_INCREMENT`

在 Creator 3.8.8 中，`项目设置 → 宏配置 → BATCHER2D_MEM_INCREMENT` 控制 `Batcher2D` 单块 `MeshBuffer` 的内存步长（单位：**KB**，默认通常为 **`144`** KB）。当单批 2D 顶点数超过当前步长容量时，引擎会被迫切分新批次并额外分配缓冲。

顶点容量估算公式（供排查容量上限用；`vfmtPosUvColor` 每个顶点占 `9 个 float × 4 字节 = 36 字节`，默认 `144 KB ≈ 4096` 顶点）：

$$\text{vCount} = \left\lfloor \frac{\text{BATCHER2D\_MEM\_INCREMENT} \times 1024}{9 \times 4} \right\rfloor$$

- **调优原则**：**先分层重构与合图，最后才考虑上调此宏**！只有当 `profiler` 明确显示同一图集/同材质且无 `Mask` 穿插仍被强制拆分，或控制台出现扩容告警时，再按 `144 → 256 → 512`（单位 KB）小步试调，并在小游戏真机核对内存增长（官方建议严控上限，避免无意义静态开销）。

### 6.2 诊断辅助脚本模板（符合 3.8.8 规范）

```ts
import { _decorator, Component, DynamicAtlasManager, macro, profiler } from 'cc';
import { DEBUG } from 'cc/env';

const { ccclass, property } = _decorator;

@ccclass('合批诊断面板')
export class BatchingDiagnostics extends Component {
    @property({ displayName: '开启性能统计', tooltip: '仅在调试包下自动调用 profiler.showStats() 显示 Draw Call 与三角面' })
    public showStatsInDebug: boolean = true;

    @property({ displayName: '记录动态图集快照', tooltip: '启动时输出当前平台 DynamicAtlasManager 与 BATCHER2D 宏状态' })
    public logAtlasStatus: boolean = true;

    protected start(): void {
        if (DEBUG && this.showStatsInDebug) {
            profiler.showStats();
        }
        if (DEBUG && this.logAtlasStatus) {
            const atlasMgr = DynamicAtlasManager.instance;
            console.info('[合批快照]', {
                dynamicAtlasEnabled: atlasMgr.enabled,
                maxFrameSize: atlasMgr.maxFrameSize,
                textureSize: atlasMgr.textureSize,
                maxAtlasCount: atlasMgr.maxAtlasCount,
                cleanupImageCache: macro.CLEANUP_IMAGE_CACHE,
                batcher2dMemIncrementKB: macro.BATCHER2D_MEM_INCREMENT,
            });
        }
    }

    protected onDestroy(): void {
        if (DEBUG && this.showStatsInDebug) {
            profiler.hideStats();
        }
    }
}
```

### 6.3 标准化 Before / After 验收协议

每次进行 UI 合批重构，固定同一设备、同一 `gfxAPI`、关闭多余后台应用，按以下表格记录**单人全屏 (`1700×720`)** 与 **双人左右半屏 (`850×720` × 2)** 两组数据：

| 指标 | 优化前（单人） | 优化后（单人） | 优化前（双人分屏） | 优化后（双人分屏） | 记录口径 |
| --- | --- | --- | --- | --- | --- |
| **Draw Call（UI 部分）** | 填实测 | 填实测 | 填实测 | 填实测 | 暂时隐藏 3D/世界相机读数最准 |
| **Triangle / Vertices** | 填实测 | 填实测 | 填实测 | 填实测 | `profiler.showStats()` |
| **Frame time (ms) P50/P95** | 填实测 | 填实测 | 填实测 | 填实测 | 预热 10 秒后采样（正式发布包复测） |
| **Texture 内存 (MiB)** | 填实测 | 填实测 | 填实测 | 填实测 | `device.memoryStatus.textureSize / 1048576` |
| **多比例视觉回归** | 过 / 挂 | 过 / 挂 | 过 / 挂 | 过 / 挂 | `1700×720` / `1280×720` / `1680×720` / `1024×768` / `1152×720` |

> **深度逐次 Draw Call 抓帧**：HTML5 与微信小游戏需要定位具体是哪一个节点打断批次时，配合商店插件 `cocos-profiler-p0`（步骤见 [构建与平台验收](../domains/build-platform-verify.md)），并确认左下角统计面板未遮挡 `左屏HUD` 关键按钮。

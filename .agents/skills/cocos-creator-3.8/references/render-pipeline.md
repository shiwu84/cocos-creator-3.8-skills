# Cocos Creator 3.8.8 渲染管线、动态网格与性能统计参考

本文梳理 **Cocos Creator 3.8.8** 的 Custom Render Pipeline（CRP）与 Builtin/Legacy 管线选型、3.8.8 新增的离屏 MSAA / Render Pass 自动合并 / `BATCHER2D_MEM_INCREMENT`、动态网格更新、GFX/RHI 设备能力探测以及 `profiler` 性能验收方法，重点适配 **`1280×720` 横屏双人左右半屏（各 `640×720`）** 场景。

## 1. Custom Render Pipeline（CRP）vs Builtin/Legacy 管线

在 Creator 3.8.8 中，项目通过 `项目设置 → 功能裁剪 → 渲染管线` 选择 `custom-pipeline`（CRP）或 `legacy-pipeline`（Builtin），并通过 `CUSTOM_PIPELINE_NAME` 指定注册的管线名。公开 API 通过 `import { rendering } from 'cc'` 暴露。

| 维度 | Builtin / Legacy 管线 | Custom Render Pipeline（CRP） |
| --- | --- | --- |
| 扩展方式 | 定制较重，主要靠材质 Pass 与默认阶段 | 基于 `rendering.PipelineBuilder` 编排 Pass、附件与后处理图 |
| **3.8.8 新特性** | 基础支持 | 支持 **Render Pass 自动合并** 与 **WebGL2/WebGPU 离屏 MSAA** |
| 后处理接入 | 需自建多相机/RT 流程 | 内建 `PostProcessBuilder` / `blit-screen.effect`（`#pragma rate inputTexture pass`） |
| 适用场景 | 轻量 2D / 极简 3D 项目，包体敏感 | 需要后处理、多相机分屏合批优化、定制着色阶段的项目 |

### CRP 三种常见扩展模式

1. **在后处理链增加滤镜**：编写带 `post-process` Pass 且读取 `inputTexture` 的 `.effect`（详见 [effect-material.md](./effect-material.md)），交由启用的 `BlitScreen` 设置调用，确保读写纹理分离。
2. **扩展内置管线 Pass**：参考引擎内置 `builtin-pipeline-pass` 模式，在 `configCamera` 判断相机与设备能力、在 `windowResize` 声明带窗口 ID 的临时目标、在 `setup` 读取上一输出并提交新输出（禁用时直通上一输出）。
3. **整套注册自定义管线**：使用独有名称调用 `rendering.setCustomPipeline('GameForward', builder)`，并在项目配置填写同名 `CUSTOM_PIPELINE_NAME`，确保注册脚本在首场景前加载。

**调试与空画面排查顺序**：
在 `builder.setup` 添加一次性日志确认命中（若名称未注册引擎会尝试回退 `Forward`）。若 Pass 执行但画面空白，按序排查：`相机与窗口 → 输入输出资源名 → 尺寸与像素格式 → pass/phase 与 effect 布局 → load/store 操作 → 视口（双人分屏 Rect） → UI 叠加`。验收至少覆盖开关切换、双相机分屏与窗口 resize、切场景卸载重进。

## 2. Cocos Creator 3.8.8 核心渲染优化特性

### 2.1 WebGL2 与 WebGPU 离屏 MSAA

- Creator 3.8.8 正式为 **WebGL2 与 WebGPU** 增加了**离屏 MSAA（Multisample Anti-Aliasing）** 支持，可显著改善带后处理或 `RenderTexture` 分屏（如 `640×720` 双视口）的几何锯齿。
- 开启前须评估移动浏览器与小游戏宿主带宽开销：低端机型或软件渲染下提供降级关闭选项，并在切换后确认颜色/深度附件格式兼容。

### 2.2 Render Pass 自动合并（Auto-Merge）

- 3.8.8 的 CRP 优化了 Render Pass 调度，支持自动合并兼容的相邻 Render Pass，减少 Tile-based GPU（移动设备）的 load/store 带宽消耗。
- **最佳实践**：在 `1280×720` 左右半屏双相机架构下，保持两台主相机输出到同一主缓冲且尺寸/格式/MSAA 设置一致，避免不必要地插入全屏中间附件打断自动合并；后处理确实需要分离纹理时控制 Pass 数量。

### 2.3 Batcher2D 与 `BATCHER2D_MEM_INCREMENT`

- Creator 3.8.8 提升了 **Batcher2D 单批最大顶点数** 支持。
- 对于 `1280×720` 双人 HUD（如双份状态条、大量描边/阴影 `Label`、列表与粒子），若控制台提示 Batcher2D 缓冲扩容或合批频繁切分，可在 **`项目设置 → 宏配置 → BATCHER2D_MEM_INCREMENT`**（单位：KB）适当上调内存步长。
- 调大前先用 `profiler.showStats()` 观察实际 Draw Call 与顶点峰值，避免无意义抬高静态内存占用。

## 3. 运行时动态网格更新

需要运行时形变（如拖尾、水面、动态切割网格、地形块）时，使用 `utils.MeshUtils.createDynamicMesh` 预分配上限容量，避免每帧新建 Mesh：

```ts
import { _decorator, Component, gfx, Mesh, MeshRenderer, utils, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('动态网格示例')
export class DynamicMeshDemo extends Component {
    @property({ type: MeshRenderer, displayName: '网格渲染器', tooltip: '承载动态生成或形变网格的 MeshRenderer 组件' })
    public targetRenderer: MeshRenderer | null = null;

    @property({ displayName: '最大顶点数', tooltip: '动态网格预分配的顶点容量上限' })
    public maxVertices = 16;

    @property({ displayName: '最大索引数', tooltip: '动态网格预分配的三角形索引容量上限' })
    public maxIndices = 24;

    private dynamicMesh: Mesh | null = null;
    private positions = new Float32Array([
        -1, -1, 0,
         1, -1, 0,
         1,  1, 0,
        -1,  1, 0,
    ]);
    private indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    private minPos = new Vec3(-2, -2, -1);
    private maxPos = new Vec3(2, 2, 1);

    protected start(): void {
        if (!this.targetRenderer) return;
        this.dynamicMesh = utils.MeshUtils.createDynamicMesh(
            0,
            {
                positions: this.positions,
                indices16: this.indices,
                minPos: this.minPos,
                maxPos: this.maxPos,
            },
            undefined,
            {
                maxSubMeshes: 1,
                maxSubMeshVertices: this.maxVertices,
                maxSubMeshIndices: this.maxIndices,
            },
        );
        this.targetRenderer.mesh = this.dynamicMesh;
    }

    /** 仅在顶点确实发生变化时调用，保持初始属性流与索引位宽一致 */
    public updateTopHeight(height: number): void {
        if (!this.dynamicMesh || !this.targetRenderer) return;
        this.positions[7] = height;
        this.positions[10] = height;

        this.maxPos.set(2, Math.max(2, height + 0.5), 1);
        this.dynamicMesh.updateSubMesh(0, {
            positions: this.positions,
            indices16: this.indices, // 即使索引不变，已索引子网格仍需传入索引数组
            minPos: this.minPos,
            maxPos: this.maxPos,
        });
        // 顶点超出旧包围盒时刷新渲染器包围盒，防止错误视锥剔除
        this.targetRenderer.onGeometryChanged();
    }

    public inspectPositions(): Float32Array | null {
        return this.dynamicMesh?.readAttribute(0, gfx.AttributeName.ATTR_POSITION) ?? null;
    }

    protected onDestroy(): void {
        if (this.targetRenderer && this.targetRenderer.mesh === this.dynamicMesh) {
            this.targetRenderer.mesh = null;
        }
        this.dynamicMesh?.destroy();
        this.dynamicMesh = null;
    }
}
```

- **注意**：物理碰撞体不会自动跟随动态网格变形，需要时请同步更新对应碰撞组件。

## 4. GFX / RHI 设备能力查询与多线程边界

- **运行时以实际 `gfxAPI` 为准**：构建面板勾选 WebGPU 仅代表请求；启动后读取 `director.root?.device.gfxAPI` 并对照 `gfx.API` 枚举确认真实生效后端。

```ts
import { director, gfx } from 'cc';

export function logGfxCapabilities(): void {
    const device = director.root?.device;
    if (!device) {
        console.warn('[GFX] 渲染设备尚未初始化');
        return;
    }
    const rgba8Features = device.getFormatFeatures(gfx.Format.RGBA8);
    const computeRequired = gfx.FormatFeatureBit.STORAGE_TEXTURE | gfx.FormatFeatureBit.SAMPLED_TEXTURE;
    console.info('[GFX能力快照]', {
        api: gfx.API[device.gfxAPI],
        hasComputeShader: device.hasFeature(gfx.Feature.COMPUTE_SHADER),
        rgba8RenderTarget: (rgba8Features & gfx.FormatFeatureBit.RENDER_TARGET) !== 0,
        rgba8LinearFilter: (rgba8Features & gfx.FormatFeatureBit.LINEAR_FILTER) !== 0,
        rgba8ComputeSample: (rgba8Features & computeRequired) === computeRequired,
        bufferMemoryBytes: device.memoryStatus.bufferSize,
        textureMemoryBytes: device.memoryStatus.textureSize,
    });
}
```

- **Compute 与格式组合**：判断 Compute 可用性时需**同时**检查 `hasFeature(gfx.Feature.COMPUTE_SHADER)` 与目标格式的 `STORAGE_TEXTURE` / `SAMPLED_TEXTURE` 位；缺失时走明确的常规渲染回退路径。
- **WebGPU 读回时机**：需要从 GPU 纹理读回像素时，纹理须带 `TextureUsageBit.TRANSFER_SRC`；WebGPU 拷贝映射是异步过程，不要假定同步 `readPixels()` 在所有后端都立即可用，必要时通过画面采样或异步拷贝验证。
- **多线程边界**：**`WorkerPool` 不是 Cocos Creator 3.8.8 内置 API**（除非在当前项目的 `temp/declarations/cc.d.ts` 中核实存在）。需要离主线程计算时，Web 平台使用标准 `new Worker(...)`，微信小游戏使用 `wx.createWorker(...)`（并做存在性探测与同步回退），详见 [build-platform-verify.md](./build-platform-verify.md)。

## 5. `profiler` 统计与 `1280×720` 双人分屏性能验收

在包含 `profiler` 模块的调试/开发包中，可通过 `import { profiler } from 'cc'` 调用 `profiler.showStats()` / `profiler.hideStats()`（或勾选构建配置 `showFPS`）。

- **双人分屏关注点**：左右半屏两台 `640×720` 相机会各自执行裁剪与绘制（Draw Call、ShadowMap、后处理成本可能成倍变化）。建议验收时对比 **单人全屏 (`1280×720`)** 与 **双人左右分屏 (`640×720` × 2)** 两种模式；开启统计面板时注意左下角 HUD 文本/按钮是否被遮挡（参见 [ui-adaptation.md](./ui-adaptation.md)）。
- **掉帧排查**：固定设备、实际 `gfxAPI`、分辨率（如 `1280×720`）、场景路径与操作，分别记录**冷启动**与**预热后**多轮样本（帧时间 P50 / P95、Draw / Dispatch、三角形数）。内置 Render/Present 耗时为 CPU 侧区间，归因到具体 GPU Pass 需借助后端计时扩展或平台抓帧工具。
- **内存增长**：对比进场前、峰值、退出后和再次进场的 `device.memoryStatus`（Buffer / Texture MiB，属引擎记账口径，真机驻留需配合系统 Profiler 复核），并确认动态材质、动态网格、`Texture2D` 与卸载的 Bundle（见 [bundle-and-preload.md](./bundle-and-preload.md)）已释放。
- **热点物体定位**：固定帧后逐个禁用候选节点或替换材质重测；共享合批/实例化的对象耗时为共享批次值，避免误判为单节点独占耗时。
- **深度抓帧诊断**：HTML5 / 微信小游戏深度 CPU / DrawCall / WebGPU 管线排查配合 Creator 3.x 插件 `cocos-profiler-p0`，步骤见 [build-platform-verify.md](./build-platform-verify.md)。

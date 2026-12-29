# Cocos Creator 3.8.8 Effect 与材质开发参考

本文说明如何在 **Cocos Creator 3.8.8** 中编写 `.effect`、移植 GLSL、保障运行时材质与 `Pass` 就绪、实现双人同屏（`1280×720` 左右半屏）互不干扰的受击闪白，以及安全生成程序化 `Texture2D → SpriteFrame`。

## 1. 边界与起点选型

- **编辑器所见即所得（WYSIWYG）**：`.effect` 源码、`.mtl` 材质资产、初始 `MeshRenderer`/`Sprite` 材质槽与静态宏开关均在编辑器配置并保存进 `.scene`/`.prefab`，确保构建器自动收集依赖。
- **代码驱动动态变化**：运行时脚本只通过 `getMaterialInstance(0)` 更新连续参数（如受击强度 `flashAmount`、颜色等）；不在 `update()` 中频繁 `new Material()` 或反复切换宏变体。

| 需求场景 | 起点模板（编辑器内置/随包示例） | 保留的行为与说明 |
| --- | --- | --- |
| 静态 3D 网格无光照受击闪白 | [../../examples/hit-flash.effect](../../examples/hit-flash.effect) | 单个不透明 Forward Pass，仅依赖 `a_position` 与 `Flash` uniform block |
| 已有纹理、顶点色、骨骼蒙皮、Morph 或 Instancing 的 3D 模型 | 引擎内置 `builtin-unlit.effect` | 保留原有 `CCVertInput`、`CCGetWorldMatrix`、纹理采样和宏，在颜色输出前混入闪白 |
| 需保留 PBR 光照、阴影、金属度、粗糙度 | 引擎内置 `effect-surface.effect` / `builtin-standard.effect` | 在 Surface 表面参数处叠加效果，检查主 Pass、附加光与 `shadow-caster` Pass |
| 2D `Sprite` 特效或全屏后处理 | `for2d/builtin-sprite.effect` / `pipeline/post-process/blit-screen.effect` | 前者保留 Sprite 顶点色与 `cc_spriteTexture`；后者配合自定义管线读取 `inputTexture`，见 [render-pipeline.md](./render-pipeline.md) |

## 2. 从现有 GLSL 移植到 Cocos Effect

WebGL 的顶点布局、uniform 上传、混合与深度状态往往分散在宿主 JS 中，移植时须同时对照 shader 与绘制状态：

| 原 GLSL / WebGL 状态 | Cocos Effect 写法 | 移植核对要点 |
| --- | --- | --- |
| `void main()` 写 `gl_Position` / 片元颜色 | **推荐**：Pass 指定 `vert: flash-vs:vert`、`frag: flash-fs:frag`，各自返回 `vec4`（编译器自动生成 `main()`）；**兼容**：保留 `void main()` 且片元显式写 `layout(location = 0) out vec4 fragColor;` | 确认输出裁剪空间位置；全屏 Pass 沿用模板 UV 与翻转处理 |
| `attribute` / `varying` | 顶点用 `in vec3 a_position`、`in vec2 a_texCoord`；两阶段配对 `out vec2 uv0` / `in vec2 uv0` | 名称、类型、条件宏须在 VS 与 FS 严格一致 |
| 独立 `uniform float` / `vec4` | 数值放入命名 uniform block，如 `uniform Flash { vec4 baseColor; vec4 hitColor; vec4 flashParams; };`；Pass `properties` 中以 `flashAmount: { value: 0, target: flashParams.x }` 暴露标量 | 严守 UBO 对齐（见第 3 节 `EFX2205`）；内置矩阵由 `#include <builtin/uniforms/cc-global>` / `cc-local` 提供 |
| `uniform sampler2D tex` / `texture2D` | sampler 声明在 block 之外，采样用 `texture(tex, uv)`；全屏输入用 `#pragma rate inputTexture pass` 并由管线 `setPassInput(input0, 'inputTexture')` 绑定 | 确认 `Sprite` 分离透明通道及 Pass 输入名一致 |
| `#if` / `#define` 开关 | 沿用宏开关或 `#pragma define-meta` 定义范围/枚举；结构变化用材质实例 `recompileShaders` 切换，连续数值走 uniform | 分别验收宏开启和关闭两种组合 |
| `gl.enable(BLEND)` / `depthMask` / `cullFace` | 在 `CCEffect.techniques[].passes[]` 中声明 `blendState`、`depthStencilState`、`rasterizerState` 与 `phase` | 用两个互相遮挡/半透明重叠的模型验证深度、背面剔除与混合结果 |

**色彩空间提示**：片元着色器推荐将线性空间混色结果交给 `CCFragOutput(...)`（如 `#include <legacy/output-standard>`），由引擎根据实际管线处理 HDR、色调映射与 sRGB 转换。

## 3. EFX2205 与常见 Effect 编译诊断

在 Creator 3.8.8 中保存 `.effect` 后，编辑器自动触发 AssetDB 重导入与 Effect 编译；请直接查看**编辑器控制台**报错码与展开后的行号：

| 错误码 | 含义 | 排查方向 |
| --- | --- | --- |
| `EFX2001` | 无法解析 `#include` 的 chunk 路径 | 核对相对/规范路径、大小写以及项目 `assets/chunks/` 下是否存在对应 `.chunk` 文件（如复制 `blit-screen.effect` 时遗漏同级 `chunks/vs.chunk`） |
| `EFX2205` | **Uniform Block 成员间存在隐式补齐字节** | 将 `vec4` 成员全部前置，标量放在末尾或打包进 `vec4`（见下例） |
| `EFX2406` | 着色器 GLSL 编译失败 | 检查展开后的片元/顶点第一条报错（变量名拼写、缺失宏保护、类型不匹配） |
| `EFX3305` | `properties.<name>.target` 找不到对应 block 成员 | 核对 `properties` 映射名与 uniform block 字段名及分量（如 `flashParams.x`） |

**`EFX2205` 修复示例**：

```glsl
// 错误：vec4(0..16), vec4(16..32), float(32..36), 随后 vec4 需从 48 开始 → 产生 12 字节隐式补齐（EFX2205）
uniform BadBlock {
  vec4 bodyColor;
  vec4 rimColor;
  float strength;
  vec4 lightDir;
};

// 正确：vec4 连续排布于 0/16/32，标量位于 48，无隐式补齐
uniform GoodBlock {
  vec4 bodyColor;
  vec4 rimColor;
  vec4 lightDir;
  float strength;
};
```

> 多份 Effect 同批导入时，若其中一份编译失败，业务代码不要静默把其他已有效材质一并切回内置回退；排查应先核对报错节点实际绑定的 `effectAsset` 与 `passes.length`。修改已有 `.effect` 时务必保留同级 `.meta`（UUID 完整性见 [../core/rules.md](../core/rules.md)）。

## 4. 运行时材质创建与 `passes.length` 就绪检查

直接执行 `new Material().initialize({ effectName: 'builtin-standard' })` 会同步调用 `EffectAsset.get()`。若构建包中没有场景/Bundle 显式引用该 Effect，构建器**不会**将它打入包内：`EffectAsset.get` 返回 `null`，`initialize` 仍可能正常返回，但新材质 `passes.length === 0`，随后：

- 调用 `setProperty('mainColor' / 'roughness' / 'metallic', ...)` 报 `illegal property name`；
- 绑定到 `MeshRenderer` 时，在 `SubModel` 初始化读取 `passes[0].localSetLayout` 抛错。

**标准解决方案（建立构建依赖 + 运行前就绪检查）**：

1. 在编辑器创建 `.mtl` 材质资产并选择目标 `.effect`（例如 `hit-flash.effect` 或 `builtin-standard`）。
2. 将该材质绑定到启动场景的 `MeshRenderer` 材质槽，或绑定到随场景/Bundle 加载的组件 `@property` 字段，保存场景。**仅在脚本字符串中写 Effect 名称，或把未引用的 `.mtl` 放在 `assets/` 下，都不足以建立依赖**。
3. 可选 Bundle 中的材质，必须等待 Bundle 与材质加载完成并确认 `material.effectAsset` 与 `material.passes[0]` 存在后再绑定。
4. 构建调试包后，核对对应 Bundle 的 `config.json` 中 `uuids` 是否包含目标 Effect UUID；运行时若需回退，保留已确认可用的原材质或通过同样检查的回退材质。

```ts
import { _decorator, Component, Material, MeshRenderer } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('受击闪白控制器')
export class HitFlashController extends Component {
    @property({ type: Material, displayName: '基础共享材质', tooltip: '已在编辑器引用目标 Effect 的材质资产，用于建立构建依赖' })
    public baseMaterial: Material | null = null;

    @property({ type: MeshRenderer, displayName: '目标渲染器', tooltip: '需要执行独立受击闪白的 MeshRenderer 组件' })
    public targetRenderer: MeshRenderer | null = null;

    @property({ displayName: '闪白持续时长', tooltip: '单次受击闪白从 1 衰减到 0 的秒数' })
    public flashDuration = 0.2;

    private instanceMaterial: Material | null = null;
    private flashTimer = 0;

    protected start(): void {
        this.bindMaterialSafely();
    }

    public bindMaterialSafely(): boolean {
        if (!this.targetRenderer || !this.baseMaterial) {
            return false;
        }
        // 就绪校验：避免 passes.length === 0 时绑定触发 passes[0].localSetLayout 异常
        if (!this.baseMaterial.effectAsset || this.baseMaterial.passes.length === 0 || !this.baseMaterial.passes[0]) {
            console.error('[受击闪白控制器] 材质尚未就绪或 Effect 未随场景/Bundle 打包:', this.baseMaterial.name);
            return false;
        }
        this.targetRenderer.setSharedMaterial(this.baseMaterial, 0);
        // 获取独立实例，确保双人同屏中仅该目标闪白
        this.instanceMaterial = this.targetRenderer.getMaterialInstance(0);
        return this.instanceMaterial !== null;
    }

    public triggerFlash(): void {
        if (!this.instanceMaterial) {
            if (!this.bindMaterialSafely()) return;
        }
        this.flashTimer = Math.max(0.01, this.flashDuration);
        this.instanceMaterial?.setProperty('flashAmount', 1.0);
    }

    public resetFlash(): void {
        this.flashTimer = 0;
        this.instanceMaterial?.setProperty('flashAmount', 0.0);
    }

    protected update(dt: number): void {
        if (this.flashTimer <= 0 || !this.instanceMaterial) return;
        this.flashTimer = Math.max(0, this.flashTimer - dt);
        const amount = this.flashDuration > 0 ? this.flashTimer / this.flashDuration : 0;
        this.instanceMaterial.setProperty('flashAmount', amount);
    }

    protected onDisable(): void {
        // 回收或禁用时恢复原色，避免对象池复用残留闪白
        this.resetFlash();
    }
}
```

> 若确实需要从代码新建独立材质实例，先确认 `baseMaterial.effectAsset` 可用，再调用 `const mat = new Material(); mat.initialize({ effectAsset: baseMaterial.effectAsset });`，并在组件 `onDestroy()` 中销毁自建 `Material`。

## 5. 多 Renderer 共享材质时的独立属性（双人 `1280×720` 分屏）

在双人左右半屏场景（`玩家1` 在左屏 `640×720`、`玩家2` 在右屏 `640×720`，或多个 `受击目标` 共用同一 `.mtl`）中：

- **禁止**直接对共享 `Material` 调用 `setProperty()`，否则同场所有使用该材质的模型会同时变色。
- **正确做法**：各渲染器槽位 0 绑定同一个共享材质资产，再通过各自的 `renderer.getMaterialInstance(0)` 拿到独立材质实例后写入 `flashAmount`。槽位 0 没有材质时 `getMaterialInstance(0)` 返回 `null`，务必判空。
- **更换共享材质后重新取实例**：若后续再次调用 `setSharedMaterial(otherMat, 0)`，旧材质实例可能已销毁，必须重新调用 `getMaterialInstance(0)`。
- **合批提示**：独立实例和宏切换会影响合批/PSO 变体数量；连续强度变化放 uniform 中比切换宏开销更低。

## 6. 从 RGBA 像素数组创建 `SpriteFrame`（`packable = false`）

运行时动态生成纹理（如程序化噪声、血条遮罩、像素测试图或离屏渲染纹理）赋给 `Sprite` 时，**必须将 `frame.packable = false`**：

```ts
import { Sprite, SpriteFrame, Texture2D } from 'cc';

export function applyRgbaSprite(
    sprite: Sprite,
    width: number,
    height: number,
    pixels: Uint8Array,
): { texture: Texture2D; frame: SpriteFrame } {
    const texture = new Texture2D();
    texture.reset({ width, height, format: Texture2D.PixelFormat.RGBA8888 });
    texture.uploadData(pixels);

    const frame = new SpriteFrame();
    frame.texture = texture;
    // 关键：关闭动态图集打包，避免动态图集按 Image 源上传像素数组时触发 texSubImage2D 错误
    frame.packable = false;

    sprite.spriteFrame = frame;
    return { texture, frame };
}
```

- 若已有内存型 `ImageAsset`，同样在设置 `frame.texture` 后设 `frame.packable = false`。
- 在持有组件 `onDestroy()` 中先断开 `sprite.spriteFrame = null`（若仍引用该临时帧），再调用 `frame.destroy()` 与 `texture.destroy()` 防止显存泄漏。
- 用 `RenderTexture` 实现分屏时同样需要 `frame.packable = false`，详见 [split-screen.md](./split-screen.md)。

## 7. 验收清单

1. **导入与依赖检查**：编辑器导入 `assets/effects/hit-flash.effect` 无 `EFX*` 报错；运行 `node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs --all` 确保 `.effect`/`.mtl` 与 `.meta` UUID 成对完整。
2. **双目标独立性验收**：在 `1280×720` 横屏（及双人左右分屏 `640×720` × 2）下让 `玩家1`、`玩家2`（或两个 `受击目标`）同时入镜：
   - 仅命中左侧目标：`玩家1` 完成 `原色 → 白色 → 原色`，`玩家2` 颜色保持稳定；
   - 仅命中右侧目标：`玩家2` 变白，`玩家1` 稳定；
   - 重开后两者均恢复原色，且场景序列化 `.mtl` 未被运行时写入。
3. **2D Sprite UV / 混合 / 灰度基准样本**：若改造 `builtin-sprite.effect` 衍生效果，可用 2×2 RGBA 纹理（背景 RGB `[20,40,80]`，最近邻采样）快速核对 4 个象限：

   | 象限与输入 RGBA | 彩色预期 RGB | 灰度预期 RGB | 主要排查点 |
   | --- | --- | --- | --- |
   | 左上 `[220,20,20,255]` | `[220,20,20]` | `[63,63,63]` | UV 上下翻转、灰度加权系数 |
   | 右上 `[20,220,20,128]` | `[20,130,50]` | `[92,102,122]` | `blendSrc`（`src_alpha` vs `one`） |
   | 左下 `[20,20,220,0]` | `[20,40,80]` | `[20,40,80]` | 完全透明保留背景 |
   | 右下 `[220,200,40,255]` | `[220,200,40]` | `[193,193,193]` | 另一组不透明色与采样位置 |

4. **跨后端复测**：构建 Web 包后用 `node .agents/skills/cocos-creator-3.8/scripts/serve-web.cjs --dir build/web-mobile --port 8765` 本地验证（详见 [build-platform-verify.md](./build-platform-verify.md)）；切换 WebGL2 / WebGPU / 原生 / 小游戏后端时分别记录 `director.root?.device.gfxAPI` 并重新目测像素与日志。

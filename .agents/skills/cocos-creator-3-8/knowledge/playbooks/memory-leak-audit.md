# 内存泄漏审计与排查手册（Cocos Creator 3.8.8）

本手册聚焦 Cocos Creator 3.8.8 游戏在反复切场景、双人分屏切换及小游戏长时运行中最常见的 **7 类真实内存/显存泄漏源**，给出症状特征、最小修复代码与 `device.memoryStatus`（MiB）压测闭环。

关联手册：[Bundle 与预加载](../domains/bundle-and-preload.md) · [常驻节点过场](../domains/scene-transition-persist.md) · [渲染管线与性能统计](../domains/render-pipeline.md) · [Spine 3.8](../domains/spine.md) · [核心五柱架构](../core/core-architecture.md)

---

## 1. 7 大高频泄漏源总览

| # | 泄漏源 | 典型症状 | 排查关键字 / 指标 |
| --- | --- | --- | --- |
| 1 | 动态加载资源未配对 `addRef`/`decRef(true)` 或异步回调过期 | 进退关卡后 `textureSize` 阶梯上涨，偶发 `previously destroyed` 报错 | `bundle.load`、`resources.load`、`loadToken` |
| 2 | 仅调用 `assetManager.removeBundle` 未 `releaseAll()`，或误释放 `common` | 切完关卡显存完全不下降（孤儿资产）；或公共 UI 变黑/崩溃 | `removeBundle`、`releaseAll` |
| 3 | 运行时自建 `RenderTexture` / `Texture2D` / `SpriteFrame` / `Material` / `Mesh` 未解绑销毁 | 分屏切换/窗口 resize 后纹理内存倍增，WebGL/WebGPU 报 `destroy` 异常 | `new RenderTexture`、`new Material`、`createDynamicMesh` |
| 4 | `NodePool` 缺 `unuse()` 状态清理或 `onDestroy()` 缺 `clear()` | 子弹/特效越打越卡，或复用后残留透明度/缩放/速度 | `new NodePool`、`pool.clear()` |
| 5 | 全局/节点事件 `.on()` 未在 `onDisable()` 对称 `.off()` | 切场景重进一次，点击回调触发 2 次、3 次、N 次；旧场景组件无法被 GC | `input.on`、`screen.on`、`view.on`、`director.on`、`game.on` |
| 6 | 节点销毁或回收后残留 `tween` / `schedule` | 报错操作空组件，或缓动句柄一直持有目标节点引用 | `tween(`、`schedule(`、`Tween.stopAllByTarget` |
| 7 | Spine `SkeletonData`、动态皮肤与小游戏显存预算失控 | 双人战斗反复重开后 iOS/微信小游戏直接闪退（OOM） | `skeletonData`、`device.memoryStatus` |

---

## 2. 逐项症状与 3.8.8 标准修复代码

### 2.1 动态资产未配对 `addRef`/`decRef(true)` 与过期异步回调

- **根因**：`bundle.load` / `resources.load` 返回的动态资产不受 `Scene.autoReleaseAssets` 管理；若切场景时异步回调晚到且未校验世代号与节点有效性，不仅报空引用，还可能错误持有引用导致永不释放。
- **修复**：引入递增 `_loadToken` + `isValid(this.node, true)`；**只在确认生效后**调用 `addRef()`，并在 `onDestroy()` 对称 `decRef(true)`。过期回调**尚未** `addRef()` 时直接返回，**不要**额外调用 `decRef()` 破坏计数。

```ts
import { _decorator, AssetManager, assetManager, Component, instantiate, isValid, Node, Prefab } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('安全动态资源加载')
export class SafeDynamicLoader extends Component {
    @property({ type: Node, displayName: '生成容器', tooltip: '动态预制体实例化后挂载的父节点' })
    public container: Node | null = null;

    @property({ displayName: '资源包名', tooltip: '目标预制体所在的 Asset Bundle 名称' })
    public bundleName: string = 'stage-01';

    @property({ displayName: '预制体路径', tooltip: '相对于资源包根目录的路径（无扩展名）' })
    public prefabPath: string = '预制体/敌人近战';

    private _loadToken: number = 0;
    private readonly _heldAssets: Prefab[] = [];

    public requestSpawn(): void {
        const token = ++this._loadToken;
        assetManager.loadBundle(this.bundleName, (bundleErr: Error | null, bundle: AssetManager.Bundle | null) => {
            if (bundleErr || !bundle || !isValid(this.node, true) || token !== this._loadToken) {
                return;
            }
            bundle.load(this.prefabPath, Prefab, (err: Error | null, prefab: Prefab | null) => {
                if (err || !prefab) return;
                // 节点已销毁或被新请求替代：尚未 addRef，直接丢弃即可
                if (!isValid(this.node, true) || token !== this._loadToken) {
                    return;
                }
                prefab.addRef();
                this._heldAssets.push(prefab);
                if (this.container && isValid(this.container, true)) {
                    this.container.addChild(instantiate(prefab));
                }
            });
        });
    }

    protected onDestroy(): void {
        this._loadToken++;
        for (const asset of this._heldAssets) {
            if (isValid(asset)) {
                asset.decRef(true);
            }
        }
        this._heldAssets.length = 0;
    }
}
```

### 2.2 `assetManager.removeBundle` 缺 `releaseAll()` 或误释放 `common`

- **根因**：`assetManager.removeBundle(bundle)` **仅从清单移除 Bundle 引用，不会释放包内任何纹理、音频与 Prefab**；而提前卸载 `common` 会导致公共 UI 贴图黑屏或崩溃。
- **修复**：严格等到 `Director.EVENT_AFTER_SCENE_LAUNCH` 之后，按 **保护名单过滤 → `bundle.releaseAll()` → `assetManager.removeBundle(bundle)`** 两步执行（详见 [Bundle 与预加载](../domains/bundle-and-preload.md)）。

```ts
import { assetManager } from 'cc';

const PROTECTED_BUNDLES = new Set<string>(['internal', 'main', 'resources', 'start-scene', 'common']);

export function releaseStageBundleSafely(bundleName: string, activeBundleName: string): boolean {
    if (!bundleName || bundleName === activeBundleName || PROTECTED_BUNDLES.has(bundleName)) {
        return false;
    }
    const bundle = assetManager.getBundle(bundleName);
    if (!bundle) return false;

    // 必须先释放包内全部资产，再移除 Bundle 本身
    bundle.releaseAll();
    assetManager.removeBundle(bundle);
    return true;
}
```

### 2.3 运行时 `RenderTexture` / `Texture2D` / `SpriteFrame` / `Material` / `Mesh` 泄漏

- **根因**：窗口 resize 或切场景销毁分屏/小地图时，若直接 `rt.destroy()` 而相机仍绑定 `camera.targetTexture = rt`，不仅泄漏或悬空崩溃，还会导致旧 `SpriteFrame` 持续被渲染管线引用。
- **修复**：遵循 **“先解绑所有持有者（`camera.targetTexture = null`、`sprite.spriteFrame = null`、`renderer.mesh = null`） → 再按依赖逆序 `destroy()`”**。

```ts
import { _decorator, Camera, Component, Material, Mesh, MeshRenderer, RenderTexture, Sprite, SpriteFrame, Texture2D } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('运行时渲染资源托管')
export class RuntimeGpuResourceOwner extends Component {
    @property({ type: Camera, displayName: '离屏相机', tooltip: '输出到离屏 RenderTexture 的相机（如分屏/小地图相机）' })
    public offscreenCamera: Camera | null = null;

    @property({ type: Sprite, displayName: '目标精灵', tooltip: '展示离屏纹理或程序化纹理的 Sprite 组件' })
    public displaySprite: Sprite | null = null;

    @property({ type: MeshRenderer, displayName: '动态网格渲染器', tooltip: '挂载运行时自建动态 Mesh 的 MeshRenderer' })
    public meshRenderer: MeshRenderer | null = null;

    private _rt: RenderTexture | null = null;
    private _tex: Texture2D | null = null;
    private _sf: SpriteFrame | null = null;
    private _ownedMaterial: Material | null = null;
    private _ownedMesh: Mesh | null = null;

    public attachOffscreenTarget(width: number, height: number): void {
        // 重建/Resize 前先彻底解绑销毁旧对象
        this.releaseAllGpuResources();

        const rt = new RenderTexture();
        rt.reset({ width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
        const sf = new SpriteFrame();
        sf.packable = false; // 必须禁止动态图集打包
        sf.texture = rt;

        this._rt = rt;
        this._sf = sf;
        if (this.offscreenCamera) this.offscreenCamera.targetTexture = rt;
        if (this.displaySprite) this.displaySprite.spriteFrame = sf;
    }

    public releaseAllGpuResources(): void {
        // 第 1 步：解除所有渲染组件与相机引用
        if (this.offscreenCamera && this.offscreenCamera.targetTexture === this._rt) {
            this.offscreenCamera.targetTexture = null;
        }
        if (this.displaySprite && this.displaySprite.spriteFrame === this._sf) {
            this.displaySprite.spriteFrame = null;
        }
        if (this.meshRenderer && this.meshRenderer.mesh === this._ownedMesh) {
            this.meshRenderer.mesh = null;
        }

        // 第 2 步：销毁自建 GPU 资源并置空
        this._sf?.destroy();
        this._sf = null;
        this._rt?.destroy();
        this._rt = null;
        this._tex?.destroy();
        this._tex = null;
        this._ownedMaterial?.destroy();
        this._ownedMaterial = null;
        this._ownedMesh?.destroy();
        this._ownedMesh = null;
    }

    protected onDestroy(): void {
        this.releaseAllGpuResources();
    }
}
```

### 2.4 `NodePool` 缺 `unuse()` 状态重置或 `onDestroy()` 缺 `clear()`

- **根因**：池中节点未在 `unuse()` 停止残留 `tween`、定时器、刚体速度或闪白材质，复用即出现幽灵表现；场景销毁时未 `pool.clear()` 导致脱离场景树的游离节点及其引用的贴图全部滞留内存。
- **修复**：构造 `NodePool` 时绑定处理组件名，在 `unuse()` 做彻底复位，在宿主 `onDestroy()` 调用 `pool.clear()`。

```ts
import { _decorator, Component, NodePool, Tween, UIOpacity } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('特效回收处理器')
export class EffectPoolItem extends Component {
    @property({ type: UIOpacity, displayName: '透明度组件', tooltip: '特效根节点上用于淡出的 UIOpacity 组件（可选）' })
    public uiOpacity: UIOpacity | null = null;

    public unuse(): void {
        Tween.stopAllByTarget(this.node);
        if (this.uiOpacity) {
            Tween.stopAllByTarget(this.uiOpacity);
            this.uiOpacity.opacity = 255;
        }
        this.unscheduleAllCallbacks();
        this.node.setScale(1, 1, 1);
    }

    public reuse(): void {
        this.node.active = true;
    }
}

@ccclass('特效对象池')
export class EffectPoolOwner extends Component {
    @property({ displayName: '初始上限建议', tooltip: '单类特效对象池建议控制的最大常驻数量' })
    public maxPoolSize: number = 32;

    private _pool: NodePool = new NodePool('特效回收处理器');

    protected onDestroy(): void {
        this._pool.clear();
    }
}
```

### 2.5 未配对注销 `input`/`screen`/`view`/`game`/`director`/`EventTarget` 监听

- **根因**：监听注册在 `onLoad()` / `onEnable()` 却遗漏 `onDisable()` 中的 `.off(...)`（或回调用了匿名箭头函数 `() => ...` 导致无法解绑），致使全局分发器永久持有组件 `this` 与整棵节点引用。
- **修复**：一律使用具名成员方法 + `this` 作为 `target`，在 `onEnable` 与 `onDisable` 严格成对注册和注销。

```ts
import { _decorator, Component, Director, director, EventTarget, Game, game, Input, input, screen, view } from 'cc';

const { ccclass, property } = _decorator;

export const demoEventBus = new EventTarget();

@ccclass('对称事件监听模板')
export class SymmetricListenerTemplate extends Component {
    @property({ displayName: '启用事件日志', tooltip: '是否在调试时打印监听触发信息' })
    public enableLog: boolean = false;

    protected onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        screen.on('window-resize', this.onResize, this);
        view.on('canvas-resize', this.onResize, this);
        game.on(Game.EVENT_HIDE, this.onAppHide, this);
        director.on(Director.EVENT_AFTER_SCENE_LAUNCH, this.onSceneLaunched, this);
        demoEventBus.on('score-changed', this.onScoreChanged, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        screen.off('window-resize', this.onResize, this);
        view.off('canvas-resize', this.onResize, this);
        game.off(Game.EVENT_HIDE, this.onAppHide, this);
        director.off(Director.EVENT_AFTER_SCENE_LAUNCH, this.onSceneLaunched, this);
        demoEventBus.off('score-changed', this.onScoreChanged, this);
    }

    private onKeyDown(): void {
        if (this.enableLog) console.debug('[事件] KEY_DOWN');
    }
    private onResize(): void {
        if (this.enableLog) console.debug('[事件] RESIZE');
    }
    private onAppHide(): void {
        if (this.enableLog) console.debug('[事件] HIDE');
    }
    private onSceneLaunched(): void {
        if (this.enableLog) console.debug('[事件] AFTER_SCENE_LAUNCH');
    }
    private onScoreChanged(): void {
        if (this.enableLog) console.debug('[事件] score-changed');
    }
}
```

### 2.6 孤立 `tween` 与 `schedule`

- **根因**：`tween(uiOpacity)` 的目标是 `UIOpacity` 而不是 `this.node`，只调用 `Tween.stopAllByTarget(this.node)` 停不掉透明度缓动；`schedule` / `scheduleOnce` 回调内若未随 `onDisable` / `onDestroy` 清理，仍会在回收进池后继续触发。
- **修复**：凡是发起过缓动的对象（`node`、`UIOpacity`、材质/数值包装对象）均在 `onDisable` / `onDestroy` / `unuse` 中显式执行 `Tween.stopAllByTarget(...)`，同时调用 `this.unscheduleAllCallbacks()`。

```ts
import { _decorator, Component, tween, Tween, UIOpacity } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('缓动与定时器安全清理')
export class SafeTweenAndSchedule extends Component {
    @property({ type: UIOpacity, displayName: '目标透明度组件', tooltip: '执行淡入淡出缓动的 UIOpacity 组件' })
    public targetOpacity: UIOpacity | null = null;

    @property({ displayName: '淡出延迟秒数', tooltip: '启动后等待多少秒再开始执行淡出缓动' })
    public fadeDelay: number = 0.5;

    public playFade(): void {
        this.stopPendingTasks();
        this.scheduleOnce(() => {
            if (!this.targetOpacity || !this.isValid) return;
            tween(this.targetOpacity).to(0.25, { opacity: 0 }).start();
        }, this.fadeDelay);
    }

    public stopPendingTasks(): void {
        this.unscheduleAllCallbacks();
        Tween.stopAllByTarget(this.node);
        if (this.targetOpacity) {
            Tween.stopAllByTarget(this.targetOpacity);
        }
    }

    protected onDisable(): void {
        this.stopPendingTasks();
    }

    protected onDestroy(): void {
        this.stopPendingTasks();
    }
}
```

### 2.7 Spine `SkeletonData`、动态皮肤与小游戏 `device.memoryStatus` 预算审计

- **Spine 泄漏点**（详查 [Spine 3.8](../domains/spine.md)）：
  - 未清理 `setEventListener(null!)` / `setCompleteListener(null!)` 与未递增播放序号导致闭包捕获旧场景控制器；
  - 动态加载的 `sp.SkeletonData` 卸载关卡前未执行 `skeleton.skeletonData = null` 及 `decRef(true)`；
  - **动态换装**：每次切换大量独立贴图皮肤后未释放旧皮肤关联纹理或未控制图集页数。
- **小游戏内存记账预算监控（`device.memoryStatus`）**：
  - 每次发版前做 **“进场前 → 战斗峰值 → 退出后（触发 GC 观察） → 再次进场”** 四点采样，对比 `bufferSize` 与 `textureSize`（换算为 MiB）。若第 2 轮退出后相比第 1 轮退出后出现**不可回落的单调增长**，即存在真实泄漏。
  - 注意：`device.memoryStatus` 属于**引擎记账口径**，不包含 JS 堆、WASM 线性内存与系统音频解码缓冲，小游戏真机验收必须同时复核微信/抖音开发者工具内存面板或系统 Profiler。

```ts
import { _decorator, Component, director } from 'cc';

const { ccclass, property } = _decorator;

const BYTES_PER_MIB = 1024 * 1024;

export interface MemorySnapshot {
    stage: string;
    bufferMiB: number;
    textureMiB: number;
    totalMiB: number;
}

@ccclass('显存与缓冲审计探针')
export class MemoryBudgetProbe extends Component {
    @property({ displayName: '纹理预算告警阈值MiB', tooltip: '小游戏或移动端引擎纹理记账超过该值时输出警告' })
    public textureWarningMiB: number = 128;

    private readonly _snapshots: MemorySnapshot[] = [];

    public capture(stage: string): MemorySnapshot | null {
        const device = director.root?.device;
        if (!device) return null;

        const bufferMiB = Number((device.memoryStatus.bufferSize / BYTES_PER_MIB).toFixed(2));
        const textureMiB = Number((device.memoryStatus.textureSize / BYTES_PER_MIB).toFixed(2));
        const snap: MemorySnapshot = {
            stage,
            bufferMiB,
            textureMiB,
            totalMiB: Number((bufferMiB + textureMiB).toFixed(2)),
        };
        this._snapshots.push(snap);
        console.info('[内存审计]', snap);

        if (textureMiB > this.textureWarningMiB) {
            console.warn(`[内存审计] 纹理内存超出阈值：${textureMiB} MiB > ${this.textureWarningMiB} MiB`);
        }
        return snap;
    }

    public dumpAll(): MemorySnapshot[] {
        return this._snapshots.slice();
    }
}
```

---

## 3. 四步回归审计记录表（交付门禁）

| 采样节点 | 目标操作 | `bufferMiB` | `textureMiB` | `totalMiB` | 通过标准 |
| --- | --- | --- | --- | --- | --- |
| **1. 进场前** | 启动进入 `主菜单` 稳定 3 秒 | 记录基线 A | 记录基线 A | A | 符合小游戏首屏预算 |
| **2. 战斗峰值** | 进入双人分屏战斗并触发 1 轮技能/特效/音频 | 记录峰值 B | 记录峰值 B | B | 低于真机告警阈值 |
| **3. 退出后** | 切回 `主菜单` 并执行旧 Bundle 两步释放，静置 5 秒 | 记录 C1 | 记录 C1 | C1 | 明显回落并接近 A |
| **4. 二次进退** | 再次进场战斗后退回 `主菜单`，静置 5 秒 | 记录 C2 | 记录 C2 | C2 | **`C2 - C1` 趋近 `0`（无阶梯上涨）** |

> 补充静态自检：运行 `node .agents/skills/cocos-creator-3-8/scripts/validate-project.cjs --project .`，自动捕获遗漏 `releaseAll()` 的 `removeBundle` 与未配对 `.off()` 的全局监听器（规则 `V06_LIFECYCLE_AND_BUNDLE`）。

# Cocos Creator 3.8.8 场景切换与常驻节点过场指南

跨场景过场动画、全局加载进度条与共享音频/会话状态，必须使用 **`director.addPersistRootNode`** 管理的**常驻根节点**，并配合独立的 **WYSIWYG 过场预制体** 与防重入状态机，避免场景卸载瞬间闪白、闪黑、输入穿透或资源泄漏。

完整可运行脚本见 [SceneTransitionManager.ts](../../examples/SceneTransitionManager.ts)；Asset Bundle 与预加载细节见 [bundle-and-preload.md](./bundle-and-preload.md)；多分辨率防黑边见 [ui-adaptation.md](./ui-adaptation.md)。

> **硬性规范提醒**：以下所有代码严格使用 `'cc'` 官方 3.8.8 模块导入，禁止使用已废弃的 `cc.game.addPersistRootNode` / `game.addPersistRootNode`（3.8.8 统一使用 `director.addPersistRootNode`）、`node.opacity`（使用 `UIOpacity`）、`cc.loader`。所有 `@property` 均含中文 `displayName` 与 `tooltip`，节点与 `.prefab` 文件全部使用中文命名。

---

## 1. 常驻根节点 API 与硬约束

| API（均从 `'cc'` 的 `director` 调用） | 作用 | 关键约束 |
| --- | --- | --- |
| `director.addPersistRootNode(node)` | 将节点标记为常驻根节点，切场景时不销毁 | **`node` 必须是 `Scene` 下的直接根节点**（`node.parent === director.getScene()`），**绝不能**挂在 `Canvas` 或其他普通节点下！否则引擎拒绝或报错 |
| `director.isPersistRootNode(node)` | 查询节点当前是否为常驻根节点 | 返回 `boolean`，可用于销毁前或重复初始化保护 |
| `director.removePersistRootNode(node)` | 取消常驻标记，使其恢复为普通节点 | **不会立即销毁节点**；需在下一次切场景时自动销毁，或主动调用 `node.destroy()` |

> **为什么不能挂在 `Canvas` 下？**
> 切场景时引擎会销毁旧 `Scene` 及其下整个 `Canvas` 子树；只有直接挂载在 `Scene` 根节点上的 `addPersistRootNode` 节点会被引擎搬移到新场景并保留全部状态。

---

## 2. WYSIWYG 过场动画层预制体（`过场动画层.prefab`）

在 Cocos Creator 编辑器中将过场层制作成独立预制体 `assets/预制体/过场动画层.prefab`，放入启动场景根节点下（**直接与 `Canvas` 同级，不可放入 `Canvas` 内部**）。

### 2.1 预制体节点层级

```text
过场动画层.prefab（根节点：过场管理器，挂 SceneTransitionManager，直接置于 Scene 根下）
├── 过场画布          # 专用 Canvas（RenderMode / AlignCanvasWithScreen，默认 1700×720）
│   ├── 过场相机      # 专用 Camera（见下表参数）
│   └── 过场遮罩      # 全屏 Node：Widget 四边 0 + UIOpacity + BlockInputEvents + Sprite（纯黑或品牌底图）
│       ├── 加载进度条    # ProgressBar（编辑器内定位与样式调好，通过 Widget 居中靠下）
│       └── 加载提示文本  # Label（提示文案如「正在加载场景...」，可启用 enableOutline / enableShadow）
```

> 切记：**禁止**在脚本里 `new Node()` 拼接 `过场遮罩`、`加载进度条`、`加载提示文本`，也不要用脚本强行改写 `过场遮罩` 的位置和宽高；一切样式、位置、锚点、初始字号、进度条背景/填充图都在编辑器所见即所得调好。

### 2.2 过场专用相机与层隔离配置

在 **项目设置 → 功能裁剪 / 节点层（Layers）** 新增自定义层 **`UI_TRANSITION`**，把 `过场画布` 及其所有子节点的 Layer 设为 `UI_TRANSITION`（使用编辑器 Inspector 的 “是否应用于子节点” 一次应用）。

| 节点 / 组件 | 关键参数 | 原因说明 |
| --- | --- | --- |
| `过场相机` (`Camera`) | `priority = 100` | 远高于游戏相机（`0`、`1`）和普通 `Canvas` UI 相机（`10`），保证始终盖在最顶层（含双人左右分屏画面之上） |
| `过场相机` (`Camera`) | `clearFlags = Camera.ClearFlag.DEPTH_ONLY` | 只清深度缓冲，绝不清色，避免把淡入/淡出过渡中的下层画面擦成黑/灰底 |
| `过场相机` (`Camera`) | `visibility = Layers.makeMaskInclude([UI_TRANSITION])` | 只渲染过场层节点 |
| `过场相机` (`Camera`) | `rect = new Rect(0, 0, 1, 1)` | 即使玩法处于左右半屏分屏模式，过场层也必须完整覆盖全屏 |
| 玩法相机（`玩家1相机` / `玩家2相机`）与共享 UI `Camera` | `visibility` 排除 `UI_TRANSITION` | 防止游戏相机重复渲染过场 UI |
| `过场遮罩` (`Widget`) | `isAlignLeft/Right/Top/Bottom = true`，全部边距 `0`，`alignMode = ON_WINDOW_RESIZE` | 保障 `1700×720`、`1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）下均满屏覆盖，**无露边、无黑条漏光** |
| `过场遮罩` (`UIOpacity`) | 初始 `opacity = 0` | 通过 `tween(uiOpacity)` 平滑淡入到 `255` 与淡出到 `0`；**绝不使用废弃的 `node.opacity`** |
| `过场遮罩` (`BlockInputEvents`) | 仅在过场期间 `active = true` | 过场中阻断点击与触摸穿透到底层按钮；淡出完毕后把 `过场遮罩.active = false` 即可自动解除拦截 |

> **Widget 与 `tween` 安全原则**：对 `过场遮罩` 做淡入淡出只修改 **`UIOpacity.opacity`**，绝对不要改动它的 `position` 或 `UITransform` 尺寸，因此与 `Widget` 零冲突。若未来需要给图标做弹跳/旋转过场动效，应把动效节点作为 `过场遮罩` 的子节点，并避免给动效节点挂 `AlignMode.ALWAYS`。

---

## 3. 单例保护（防止回到启动场景产生双份常驻节点）

当玩家从战斗场景返回最初放置了 `过场管理器` 的启动场景时，新场景会再次实例化一份新的 `过场管理器`。必须在 `onLoad` 中执行**单例守卫**：

```ts
private static _instance: TransitionGuardExample | null = null;

protected onLoad(): void {
    // 1. 若已存在常驻实例，立即销毁后来者，禁止重复注册常驻节点
    if (TransitionGuardExample._instance && TransitionGuardExample._instance !== this) {
        this.node.destroy();
        return;
    }

    // 2. 校验必须是 Scene 直接根节点
    const scene = director.getScene();
    if (this.node.parent !== scene) {
        console.error('[过场管理器] 必须直接作为 Scene 根节点挂载，禁止置于 Canvas 内部');
        return;
    }

    TransitionGuardExample._instance = this;
    director.addPersistRootNode(this.node);
}

protected onDestroy(): void {
    if (TransitionGuardExample._instance === this) {
        TransitionGuardExample._instance = null;
    }
}
```

> **细节提醒**：在 `this.node.destroy()` 分支中直接 `return`，**不要**继续绑定 `director.on(...)` 全局事件，否则会在销毁帧触发空引用或重复回调。

---

## 4. 防重入过场状态机与场景生命周期事件

### 4.1 场景切换事件顺序

Cocos Creator 3.8.8 中 `director` 触发的三个关键事件及其时机：

1. **`Director.EVENT_BEFORE_SCENE_LOADING`**：即将开始加载场景（可做埋点、暂停输入）；
2. **`Director.EVENT_BEFORE_SCENE_LAUNCH`**：新场景已解析完毕、旧场景即将销毁且新场景即将激活（可清理旧场景临时缓存、向新场景注入参数）；
3. **`Director.EVENT_AFTER_SCENE_LAUNCH`**：新场景已正式启动并成为 `director.getScene()`（**唯一安全的旧 Bundle 释放时机**，也是结束遮罩淡出的安全时机）。

### 4.2 状态机流转

```text
空闲 (IDLE)
  │ transitionToScene(...) — 若当前非 IDLE，直接返回 false 拒绝重入！
  ▼
淡入遮罩 (FADING_IN)   ── tween(uiOpacity).to(fadeDuration, { opacity: 255 })
  ▼
加载资源包与预加载 (LOADING)
  ├─ [可选] assetManager.loadBundle(bundleName)
  ├─ bundle.preloadScene(sceneName, onProgress)  或  director.preloadScene(sceneName, onProgress)
  │   └─ 平滑更新 加载进度条.progress（单调递增，避免倒退跳变）
  ▼
切换并启动场景 (LAUNCHING)
  ├─ bundle.loadScene(sceneName) + director.runScene(sceneAsset)
  │   或主包/内置包场景：director.loadScene(sceneName)
  └─ 等待 Director.EVENT_AFTER_SCENE_LAUNCH 触发
  ▼
安全释放旧 Bundle (RELEASING)
  └─ 若 oldBundle 不为空、不是目标 Bundle、不是常驻共享 Bundle（如 common / resources / main / internal）
     执行两步卸载：oldBundle.releaseAll() → assetManager.removeBundle(oldBundle)
  ▼
淡出遮罩 (FADING_OUT)  ── tween(uiOpacity).to(fadeDuration, { opacity: 0 })
  └─ 完成后：过场遮罩.active = false，状态归位 IDLE
```

### 4.3 核心代码骨架（支持 Bundle 与普通场景双通道）

完整带类型定义、异常回退、进度平滑及 `onDestroy` 清理的实现见 [SceneTransitionManager.ts](../../examples/SceneTransitionManager.ts)。以下展示关键防重入 + `tween` + `Director` 事件编排：

```ts
import {
    _decorator,
    AssetManager,
    assetManager,
    Component,
    Director,
    director,
    Label,
    Node,
    ProgressBar,
    SceneAsset,
    tween,
    Tween,
    UIOpacity,
} from 'cc';
const { ccclass, property } = _decorator;

enum TransitionPhase {
    IDLE = 0,
    SWITCHING = 1,
}

@ccclass('场景过场核心示例')
export class SceneTransitionCoreExample extends Component {
    @property({
        type: Node,
        displayName: '过场遮罩',
        tooltip: '编辑器内 Widget 四边 0 贴满全屏且挂有 UIOpacity 与 BlockInputEvents 的遮罩节点',
    })
    public maskNode: Node | null = null;

    @property({
        type: ProgressBar,
        displayName: '加载进度条',
        tooltip: '用于显示预加载与场景切换进度的 ProgressBar 组件',
    })
    public progressBar: ProgressBar | null = null;

    @property({
        type: Label,
        displayName: '加载提示文本',
        tooltip: '用于显示当前加载阶段提示文案的 Label 组件',
    })
    public statusLabel: Label | null = null;

    @property({
        displayName: '淡入淡出时长',
        tooltip: '过场遮罩单程淡入或淡出的持续秒数',
        min: 0.05,
        max: 2,
    })
    public fadeDuration: number = 0.25;

    private static _instance: SceneTransitionCoreExample | null = null;
    private _state: TransitionPhase = TransitionPhase.IDLE;
    private _currentBundleName: string = '';

    // 禁止卸载的常驻包集合（内置包 + 公共共享包）
    private readonly _protectedBundles = new Set<string>(['internal', 'main', 'resources', 'start-scene', 'common']);

    protected onLoad(): void {
        if (SceneTransitionCoreExample._instance && SceneTransitionCoreExample._instance !== this) {
            this.node.destroy();
            return;
        }
        if (this.node.parent !== director.getScene()) {
            console.error('[场景过场核心示例] 节点必须直接挂在 Scene 根目录下');
            return;
        }
        SceneTransitionCoreExample._instance = this;
        director.addPersistRootNode(this.node);

        if (this.maskNode) {
            this.maskNode.active = false;
        }
    }

    protected onEnable(): void {
        director.on(Director.EVENT_BEFORE_SCENE_LOADING, this.onBeforeSceneLoading, this);
        director.on(Director.EVENT_BEFORE_SCENE_LAUNCH, this.onBeforeSceneLaunch, this);
        director.on(Director.EVENT_AFTER_SCENE_LAUNCH, this.onAfterSceneLaunch, this);
    }

    protected onDisable(): void {
        director.off(Director.EVENT_BEFORE_SCENE_LOADING, this.onBeforeSceneLoading, this);
        director.off(Director.EVENT_BEFORE_SCENE_LAUNCH, this.onBeforeSceneLaunch, this);
        director.off(Director.EVENT_AFTER_SCENE_LAUNCH, this.onAfterSceneLaunch, this);
    }

    protected onDestroy(): void {
        const uiOpacity = this.maskNode?.getComponent(UIOpacity);
        if (uiOpacity) Tween.stopAllByTarget(uiOpacity);
        if (SceneTransitionCoreExample._instance === this) {
            SceneTransitionCoreExample._instance = null;
        }
    }

    /** 切换场景（bundleName 为空时走主包 director.preloadScene/loadScene） */
    public async switchScene(sceneName: string, bundleName: string = '', releaseOldBundle: boolean = false): Promise<boolean> {
        if (this._state !== TransitionPhase.IDLE) {
            return false; // 防重入：拒绝连续点击触发并发切场景
        }
        this._state = TransitionPhase.SWITCHING;
        const previousBundle = this._currentBundleName;

        try {
            this.setProgress(0, '正在准备切换...');
            await this.fadeMask(255);

            if (bundleName) {
                this.setProgress(0.05, '正在加载资源包...');
                const bundle = await this.loadBundleAsync(bundleName);
                await this.preloadBundleSceneAsync(bundle, sceneName);
                const sceneAsset = await this.loadBundleSceneAsync(bundle, sceneName);
                this.setProgress(0.95, '正在进入场景...');
                await this.runSceneAndWaitLaunch(() => director.runScene(sceneAsset));
                this._currentBundleName = bundleName;
            } else {
                await this.preloadMainSceneAsync(sceneName);
                this.setProgress(0.95, '正在进入场景...');
                await this.runSceneAndWaitLaunch(() => director.loadScene(sceneName));
                this._currentBundleName = '';
            }

            // 严格在 EVENT_AFTER_SCENE_LAUNCH 之后再释放旧资源包
            if (releaseOldBundle && previousBundle && previousBundle !== bundleName) {
                this.safeReleaseBundle(previousBundle);
            }

            this.setProgress(1, '加载完成');
            await this.fadeMask(0);
            return true;
        } catch (err) {
            console.error('[场景过场核心示例] 场景切换失败：', err);
            await this.fadeMask(0);
            return false;
        } finally {
            this._state = TransitionPhase.IDLE;
        }
    }

    private fadeMask(targetOpacity: number): Promise<void> {
        if (!this.maskNode) return Promise.resolve();
        const uiOpacity = this.maskNode.getComponent(UIOpacity) ?? this.maskNode.addComponent(UIOpacity);
        this.maskNode.active = true;
        Tween.stopAllByTarget(uiOpacity);

        return new Promise<void>((resolve) => {
            tween(uiOpacity)
                .to(this.fadeDuration, { opacity: targetOpacity })
                .call(() => {
                    if (targetOpacity === 0 && this.maskNode) {
                        this.maskNode.active = false;
                    }
                    resolve();
                })
                .start();
        });
    }

    private setProgress(value: number, tip: string): void {
        if (this.progressBar) {
            this.progressBar.progress = Math.max(0, Math.min(1, value));
        }
        if (this.statusLabel) {
            this.statusLabel.string = tip;
        }
    }

    private loadBundleAsync(name: string): Promise<AssetManager.Bundle> {
        const cached = assetManager.getBundle(name);
        if (cached) return Promise.resolve(cached);
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(name, (err, bundle) => {
                if (err || !bundle) reject(err ?? new Error(`加载资源包失败：${name}`));
                else resolve(bundle);
            });
        });
    }

    private preloadBundleSceneAsync(bundle: AssetManager.Bundle, sceneName: string): Promise<void> {
        let maxRatio = 0.05;
        return new Promise((resolve, reject) => {
            bundle.preloadScene(
                sceneName,
                (finished, total) => {
                    const ratio = total > 0 ? 0.05 + (finished / total) * 0.8 : 0.5;
                    maxRatio = Math.max(maxRatio, ratio);
                    this.setProgress(maxRatio, `正在加载资源 ${Math.round(maxRatio * 100)}%`);
                },
                (err) => (err ? reject(err) : resolve())
            );
        });
    }

    private loadBundleSceneAsync(bundle: AssetManager.Bundle, sceneName: string): Promise<SceneAsset> {
        return new Promise((resolve, reject) => {
            bundle.loadScene(sceneName, (err, scene) => {
                if (err || !scene) reject(err ?? new Error(`加载场景失败：${sceneName}`));
                else resolve(scene);
            });
        });
    }

    private preloadMainSceneAsync(sceneName: string): Promise<void> {
        let maxRatio = 0.05;
        return new Promise((resolve, reject) => {
            director.preloadScene(
                sceneName,
                (completed, total) => {
                    const ratio = total > 0 ? 0.05 + (completed / total) * 0.8 : 0.5;
                    maxRatio = Math.max(maxRatio, ratio);
                    this.setProgress(maxRatio, `正在加载资源 ${Math.round(maxRatio * 100)}%`);
                },
                (err) => (err ? reject(err) : resolve())
            );
        });
    }

    private runSceneAndWaitLaunch(trigger: () => boolean | void): Promise<void> {
        return new Promise((resolve, reject) => {
            const onLaunched = () => resolve();
            director.once(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched);
            try {
                const started = trigger();
                if (started === false) {
                    director.off(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched);
                    reject(new Error('目标场景启动请求被拒绝或未找到场景'));
                }
            } catch (err) {
                director.off(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched);
                reject(err);
            }
        });
    }

    private safeReleaseBundle(bundleName: string): void {
        if (this._protectedBundles.has(bundleName)) return;
        const oldBundle = assetManager.getBundle(bundleName);
        if (!oldBundle) return;
        oldBundle.releaseAll();
        assetManager.removeBundle(oldBundle);
    }

    private onBeforeSceneLoading(): void {
        // 可在此统一上报埋点或清理非持久化输入缓存
    }

    private onBeforeSceneLaunch(): void {
        // 新场景即将启动，可在这里执行跨场景数据注入
    }

    private onAfterSceneLaunch(): void {
        // 新场景已就绪
    }
}
```

---

## 5. 旧 Bundle 安全释放顺序与常见陷阱

| 错误做法 | 后果 | 正确做法 |
| --- | --- | --- |
| 在调用 `director.runScene` **之前**就释放旧场景 Bundle | 旧场景节点在切换过渡帧丢失贴图/材质/预制体，出现紫块或报错 | 必须等待 **`Director.EVENT_AFTER_SCENE_LAUNCH`** 触发、确认新场景已经运行后，再释放旧 Bundle |
| 只调用 `assetManager.removeBundle(bundle)` | **仅移除清单索引，不释放已加载资源与显存！**造成内存持续暴涨 | 严格先调用 `bundle.releaseAll()`，再调用 `assetManager.removeBundle(bundle)`（见 [bundle-and-preload.md](./bundle-and-preload.md)） |
| 释放当前场景所在 Bundle 或 `common` 公共包 | 当前界面丢失贴图、字体或音频，甚至后续引用崩溃 | 维护受保护包列表（`internal`、`main`、`resources`、`start-scene`、`common`）以及当前激活包名，跳过保护名单 |
| 把 `过场管理器` 挂在 `Canvas` 底下 | 切一次场景就被连同 `Canvas` 一起销毁 | 必须直接挂在 `Scene` 根层级，并校验 `this.node.parent === director.getScene()` |
| 双人分屏结束后切回单人场景但未关闭过场遮罩或残留 `tween` | 遮罩卡死导致黑屏不可点击 | 使用 `try/finally` 确保失败时淡出并重置状态为 `空闲`，`onDestroy` 调用 `Tween.stopAllByTarget` |
| 进度条随并行请求波动来回跳变 | 视觉闪烁体验差 | 维护单调递增 `maxRatio = Math.max(maxRatio, nextRatio)` |

# Cocos Creator 3.8.8 Asset Bundle 与场景预加载指南

合理的 Asset Bundle（资源包）分层和两阶段预加载策略，是缩短首屏时间、控制小游戏分包体积并杜绝显存泄漏的核心。本文基于 Cocos Creator 3.8.8 官方 `assetManager` API。

跨场景过场状态机与释放时机见 [scene-transition-persist.md](./scene-transition-persist.md)；核心架构与资源引用规则见 [../core/core-architecture.md](../core/core-architecture.md)；全局项目规范见 [../core/rules.md](../core/rules.md)。

> **硬性规范提醒**：以下所有代码严格使用 `'cc'` 官方 3.8.8 模块导入，禁止使用 `cc.loader`、`cc.assetManager` 等旧全局 API。示例组件内所有 `@property` 均声明中文 `displayName` 与 `tooltip`。

---

## 1. 内置 Bundle vs 自定义 Bundle

### 1.1 内置 Bundle

| 名称 | 作用 | 使用建议 |
| --- | --- | --- |
| `internal` | 引擎内置材质、Shader、默认字体与组件资源 | 系统只读，**绝对禁止释放** |
| `main` | 构建时默认主包（首场景及其静态依赖资源） | 保持精简以加快首屏加载，**禁止释放** |
| `resources` | 动态 `resources.load(...)` 目录，全部打入此包 | **尽量极简！** 不推荐把大量关卡/玩法资源堆入 `resources/`，否则难以分包与按需卸载 |
| `start-scene` | 构建勾选“首场景分包”时自动生成的首场景包 | 仅存放启动场景与最少资源，**禁止释放** |

### 1.2 自定义 Bundle 划分策略

在编辑器中选中 `assets/` 下的文件夹 → Inspector 勾选 **`配置为 Bundle`**。推荐按 **生命周期** 拆分（命名使用稳定 ASCII 短标识以便跨平台分包路径与远程 URL 兼容；文件夹内的 `.prefab` 与场景节点名称仍必须遵循中文命名规范）：

- **`common`（常驻共享包）**：双人 HUD 图标、公共音效、通用字体、公共材质、共享受击特效、通用按钮预制体。常驻内存，**永不卸载**。
- **`lobby`（大厅/菜单包）**：大厅场景、选人/选图界面背景与角色展示资源。
- **`stage-01` / `pvp-arena`（关卡/玩法模式包）**：独立关卡或对战模式的场景、地图贴图、专属音效、敌人预制体。退出关卡进入下一关后**整体卸载**。
- **`audio-bgm` / `dlc-skins`（可选远程包）**：大体积背景音乐、可按需下载的皮肤或扩展内容。

> **依赖黄金法则**：尽量避免两个可卸载关卡包（如 `stage-01` ↔ `stage-02`）之间互相引用资源；一旦出现跨包引用，被引用资源会被锁死无法随单包释放。**凡是被两个及以上包共用的资源，一律上提到 `common` 包。**

---

## 2. Bundle 编辑器配置最佳实践

选中已勾选 `配置为 Bundle` 的文件夹后，在 Inspector 配置以下项：

| 配置项 | 推荐值 / 说明 |
| --- | --- |
| **Bundle 名称（Bundle Name）** | 简洁唯一英文/数字/连字符（如 `common`、`stage-01`），作为 `assetManager.loadBundle('stage-01')` 标识 |
| **目标平台（Target Platform）** | 默认跟随项目；平台专属资源可针对 Web / 微信小游戏 / 原生分别配置 |
| **优先级（Priority，1–20）** | 决定构建打包时资源归属顺序（数值越大越优先保留在该包，避免重复打包）：`common` 设为 `10~15`，普通关卡设为 `1~5`，内置/特殊高优包可达 `16~20` |
| **压缩类型（Compression Type）** | 见下表对照选择 |
| **配置为远程包（Is Remote Bundle）** | 勾选后资源不打入本地安装包，按构建面板填好的资源服务器地址下载，适合降低首包体积 |

### 压缩类型对照表

| 类型 | 特点 | 适用场景 |
| --- | --- | --- |
| `merge_dep` | 合并所有依赖的 JSON 到同一文件（按依赖关系组织） | 多数 Web / 原生项目的默认均衡选择 |
| `merge_all_json` | 将包内全部 JSON 合并为极少文件，大幅降低 HTTP 请求数 | **小游戏 / H5 弱网环境推荐**，但单 JSON 体积偏大 |
| `subpackage` | 构建为平台原生**分包**（如微信/抖音小游戏分包） | **小游戏突破主包体积上限的首选**（仅在支持分包的小游戏平台生效） |
| `zip` | 打包为压缩包一次下载解压 | 网络请求受限、资源碎文件多且下载并发弱的场景（注意首次解压耗时） |

### 远程包与 MD5 / 版本管理

- 在构建发布面板勾选 **`MD5 Cache`**（Web / 远程资源推荐），确保更新后客户端不会命中旧 CDN 缓存。
- 若关闭 `MD5 Cache` 或需精准灰度热更，在调用 `assetManager.loadBundle` 时传入 `version`：

```ts
assetManager.loadBundle(
    'https://cdn.example.com/game/stage-01',
    { version: 'a1b2c3d' },
    (err, bundle) => {
        if (err || !bundle) {
            console.error('[Bundle] 远程包加载失败：', err);
            return;
        }
        console.log('[Bundle] 已加载：', bundle.name);
    }
);
```

### 小游戏分包体积参考纪律

- 微信/抖音等小游戏主包通常受严格体积上限约束（如主包 4MB 档位、总分包上限视平台政策与类目变动，发布前务必以目标平台最新官方规范为准）。
- `main` + `start-scene` + 极简 `resources` 合计体积必须严格低于主包红线；大尺寸图集、关卡场景、BGM、Spine 骨骼资源全部拆分至 `subpackage` 或远程 Bundle。

---

## 3. 完整加载与预加载流程

### 3.1 `bundle.preloadScene` vs `bundle.loadScene` + `director.runScene` vs `director.loadScene`

| API | 行为与差异 | 适用场景 |
| --- | --- | --- |
| `director.preloadScene(name, onProgress, onComplete)` | 静默预下载主包或当前已注册场景资源到缓存，**不切场景、不解析实例化** | 菜单界面后台预热主包下一个场景 |
| `director.loadScene(name, onLaunched)` | 直接加载并切换到主包场景（无法指定外部 Bundle 对象） | 主包 / 已注册默认场景快速切换 |
| `bundle.preloadScene(name, onProgress, onComplete)` | 静默预加载**指定 Bundle 内**的场景资源与依赖，带 `finished / total` 回调 | 过场加载进度条展示，或大厅中提前静默预热即将开始的关卡 |
| `bundle.loadScene(name, onComplete)` + `director.runScene(sceneAsset)` | 先拿到 `SceneAsset`，再由 `director.runScene` 正式启动场景 | **自定义 Bundle 场景切换标准组合**（可在 `runScene` 前检查取消令牌、注入状态） |

### 3.2 后台静默预加载目录与单个资源（`preload` / `preloadDir`）

在大厅等待玩家准备（如双人模式等待 2P 加入）时，可先调用 `preload` / `preloadDir` 预热贴图、预制体与音频。**注意**：`preload` 只下载不解析为运行态资产，真正使用前仍需 `bundle.load` / `bundle.loadDir`，此时可几乎瞬时从缓存返回：

```ts
import { assetManager, AssetManager, director, Prefab } from 'cc';

/**
 * 预热指定资源包中的单个预制体目录与场景，并在真正切换时配合 runScene 启动。
 * @param bundleName 资源包名（如 stage-01）
 * @param sceneName 场景名（如 对战场景）
 * @param onProgress 0~1 单调递增进度回调
 */
export async function loadAndPreloadStageBundle(
    bundleName: string,
    sceneName: string,
    onProgress: (ratio: number) => void
): Promise<AssetManager.Bundle> {
    const bundle = await new Promise<AssetManager.Bundle>((resolve, reject) => {
        const cached = assetManager.getBundle(bundleName);
        if (cached) {
            resolve(cached);
            return;
        }
        assetManager.loadBundle(bundleName, (err, loaded) => {
            if (err || !loaded) reject(err ?? new Error(`无法加载 Bundle：${bundleName}`));
            else resolve(loaded);
        });
    });

    // 并行/分阶段预加载：预制体目录占 40%，场景占 60%
    let dirRatio = 0;
    let sceneRatio = 0;
    const report = () => onProgress(Math.min(1, dirRatio * 0.4 + sceneRatio * 0.6));

    await new Promise<void>((resolve, reject) => {
        bundle.preloadDir(
            '预制体',
            Prefab,
            (finished, total) => {
                dirRatio = total > 0 ? finished / total : 1;
                report();
            },
            (err) => {
                if (err) reject(err);
                else {
                    dirRatio = 1;
                    report();
                    resolve();
                }
            }
        );
    });

    await new Promise<void>((resolve, reject) => {
        bundle.preloadScene(
            sceneName,
            (finished, total) => {
                sceneRatio = total > 0 ? finished / total : 1;
                report();
            },
            (err) => {
                if (err) reject(err);
                else {
                    sceneRatio = 1;
                    report();
                    resolve();
                }
            }
        );
    });

    return bundle;
}

export function runPreloadedScene(bundle: AssetManager.Bundle, sceneName: string): Promise<void> {
    return new Promise((resolve, reject) => {
        bundle.loadScene(sceneName, (err, sceneAsset) => {
            if (err || !sceneAsset) {
                reject(err ?? new Error(`加载场景失败：${sceneName}`));
                return;
            }
            director.runScene(sceneAsset, undefined, () => resolve());
        });
    });
}
```

> **关于 `preload` 的进度分母**：某些情况下 `total` 在加载过程中才逐步发现并增大，因此 UI 进度条更新务必保留 `maxRatio = Math.max(maxRatio, nextRatio)` 防止进度条倒退。

---

## 4. 内存管理、引用计数与过期回调取消

### 4.1 `Scene.autoReleaseAssets`

在编辑器中选中场景根节点，Inspector 可勾选 **`自动释放资源（autoReleaseAssets）`**：
- **开启**：切离该场景时，引擎自动尝试释放该场景**静态依赖**且无其他引用计数的资源。适合大关卡切换。
- **关闭**：保留场景静态资源，适合频繁往返的大厅/主菜单（减少二次进入耗时）。

> **重要区别**：`autoReleaseAssets` **只管理场景静态引用的资源**，不会自动回收你通过代码 `bundle.load(...)` 动态加载出来的资源！动态资源必须由代码自己通过引用计数或 Bundle 两步卸载回收。

### 4.2 静态 vs 动态引用计数（`addRef` / `decRef`）

Cocos Creator 3.8.8 采用引用计数管理动态资产：

- **加载后持有**：`asset.addRef()`（计数 +1）
- **使用完毕释放**：`asset.decRef(true)`（计数 -1；参数 `true` 表示当计数归零时尝试级联释放不再被依赖的子资源）
- **不要直接盲目 `assetManager.releaseAsset(asset)`**：强行无视引用计数释放会导致其他还在使用的节点贴图变黑/崩溃。

### 4.3 异步回调防过期（场景世代号 / Token 检查）

玩家在资源尚未返回前就切走了场景或销毁了节点，若异步回调仍操作 `this.node`，会产生崩溃或**资源引用泄漏**。必须在组件内维护递增世代号 `_loadToken`，并在 `onDestroy` 时自增使其失效：

```ts
import { _decorator, Component, assetManager, instantiate, Node, Prefab, isValid } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('动态预制体加载示例')
export class DynamicPrefabLoaderExample extends Component {
    @property({
        type: Node,
        displayName: '挂载容器',
        tooltip: '动态实例化预制体后的父节点',
    })
    public container: Node | null = null;

    @property({
        displayName: '资源包名',
        tooltip: '目标预制体所在的 Asset Bundle 名称',
    })
    public bundleName: string = 'common';

    @property({
        displayName: '预制体路径',
        tooltip: '预制体相对于资源包根目录的路径（不含扩展名）',
    })
    public prefabPath: string = '预制体/玩家角色';

    private _loadToken: number = 0;
    private readonly _heldAssets: Prefab[] = [];

    public loadAndSpawn(): void {
        const currentToken = ++this._loadToken;

        assetManager.loadBundle(this.bundleName, (bundleErr, bundle) => {
            if (bundleErr || !bundle) return;
            // 若在等待期间节点已销毁或发起了新请求，直接丢弃
            if (!isValid(this.node, true) || currentToken !== this._loadToken) return;

            bundle.load(this.prefabPath, Prefab, (err, prefab) => {
                if (err || !prefab) return;

                if (!isValid(this.node, true) || currentToken !== this._loadToken) {
                    // 异步返回已过期且尚未调用 addRef()，直接丢弃即可；切勿多调用 decRef() 破坏引用计数
                    return;
                }

                prefab.addRef();
                this._heldAssets.push(prefab);

                if (this.container && isValid(this.container, true)) {
                    const instance = instantiate(prefab);
                    this.container.addChild(instance);
                }
            });
        });
    }

    protected onDestroy(): void {
        // 令所有在途回调失效
        this._loadToken++;

        // 对称释放所有手动 addRef 过的动态资源
        for (const asset of this._heldAssets) {
            if (isValid(asset)) {
                asset.decRef(true);
            }
        }
        this._heldAssets.length = 0;
    }
}
```

---

## 5. Bundle 严格两步卸载协议（严防内存泄漏）

当确定某关卡/玩法 Bundle 不再被当前运行场景引用（且**已触发 `Director.EVENT_AFTER_SCENE_LAUNCH`**）后，**必须严格按两步顺序执行**：

```ts
import { assetManager } from 'cc';

const PROTECTED_BUNDLES = new Set<string>(['internal', 'main', 'resources', 'start-scene', 'common']);

export function releaseBundleSafely(bundleName: string): boolean {
    if (PROTECTED_BUNDLES.has(bundleName)) {
        console.warn(`[Bundle] 拒绝卸载受保护资源包：${bundleName}`);
        return false;
    }

    const bundle = assetManager.getBundle(bundleName);
    if (!bundle) {
        return false;
    }

    // 第 1 步：释放该 Bundle 内的全部资产（含贴图、音频、Prefab、Scene 等）
    bundle.releaseAll();

    // 第 2 步：从 assetManager 移除该 Bundle 引用本身
    assetManager.removeBundle(bundle);
    return true;
}
```

> **绝对警告**：
> 1. **只调用 `assetManager.removeBundle(bundle)` 不会释放包内任何资产与显存！** 失去 `bundle` 引用后，里面的资产反而成为难以定位的“孤儿泄漏”。
> 2. **切勿颠倒顺序**（先 `removeBundle` 后忘记或丢失对象无法 `releaseAll`）。
> 3. **切勿卸载当前正在运行的场景所属 Bundle** 或 **`common` 公共共享包**。
> 4. 若一个 Bundle 内包含跨包仍被持有的资源（如未及时解除 `SpriteFrame` 引用），`releaseAll()` 可能导致还在显示的 UI 瞬间变白/变黑；卸载前先排查所有节点与静态依赖关系。

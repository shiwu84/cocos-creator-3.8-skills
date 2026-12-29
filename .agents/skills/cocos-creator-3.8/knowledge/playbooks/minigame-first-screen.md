# 小游戏首屏优化与主包控制手册（Cocos Creator 3.8.8）

本手册面向微信小游戏、抖音小游戏等强包体与强首屏限制平台，提供主包预算拆解、超薄 `启动场景` + `Asset Bundle` 分包架构、引擎模块裁剪、结合常驻过场的并行预加载流水线，以及贴图/音频/WASM/Spine 瘦身与 TTI 验收清单。

关联手册：[Bundle 与预加载](../domains/bundle-and-preload.md) · [常驻节点过场](../domains/scene-transition-persist.md) · [构建与平台验收](../domains/build-platform-verify.md) · [Spine 3.8](../domains/spine.md) · [UI 合批优化](ui-drawcall-batching.md)

---

## 1. 主包体积预算拆解（微信 4MB / 抖音 8MB 参考基线）

> **政策提示**：各平台主包与总分包上限可能随类目与版本政策调整，提交审核前务必以微信/抖音官方最新开发文档为准。以下按 **微信 4MB 主包**、**抖音 8MB 主包** 给出安全目标预算（预留至少 10%~15% 余量给平台注入与紧急热修）：

| 组成模块 | 微信主包目标（上限 4MB） | 抖音主包目标（上限 8MB） | 控制手段 |
| --- | --- | --- | --- |
| **引擎运行时 + WASM**（`cocos-js/`） | `1.3 ~ 2.0 MB` | `1.8 ~ 3.2 MB` | 严格裁剪功能模块；按需选择 ASM.js/WASM 或分包 WASM |
| **业务代码（`main` 脚本）** | `0.2 ~ 0.45 MB` | `0.3 ~ 0.8 MB` | 剔除大 JSON 配置表与未使用第三方库，配置表进分包/远程 |
| **`start-scene`（超薄 `启动场景`）** | `0.2 ~ 0.5 MB` | `0.3 ~ 0.8 MB` | 仅留背景底图、品牌 Logo、`过场管理器` 与极简加载进度条 |
| **`resources/` 目录** | **`0 ~ 0.1 MB`（极简！）** | **`0 ~ 0.2 MB`** | 严禁往 `resources/` 堆关卡、角色、音效、Spine 与字体 |
| **模板与适配文件**（`game.js`/`game.json` 等） | `0.05 ~ 0.1 MB` | `0.05 ~ 0.1 MB` | 保持 `build-templates/<platform>/` 精简 |
| **安全余量（缓冲）** | `>= 0.5 MB` | `>= 1.0 MB` | 防止某次更新微小膨胀导致上传失败 |
| **合计目标上限** | **`<= 3.5 MB`** | **`<= 7.0 MB`** | 主包越小，冷启动白屏与编译耗时越短 |

---

## 2. 超薄 `启动场景` + `common` + 关卡/模式分包架构

```text
主包（main + start-scene，仅含启动必需）
└── 启动场景.scene
    ├── Camera / Canvas（默认 1700×720 横屏，动态 FIXED_HEIGHT / FIXED_WIDTH 防黑边）
    │   ├── 全屏背景（轻量化压缩底图或纯色渐变）
    │   └── 安全区域 → 极简加载条与提示文案
    └── 过场管理器（Scene 根直接子节点，挂 director.addPersistRootNode）

subpackage（平台原生分包，随需下载无需外置 CDN，突破主包限制）
├── common      # 优先级 12：双人 HUD 图集、通用按钮、公共音效、公共材质、常用字体子集
└── lobby       # 优先级 8：主菜单 / 选人 / 双人准备界面

Remote Bundle（远程 CDN 包 + MD5 Cache / version，支撑大内容与热更）
├── stage-01    # 优先级 3：第 1 关场景、地图贴图、敌人预制体（退关两步释放）
├── pvp-arena   # 优先级 3：双人左右分屏竞技场场景与专属资源（退场两步释放）
└── audio-bgm   # 优先级 2：大体积流式 BGM 与多语言语音
```

### `subpackage` vs Remote Bundle 选型规则

| 维度 | `subpackage`（原生分包） | 远程 Bundle（Remote + CDN） |
| --- | --- | --- |
| 托管位置 | 平台 CDN（免自建服务器） | 开发者自备 HTTPS CDN（须配合法域名白名单） |
| 体积限制 | 受平台总分包上限约束 | 仅受用户磁盘缓存与体验约束 |
| 缓存与更新 | 随版本审核提审更新 | 开启构建 **`MD5 Cache`**，或 `loadBundle(url, { version })` 精准灰度 |
| 推荐归属 | `common`、`lobby`、核心首关 `stage-01` | 后续关卡 `stage-02+`、大体积 BGM、节日皮肤、`dlc-*` |

> **跨包依赖禁忌**：凡是被两个及以上可卸载关卡包引用的资产，必须上提到 `common` 包；否则资产会被锁死，退出关卡时 `releaseAll()` 也无法回收显存。

---

## 3. 引擎模块裁剪清单（`项目设置 → 功能裁剪`）

每多勾一个无用 3D/物理模块，小游戏主包可能直接膨胀 **`300KB ~ 1.5MB+`**。按项目真实类型逐项裁剪：

- **纯 2D 项目必关**：`3D`、`3D 粒子`、`3D 物理（PhysX / Ammo / Bullet / Cannon）`、`Terrain（地形）`、`3D 蒙皮动画（Skeletal Animation）`、`Lightmap`、`Occlusion Query`。
- **2D 物理按需选一**：仅用简单矩形/圆形检测时勾选 `Builtin 2D`（体积极小）；确需刚体反弹/关节才勾 `Box2D`（并评估 WASM vs JS 体积与启动编译耗时）。
- **渲染管线二选一**：极简 2D 优先评估 `legacy-pipeline` 体积；确需后处理/离屏 MSAA/Pass 自动合并时选 `custom-pipeline`（CRP）。
- **非必需外围模块**：`VideoPlayer`、`WebView`、`DragonBones`（已用 Spine 就关 DragonBones）、`TiledMap`、`ParticleSystem`（若未用）、`Audio`（极少关闭）。
- **Spine 模块**：若项目使用骨骼动画，保留 `Spine`；并确认资源严格为 **Spine 3.8** 导出（禁用原生不支持的 `3.8.75`，且勿误导 4.2）。

---

## 4. 结合常驻过场的并行预加载流水线

利用常驻根节点 `过场管理器`（见 [常驻节点过场](../domains/scene-transition-persist.md)），在 `启动场景` 内**并行**拉取 `common` 与首目标场景包，再用单调递增进度平滑推进进度条（避免 `total` 动态增大导致的进度条倒退）：

```ts
import { _decorator, AssetManager, assetManager, Component, director, Label, ProgressBar } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('首屏并行预加载')
export class FirstScreenBootstrap extends Component {
    @property({ type: ProgressBar, displayName: '加载进度条', tooltip: '编辑器中配置的启动加载进度条组件' })
    public progressBar: ProgressBar | null = null;

    @property({ type: Label, displayName: '加载状态文本', tooltip: '显示当前首屏加载阶段与百分比的文本组件' })
    public statusLabel: Label | null = null;

    @property({ displayName: '公共包名', tooltip: '常驻共享 Asset Bundle 名称（例如 common）' })
    public commonBundleName: string = 'common';

    @property({ displayName: '首目标包名', tooltip: '启动后立即进入的大厅或首关 Asset Bundle 名称' })
    public targetBundleName: string = 'lobby';

    @property({ displayName: '首目标场景名', tooltip: '首目标包内需要预加载并切换的场景名称' })
    public targetSceneName: string = '主菜单';

    private _maxDisplayedRatio: number = 0;
    private _started: boolean = false;

    protected start(): void {
        if (this._started) return;
        this._started = true;
        void this.runBootstrap();
    }

    private async runBootstrap(): Promise<void> {
        let commonRatio = 0;
        let sceneRatio = 0;
        const syncProgress = (tip: string) => {
            const raw = Math.min(1, commonRatio * 0.45 + sceneRatio * 0.55);
            // 防止分阶段发现依赖时 total 变大导致进度条回退
            this._maxDisplayedRatio = Math.max(this._maxDisplayedRatio, raw);
            if (this.progressBar) this.progressBar.progress = this._maxDisplayedRatio;
            if (this.statusLabel) {
                this.statusLabel.string = `${tip} ${Math.round(this._maxDisplayedRatio * 100)}%`;
            }
        };

        try {
            syncProgress('正在加载资源包');
            const [commonBundle, targetBundle] = await Promise.all([
                this.loadBundle(this.commonBundleName),
                this.loadBundle(this.targetBundleName),
            ]);

            // 并行预热公共包与目标场景（仅下载缓存，降低首帧实例化卡顿）
            await Promise.all([
                this.preloadBundleDir(commonBundle, '', (r) => {
                    commonRatio = r;
                    syncProgress('正在预热公共资源');
                }),
                this.preloadBundleScene(targetBundle, this.targetSceneName, (r) => {
                    sceneRatio = r;
                    syncProgress('正在准备首屏场景');
                }),
            ]);

            commonRatio = 1;
            sceneRatio = 1;
            syncProgress('即将进入');

            await this.loadAndRunScene(targetBundle, this.targetSceneName);
        } catch (err) {
            console.error('[首屏预加载] 启动失败：', err);
            if (this.statusLabel) {
                this.statusLabel.string = '加载失败，请检查网络后重试';
            }
        }
    }

    private loadBundle(name: string): Promise<AssetManager.Bundle> {
        const cached = assetManager.getBundle(name);
        if (cached) return Promise.resolve(cached);
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(name, (err, bundle) => {
                if (err || !bundle) reject(err ?? new Error(`无法加载资源包: ${name}`));
                else resolve(bundle);
            });
        });
    }

    private preloadBundleDir(bundle: AssetManager.Bundle, dir: string, onRatio: (ratio: number) => void): Promise<void> {
        return new Promise((resolve, reject) => {
            bundle.preloadDir(
                dir,
                (finished, total) => onRatio(total > 0 ? finished / total : 1),
                (err) => (err ? reject(err) : resolve()),
            );
        });
    }

    private preloadBundleScene(bundle: AssetManager.Bundle, sceneName: string, onRatio: (ratio: number) => void): Promise<void> {
        return new Promise((resolve, reject) => {
            bundle.preloadScene(
                sceneName,
                (finished, total) => onRatio(total > 0 ? finished / total : 1),
                (err) => (err ? reject(err) : resolve()),
            );
        });
    }

    private loadAndRunScene(bundle: AssetManager.Bundle, sceneName: string): Promise<void> {
        return new Promise((resolve, reject) => {
            bundle.loadScene(sceneName, (err, sceneAsset) => {
                if (err || !sceneAsset) {
                    reject(err ?? new Error(`加载场景失败: ${sceneName}`));
                    return;
                }
                director.runScene(sceneAsset, undefined, () => resolve());
            });
        });
    }
}
```

> **衔接提示**：若项目启用独立 `过场管理器`（见 [SceneTransitionManager.ts](../../examples/SceneTransitionManager.ts)），首屏切入 `主菜单` 时可直接调用单例过场接口完成淡入淡出；注意 `启动场景` 本身不要放任何未压缩大图，确保进场 1 秒内就能看到进度条。

---

## 5. 资源四项瘦身清单（贴图 / 音频 / WASM / Spine）

### 5.1 纹理压缩策略

- 在编辑器配置 **纹理压缩预设** 并应用于 `common` 与关卡图集：
  - **iOS / 新 Android / 鸿蒙**：优先 `ASTC 6×6`（UI/ICON 高清区 `ASTC 4×4`，大背景 `ASTC 8×8`）；
  - **旧 Android 兜底**：`ETC2`（带透明用 `ETC2 RGBA`）；
  - **不支持 ASTC 的老旧 iOS**：`PVRTC`（须为 2 的幂次方形纹理）。
- 严格禁用未压缩大尺寸 PNG（如 `2048×2048` 全屏背景直出约 `16MB` 显存，压缩后可降 6~10 倍）。
- 小游戏合并零碎 JSON：Bundle 压缩类型首选 **`subpackage`** 或 **`merge_all_json`**（减少冷启动 HTTP 并发排队）。

### 5.2 音频压缩与流式加载

- **BGM（背景音乐）**：全部放入独立 `audio-bgm` 远程/分包，压缩为单声道或低码率 `MP3`（`64~96 kbps`、`22050/44100 Hz`），小游戏开启流式播放（`AudioClip` 加载模式选 `DOM_AUDIO` / 平台流式选项），避免整首解码撑爆内存。
- **短音效（SFX）**：去静音头尾，转单声道 `64 kbps MP3`，仅将高频按钮/命中音效放入 `common`；专属关卡音效随关卡包加载与释放。

### 5.3 WASM 与 Spine 二进制裁剪

- **Spine**：一律导出二进制 **`.skel`** 替代文本 `.json`（体积与解析耗时通常可下降 40%~70%）；核对 `.atlas` 贴图页尺寸不超过 `1024×1024`（或按需拆页压缩）；**严禁**原生项目使用 `3.8.75`，勿混用 `4.2`。
- **WASM**：无重物理/Spine 需求时切勿误带 Box2D/PhysX/Spine WASM；微信小游戏注意检查 `wasm` 文件是否被放入对应分包目录（参考 [构建与平台验收](../domains/build-platform-verify.md)）。
- **字体**：中文字体严禁整包打入主包（动辄 `8~20 MB`），仅用系统字体，或按游戏文案导出**子集化 TTF / BMFont** 放入 `common`。

---

## 6. 首屏 TTI（Time To Interactive）测量清单

在**真机（低端安卓机 + 主流 iPhone）冷启动（清除小游戏缓存后首次打开）**记录以下 5 个里程碑时间戳：

| 指标 | 定义 | 健康参考线 | 恶化时优先排查 |
| --- | --- | --- | --- |
| **T0 → T1（主包下载与解压）** | 点开图标 → 微信/抖音开始执行 `game.js` | `< 1.5 s`（4G） | 主包是否超预算、`resources/` 是否塞了杂物 |
| **T1 → T2（引擎启动与首帧）** | `game.js` 执行 → `启动场景` 首帧绘制 | `< 1.0 s` | 模块裁剪、WASM 编译耗时、首场景是否有重组件 |
| **T2 → T3（核心包与预热完成）** | 进度条 `0% → 100%` | `< 2.5 s`（4G） | `common` 与首关包体积、并发 HTTP 碎文件数 |
| **T3 → T4（主菜单可交互）** | `EVENT_AFTER_SCENE_LAUNCH` 且按钮可点击响应 | 总冷启动 **`TTI < 5.0 s`** | 首场景是否同步实例化过多节点、是否存在同步解压卡顿 |
| **热启动（二次打开）** | 命中本地缓存后再次冷启 | **`< 2.0 s`** | MD5 Cache 是否导致无谓全量失效 |

交付前核对：`node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs --all` 全绿，并通过构建产物目录核查主包真实字节数。

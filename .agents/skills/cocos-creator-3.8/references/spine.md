# Cocos Creator 3.8.8 Spine 骨骼动画参考

本文覆盖 **Cocos Creator 3.8.8** 的 Spine 资源版本约束、编辑器预览、`AnimationCacheMode.REALTIME` 事件驱动、TrackEntry JS 包装对象陷阱、换装顺序、中断重开以及 `1280×720` 双人分屏场景下的最佳实践。

## 1. 版本兼容性与资源准备（Creator 3.8.8 硬约束）

> **核心结论**
> - **Cocos Creator 3.8.8 内置 Spine 3.8 运行时**，请从 Spine 编辑器按 **3.8** 导出。
> - **`3.8.75` 在原生平台不受支持**，请勿使用 Spine `3.8.75` 导出需要打包原生（Android / iOS / HarmonyOS NEXT / 桌面）的骨骼资产。
> - **Spine 4.2 不是 Creator 3.8.8 内置运行时**。若项目需要 Spine 4.2（如物理约束），必须另行确认是否接入了定制引擎或第三方扩展，并检查项目 `temp/declarations/cc.d.ts`。

1. **三件套严格匹配**：
   - 导出一套版本一致的 `.json` 或 `.skel`（二进制，体积更小解析更快）+ `.atlas` + `.png`（或多页图集纹理）。
   - `.atlas` 文本中记录的页面文件名（含扩展名与大小写）必须与实际 `.png` 完全一致，否则导入后纹理引用断裂或渲染空白。
2. **模块裁剪检查**：在编辑器 `项目 → 项目设置 → 功能裁剪` 中确认 Spine 模块已勾选进入目标构建包。
3. **Spine Inspector 实时预览（Creator 3.8.5+）**：在资源管理器中选中导入的 `.json`/`.skel`（`sp.SkeletonData`）资产后，可在 **属性检查器（Inspector）直接预览骨骼动画、切换动作与皮肤**，无需先拖入场景节点，方便美术与开发快速核对资源有效性。
4. **中文节点与 WYSIWYG 边界**：
   - 静态配置（`skeletonData`、默认皮肤、初始缩放/朝向、挂点节点、层遮挡关系）在编辑器配置在中文节点上（如 `玩家1骨骼`、`玩家2骨骼`、`受击目标骨骼`）。
   - 运行时脚本仅通过 `@property` 控制动画切换、混入（mix）、事件分发、换装和中断/复位。

## 2. `AnimationCacheMode` 选择与 `REALTIME` 要求

| 模式 | 适用场景 | 时间线事件 / `setTrackEventListener` | 动画混合 (mix) / 动态换装 | `setAnimation` 返回值 |
| --- | --- | --- | --- | --- |
| `sp.Skeleton.AnimationCacheMode.REALTIME` | **玩法主角、战斗动作、节拍/脚步事件、需抢断与混合的角色** | **完整支持** | **完整支持** | 成功返回 `TrackEntry`，动画名不存在返回 `null` |
| `SHARED_CACHE` | 大量同动作背景杂兵/纯装饰物件 | **不支持**完整轨道事件 | 受限，多实例共享烘焙缓存 | **可能返回 `null`** |
| `PRIVATE_CACHE` | 单实例低交互循环动画（省 CPU 计算） | **不支持**完整轨道事件 | 有限，不支持动态混合 | **可能返回 `null`** |

- 只要玩法依赖**自定义时间线事件、指定轨道（trackIndex）、`TrackEntry` 监听、动作融合（mix）或动态换装**，必须使用 `sp.Skeleton.AnimationCacheMode.REALTIME`。
- 播放前先用 `skeleton.findAnimation(name)` 验证剪辑存在；动态加载（通过 Asset Bundle 或 `resources.load` 加载 `sp.SkeletonData`）完成并赋给 `skeleton.skeletonData` 之前禁止播放。
- `setAnimation` 返回 `null` 时，明确打印**资源名、动画名、当前 `cacheMode`**，避免静默失败。

## 3. JS 包装对象相等性陷阱与递增序号方案

在 Web / WASM Spine 运行时中，同一次播放的三个对象：

- `const created = skeleton.setAnimation(0, 'attack', false);`
- `setEventListener((entry, event) => ...)` 回调中的 `entry`
- `skeleton.getCurrent(0)`

即使指向底层同一个原生 `TrackEntry`，每次跨 WASM/JS 边界都可能生成不同的 JS 包装对象，导致 **`created === entry` 与 `entry === getCurrent(0)` 返回 `false`**。

**错误写法**：把 `entry === this.currentEntry` 作为记分或事件归属判断（会悄悄丢弃真实命中事件）。

**推荐写法**：为每次播放分配**递增播放序号（`playSeq`）**，在抢断、离场或重开时先递增序号使旧回调失效；同一动作若既注册了 `setEventListener` 又注册了 `setTrackEventListener`，**二选一**避免重复消费。

```ts
import { _decorator, Component, sp } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('Spine动作控制器')
export class SpineActionController extends Component {
    @property({ type: sp.Skeleton, displayName: '骨骼组件', tooltip: '需要驱动动画与接收时间线事件的 sp.Skeleton 组件' })
    public skeleton: sp.Skeleton | null = null;

    @property({ displayName: '待机动画名', tooltip: '角色空闲或重开后切换回的默认动画名称' })
    public idleAnim = 'idle';

    @property({ displayName: '攻击动画名', tooltip: '带命中时间线事件的攻击动画名称' })
    public attackAnim = 'attack';

    @property({ displayName: '命中事件名', tooltip: 'Spine 时间线中导出的触发判定事件名称' })
    public hitEventName = 'hit';

    /** 递增播放序号：绕开 Web/WASM 下 TrackEntry JS 包装对象 === 失效问题 */
    private activeSeq = 0;
    private consumedSeqs = new Set<number>();

    protected onLoad(): void {
        if (!this.skeleton) {
            this.skeleton = this.getComponent(sp.Skeleton);
        }
        // 优先在编辑器设为 REALTIME；若需运行时修正，应在赋值 skeletonData 前调用 setAnimationCacheMode
        if (this.skeleton && this.skeleton.isAnimationCached()) {
            console.warn('[Spine动作控制器] 已切换为 REALTIME 模式以支持时间线事件与轨道监听');
            this.skeleton.setAnimationCacheMode(sp.Skeleton.AnimationCacheMode.REALTIME);
        }
    }

    protected onEnable(): void {
        this.playIdle();
    }

    protected onDisable(): void {
        this.invalidateCurrentAction();
    }

    public playIdle(): void {
        if (!this.skeleton || !this.skeleton.skeletonData) return;
        this.invalidateCurrentAction();
        if (!this.skeleton.findAnimation(this.idleAnim)) {
            console.warn(`[Spine动作控制器] 找不到待机动画: ${this.idleAnim}`);
            return;
        }
        this.skeleton.setAnimation(0, this.idleAnim, true);
    }

    public playAttack(onHit: () => void, onFinish?: () => void): boolean {
        const sk = this.skeleton;
        if (!sk || !sk.skeletonData) {
            console.warn('[Spine动作控制器] skeleton 或 skeletonData 未就绪');
            return false;
        }
        if (sk.isAnimationCached()) {
            console.error(`[Spine动作控制器] 当前处于缓存模式 (defaultCacheMode=${sk.defaultCacheMode})，无法保证完整时间线事件`);
            return false;
        }
        if (!sk.findAnimation(this.attackAnim)) {
            console.error(`[Spine动作控制器] 找不到动画 "${this.attackAnim}" (资源=${sk.skeletonData.name})`);
            return false;
        }

        const seq = ++this.activeSeq;
        this.consumedSeqs.clear();

        const entry = sk.setAnimation(0, this.attackAnim, false);
        if (!entry) {
            console.error(`[Spine动作控制器] setAnimation 返回 null: ${this.attackAnim}, defaultCacheMode=${sk.defaultCacheMode}`);
            return false;
        }

        // 本次播放只用 track 级别监听；勿同时在全局 setEventListener 重复处理同一事件
        sk.setTrackEventListener(entry, (_trackEntry, event) => {
            if (seq !== this.activeSeq) return;
            const eventName = event?.data?.name;
            if (eventName !== this.hitEventName || this.consumedSeqs.has(seq)) return;
            this.consumedSeqs.add(seq);
            onHit();
        });

        sk.setTrackCompleteListener(entry, () => {
            if (seq !== this.activeSeq) return;
            onFinish?.();
            this.playIdle();
        });

        return true;
    }

    /** 抢断、重开或离场时先使旧播放序号失效，再清理监听或切回待机 */
    public invalidateCurrentAction(): void {
        this.activeSeq++;
        this.consumedSeqs.clear();
        if (this.skeleton) {
            this.skeleton.setEventListener(null!);
            this.skeleton.setCompleteListener(null!);
        }
    }

    /** 换装顺序：先 setSkin，再 setSlotsToSetupPose 恢复插槽绑定附件 */
    public switchSkin(skinName: string): boolean {
        const sk = this.skeleton;
        if (!sk || !sk.skeletonData) return false;
        try {
            sk.setSkin(skinName);
            sk.setSlotsToSetupPose();
            return true;
        } catch (err) {
            console.warn(`[Spine动作控制器] 换装失败 "${skinName}":`, err);
            return false;
        }
    }

    protected onDestroy(): void {
        this.invalidateCurrentAction();
    }
}
```

## 4. 换装、双人分屏与资源释放

- **换装顺序**：调用 `skeleton.setSkin(skinName)` 后紧接 `skeleton.setSlotsToSetupPose()`，确保各插槽恢复对应皮肤的 setup attachment；并在真实画面检查是否残留旧皮肤挂件。
- **双人 `1280×720` 分屏独立性**：左屏 `玩家1骨骼`（`640×720`）与右屏 `玩家2骨骼`（`640×720`）各自挂载独立控制器实例，序号互不共享。若配合受击闪白，效果范围须限制在该角色节点或材质实例上（详见 [effect-material.md](./effect-material.md)），禁止整屏白闪遮盖另一位玩家或 HUD。
- **安全释放与防泄漏**：
  - 离开/重置关卡前，先使播放序号失效、清监听、将 `skeleton.skeletonData = null`（尤其是动态加载的资产）。
  - 通过 Asset Bundle 加载的 `sp.SkeletonData` 配合 `addRef()` / `decRef(true)` 管理引用计数，释放整个 Bundle 须等切场景完成且执行 `bundle.releaseAll()` → `assetManager.removeBundle(bundle)` 两步释放，见 [bundle-and-preload.md](./bundle-and-preload.md)。

## 5. 验收清单

1. **导入与 Inspector 检查**：在 Creator 3.8.8 属性检查器预览 `.json`/`.skel` 正常出画、动画切换无报错、无缺失贴图页面，确认导出版本不是 `3.8.75`（原生构建）。
2. **完整动作链路**：依次验证 **完整播放 → 关键帧前抢断 → 连点重开后再次触发 → 播完静置**，并在命中前、事件帧、反馈结束后分别目测位姿与计分变化。
3. **非硬编码验证**：可在测试副本临时调整导出事件帧时间，确认计分/命中确实由 Spine 时间线事件触发，而非脚本定时器硬编码。
4. **双人同步与内存**：双人分屏（`1280×720`，各 `640×720`）中同时触发双方攻击与重开，确认事件互不串扰、反复切换场景后无监听重复执行或内存持续上涨。

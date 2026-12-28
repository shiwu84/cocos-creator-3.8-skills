import {
    _decorator,
    AssetManager,
    assetManager,
    BlockInputEvents,
    CCString,
    Component,
    Director,
    director,
    isValid,
    Label,
    Node,
    ProgressBar,
    SceneAsset,
    Tween,
    tween,
    UIOpacity,
} from 'cc';

const { ccclass, property } = _decorator;

export interface TransitionOptions {
    /** 遮罩显示时的提示文字 */
    hintText?: string;
    /** 进度回调（0~1） */
    onProgress?: (progress: number) => void;
}

export interface BundleTransitionOptions extends TransitionOptions {
    /** 切换完成后需安全释放的旧资源包名（受保护列表内的包不会被释放） */
    releaseBundleName?: string;
}

/**
 * 常驻节点过场动画管理器（Cocos Creator 3.8.8）。
 *
 * 预制体/场景约定（所见即所得）：
 * - 挂在 `Scene` 根层级直属节点 `过场管理器`（如 `过场动画层.prefab`），禁止作为 `Canvas` 子节点；
 * - 预制体内部自带独立 `Canvas` + 高优先级 `Camera`（建议 priority=100、DEPTH_ONLY、独立过场 Layer）；
 * - `过场遮罩` 在编辑器内配置四边对齐 0 的 `Widget` + `UIOpacity` + `BlockInputEvents`，
 *   本脚本只控制显隐、透明度、进度条数值与提示文本，绝不修改任何 `Widget` 管理节点的坐标或尺寸。
 */
@ccclass('SceneTransitionManager')
export class SceneTransitionManager extends Component {
    private static _instance: SceneTransitionManager | null = null;

    /** 全局单例访问入口 */
    public static get instance(): SceneTransitionManager | null {
        return SceneTransitionManager._instance;
    }

    @property({
        type: Node,
        displayName: '过场遮罩',
        tooltip: '编辑器内配置四边贴边 Widget 与 BlockInputEvents 的全屏遮罩节点',
    })
    public maskNode: Node | null = null;

    @property({
        type: UIOpacity,
        displayName: '遮罩透明度组件',
        tooltip: '挂在 过场遮罩 节点上的 UIOpacity 组件，用于 tween 淡入淡出',
    })
    public maskOpacity: UIOpacity | null = null;

    @property({
        type: ProgressBar,
        displayName: '加载进度条',
        tooltip: '可选，编辑器内摆好位置的 ProgressBar 组件，用于展示预加载进度',
    })
    public progressBar: ProgressBar | null = null;

    @property({
        type: Label,
        displayName: '加载提示文本',
        tooltip: '可选，编辑器内摆好位置的 Label 组件，用于展示当前加载状态文案',
    })
    public hintLabel: Label | null = null;

    @property({
        displayName: '淡出遮盖时长(秒)',
        tooltip: '切换前遮罩从透明变为不透明的动画时长',
    })
    public fadeOutDuration = 0.25;

    @property({
        displayName: '淡入揭幕时长(秒)',
        tooltip: '新场景启动后遮罩从不透明淡出至透明的动画时长',
    })
    public fadeInDuration = 0.25;

    @property({
        type: [CCString],
        displayName: '受保护资源包',
        tooltip: '永不自动释放的公共或内置资源包名称列表',
    })
    public protectedBundles: string[] = ['common', 'resources', 'main', 'internal', 'start-scene'];

    private _isTransitioning = false;
    private _activeLaunchHandler: (() => void) | null = null;

    /** 当前是否正在执行过场切换 */
    public get isTransitioning(): boolean {
        return this._isTransitioning;
    }

    protected onLoad(): void {
        if (SceneTransitionManager._instance && SceneTransitionManager._instance !== this) {
            this.node.destroy();
            return;
        }

        const activeScene = director.getScene();
        if (activeScene && this.node.parent !== activeScene) {
            console.warn('[SceneTransitionManager] 过场管理器 必须直接挂在 Scene 根节点下，才能作为常驻节点保留。');
        }

        SceneTransitionManager._instance = this;
        if (!director.isPersistRootNode(this.node)) {
            director.addPersistRootNode(this.node);
        }

        this.ensureInputBlocker();
        this.resetOverlayHidden();
    }

    protected onDestroy(): void {
        if (this._activeLaunchHandler) {
            director.off(Director.EVENT_AFTER_SCENE_LAUNCH, this._activeLaunchHandler, this);
            this._activeLaunchHandler = null;
        }
        if (this.maskOpacity) {
            Tween.stopAllByTarget(this.maskOpacity);
        }
        if (SceneTransitionManager._instance === this) {
            SceneTransitionManager._instance = null;
        }
    }

    /** 使用 director.preloadScene -> director.loadScene 流程切换主包/内置场景 */
    public async transitionToScene(sceneName: string, options: TransitionOptions = {}): Promise<boolean> {
        if (!sceneName.trim()) {
            console.error('[SceneTransitionManager] 目标场景名不能为空。');
            return false;
        }
        if (this._isTransitioning) {
            console.warn('[SceneTransitionManager] 正在过场中，已忽略重复切换请求：', sceneName);
            return false;
        }

        this._isTransitioning = true;
        try {
            this.prepareOverlay(options.hintText ?? '正在加载场景...');
            await this.tweenMaskAlpha(255, this.fadeOutDuration);

            await this.preloadDirectorScene(sceneName, progress => {
                this.updateProgress(progress, options.onProgress);
            });

            await this.loadDirectorScene(sceneName);
            if (!isValid(this.node, true)) return false;

            this.updateProgress(1, options.onProgress);
            await this.tweenMaskAlpha(0, this.fadeInDuration);
            this.resetOverlayHidden();
            return true;
        } catch (error) {
            console.error('[SceneTransitionManager] 场景切换失败：', sceneName, error);
            if (isValid(this.node, true)) {
                await this.tweenMaskAlpha(0, Math.min(this.fadeInDuration, 0.15));
                this.resetOverlayHidden();
            }
            return false;
        } finally {
            this._isTransitioning = false;
        }
    }

    /** 使用 Asset Bundle 完整流程切换场景：loadBundle -> preloadScene -> loadScene -> runScene -> 安全释放旧包 */
    public async transitionToBundleScene(
        bundleName: string,
        sceneName: string,
        options: BundleTransitionOptions = {},
    ): Promise<boolean> {
        if (!bundleName.trim() || !sceneName.trim()) {
            console.error('[SceneTransitionManager] Bundle 名称与场景名均不能为空。');
            return false;
        }
        if (this._isTransitioning) {
            console.warn('[SceneTransitionManager] 正在过场中，已忽略重复切换请求：', `${bundleName}/${sceneName}`);
            return false;
        }

        this._isTransitioning = true;
        try {
            this.prepareOverlay(options.hintText ?? '正在加载资源包...');
            await this.tweenMaskAlpha(255, this.fadeOutDuration);

            const bundle = await this.loadBundleAsync(bundleName);
            this.setHint(options.hintText ?? '正在预加载场景...');

            await this.preloadBundleSceneAsync(bundle, sceneName, progress => {
                this.updateProgress(progress * 0.85, options.onProgress);
            });

            const sceneAsset = await this.loadBundleSceneAsync(bundle, sceneName);
            this.updateProgress(0.95, options.onProgress);

            await this.runSceneAssetAsync(sceneAsset);
            if (!isValid(this.node, true)) return false;

            this.releaseOldBundleSafely(options.releaseBundleName, bundleName);
            this.updateProgress(1, options.onProgress);
            await this.tweenMaskAlpha(0, this.fadeInDuration);
            this.resetOverlayHidden();
            return true;
        } catch (error) {
            console.error('[SceneTransitionManager] Bundle 场景切换失败：', bundleName, sceneName, error);
            if (isValid(this.node, true)) {
                await this.tweenMaskAlpha(0, Math.min(this.fadeInDuration, 0.15));
                this.resetOverlayHidden();
            }
            return false;
        } finally {
            this._isTransitioning = false;
        }
    }

    /** 在新场景完全启动后按两步顺序安全释放旧 Bundle */
    public releaseOldBundleSafely(oldBundleName: string | undefined, activeBundleName: string): void {
        if (!oldBundleName || oldBundleName === activeBundleName) return;
        if (this.protectedBundles.includes(oldBundleName)) return;

        const oldBundle = assetManager.getBundle(oldBundleName);
        if (!oldBundle) return;

        oldBundle.releaseAll();
        assetManager.removeBundle(oldBundle);
    }

    private ensureInputBlocker(): void {
        if (this.maskNode && !this.maskNode.getComponent(BlockInputEvents)) {
            this.maskNode.addComponent(BlockInputEvents);
        }
    }

    private prepareOverlay(text: string): void {
        if (this.maskNode) this.maskNode.active = true;
        if (this.maskOpacity) {
            Tween.stopAllByTarget(this.maskOpacity);
            this.maskOpacity.opacity = 0;
        }
        if (this.progressBar) this.progressBar.progress = 0;
        this.setHint(text);
    }

    private resetOverlayHidden(): void {
        if (this.maskOpacity) {
            Tween.stopAllByTarget(this.maskOpacity);
            this.maskOpacity.opacity = 0;
        }
        if (this.maskNode) this.maskNode.active = false;
    }

    private setHint(text: string): void {
        if (this.hintLabel) this.hintLabel.string = text;
    }

    private updateProgress(value: number, callback?: (progress: number) => void): void {
        const clamped = Math.max(0, Math.min(1, value));
        if (this.progressBar) this.progressBar.progress = clamped;
        callback?.(clamped);
    }

    private tweenMaskAlpha(targetOpacity: number, duration: number): Promise<void> {
        const uiOpacity = this.maskOpacity;
        if (!uiOpacity || duration <= 0) {
            if (uiOpacity) uiOpacity.opacity = targetOpacity;
            return Promise.resolve();
        }
        Tween.stopAllByTarget(uiOpacity);
        return new Promise<void>(resolve => {
            tween(uiOpacity)
                .to(duration, { opacity: targetOpacity })
                .call(() => resolve())
                .start();
        });
    }

    private preloadDirectorScene(sceneName: string, onProgress: (p: number) => void): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            director.preloadScene(
                sceneName,
                (completedCount, totalCount) => {
                    onProgress(totalCount > 0 ? completedCount / totalCount : 0);
                },
                error => (error ? reject(error) : resolve()),
            );
        });
    }

    private loadDirectorScene(sceneName: string): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            const onLaunched = () => {
                this._activeLaunchHandler = null;
                resolve();
            };
            this._activeLaunchHandler = onLaunched;
            director.once(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched, this);
            let ok = false;
            try {
                ok = director.loadScene(sceneName);
            } catch (error) {
                director.off(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched, this);
                this._activeLaunchHandler = null;
                reject(error);
                return;
            }
            if (!ok) {
                director.off(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched, this);
                this._activeLaunchHandler = null;
                reject(new Error(`director.loadScene("${sceneName}") 返回 false`));
            }
        });
    }

    private loadBundleAsync(bundleName: string): Promise<AssetManager.Bundle> {
        const cached = assetManager.getBundle(bundleName);
        if (cached) return Promise.resolve(cached);
        return new Promise<AssetManager.Bundle>((resolve, reject) => {
            assetManager.loadBundle(bundleName, (error, bundle) => {
                if (error || !bundle) reject(error ?? new Error(`Bundle 加载失败：${bundleName}`));
                else resolve(bundle);
            });
        });
    }

    private preloadBundleSceneAsync(
        bundle: AssetManager.Bundle,
        sceneName: string,
        onProgress: (p: number) => void,
    ): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            bundle.preloadScene(
                sceneName,
                (completedCount, totalCount) => {
                    onProgress(totalCount > 0 ? completedCount / totalCount : 0);
                },
                error => (error ? reject(error) : resolve()),
            );
        });
    }

    private loadBundleSceneAsync(bundle: AssetManager.Bundle, sceneName: string): Promise<SceneAsset> {
        return new Promise<SceneAsset>((resolve, reject) => {
            bundle.loadScene(sceneName, (error, sceneAsset) => {
                if (error || !sceneAsset) reject(error ?? new Error(`场景加载失败：${sceneName}`));
                else resolve(sceneAsset);
            });
        });
    }

    private runSceneAssetAsync(sceneAsset: SceneAsset): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            const onLaunched = () => {
                this._activeLaunchHandler = null;
                resolve();
            };
            this._activeLaunchHandler = onLaunched;
            director.once(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched, this);
            let ok = false;
            try {
                ok = director.runScene(sceneAsset);
            } catch (error) {
                director.off(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched, this);
                this._activeLaunchHandler = null;
                reject(error);
                return;
            }
            if (!ok) {
                director.off(Director.EVENT_AFTER_SCENE_LAUNCH, onLaunched, this);
                this._activeLaunchHandler = null;
                reject(new Error('director.runScene 返回 false'));
            }
        });
    }
}

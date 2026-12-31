import { _decorator, Component, Game, game, Label, screen, sys, view } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 平台能力与视口诊断冒烟组件（Cocos Creator 3.8.8）。
 * 挂在开发验证场景的激活节点上，可选绑定编辑器内摆放的 `诊断信息文本` Label 用于真机直读。
 */
@ccclass('PlatformSmoke')
export class PlatformSmoke extends Component {
    @property({
        type: Label,
        displayName: '诊断信息文本',
        tooltip: '可选，在编辑器内配置好的 Label 节点，用于直接在真机屏幕展示平台与安全区信息',
    })
    public statusLabel: Label | null = null;

    protected onEnable(): void {
        game.on(Game.EVENT_HIDE, this.onHide, this);
        game.on(Game.EVENT_SHOW, this.onShow, this);
        screen.on('window-resize', this.onResize, this);
        view.on('canvas-resize', this.onResize, this);
    }

    protected start(): void {
        const capabilities = {
            platform: sys.platform,
            os: sys.os,
            isMobile: sys.isMobile,
            inputTouch: sys.hasFeature(sys.Feature.INPUT_TOUCH),
            eventGamepad: sys.hasFeature(sys.Feature.EVENT_GAMEPAD),
            safeArea: sys.hasFeature(sys.Feature.SAFE_AREA),
            wasm: sys.hasFeature(sys.Feature.WASM),
        };
        console.info('[platform-capabilities]', JSON.stringify(capabilities));
        this.reportLayout('start');
    }

    protected onDisable(): void {
        game.off(Game.EVENT_HIDE, this.onHide, this);
        game.off(Game.EVENT_SHOW, this.onShow, this);
        screen.off('window-resize', this.onResize, this);
        view.off('canvas-resize', this.onResize, this);
    }

    private onHide(): void {
        console.info('[platform-lifecycle] hide');
    }

    private onShow(): void {
        console.info('[platform-lifecycle] show');
        this.reportLayout('show');
    }

    private onResize(): void {
        this.reportLayout('resize');
    }

    private reportLayout(stage: string): void {
        const windowSize = screen.windowSize;
        const visibleSize = view.getVisibleSize();
        const safeArea = sys.getSafeAreaRect();
        const payload = {
            stage,
            platform: sys.platform,
            os: sys.os,
            window: [Math.round(windowSize.width), Math.round(windowSize.height)],
            visible: [Math.round(visibleSize.width), Math.round(visibleSize.height)],
            safeArea: [
                Math.round(safeArea.x),
                Math.round(safeArea.y),
                Math.round(safeArea.width),
                Math.round(safeArea.height),
            ],
        };
        console.info('[platform-layout]', JSON.stringify(payload));

        if (this.statusLabel) {
            this.statusLabel.string = [
                `阶段: ${stage} | 平台: ${sys.platform} (${sys.os})`,
                `窗口像素: ${payload.window[0]}×${payload.window[1]}`,
                `可视区域: ${payload.visible[0]}×${payload.visible[1]}`,
                `安全区: (${payload.safeArea[0]}, ${payload.safeArea[1]}, ${payload.safeArea[2]}×${payload.safeArea[3]})`,
                `触控:${sys.hasFeature(sys.Feature.INPUT_TOUCH) ? '是' : '否'} 手柄:${sys.hasFeature(sys.Feature.EVENT_GAMEPAD) ? '是' : '否'} 安全区API:${sys.hasFeature(sys.Feature.SAFE_AREA) ? '是' : '否'}`,
            ].join('\n');
        }
    }
}

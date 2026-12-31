import { _decorator, Camera, Component, Rect, screen } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('DemoController')
export class DemoController extends Component {
    @property({
        type: Camera,
        displayName: '左屏相机',
        tooltip: '1P 左半屏渲染相机',
    })
    public leftCamera: Camera | null = null;

    @property({
        type: Camera,
        displayName: '右屏相机',
        tooltip: '2P 右半屏渲染相机',
    })
    public rightCamera: Camera | null = null;

    protected onEnable(): void {
        screen.on('window-resize', this.applySplitRects, this);
        this.applySplitRects();
    }

    protected onDisable(): void {
        screen.off('window-resize', this.applySplitRects, this);
    }

    private applySplitRects(): void {
        if (this.leftCamera) {
            this.leftCamera.rect = new Rect(0, 0, 0.5, 1);
        }
        if (this.rightCamera) {
            this.rightCamera.rect = new Rect(0.5, 0, 0.5, 1);
        }
    }
}

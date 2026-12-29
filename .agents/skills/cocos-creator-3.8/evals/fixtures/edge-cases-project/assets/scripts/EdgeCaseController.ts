import { _decorator, assetManager, Component, Input, input } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 边界场景测试脚本：以下注释故意提及旧 API，校验器必须忽略注释内容：
 * LabelOutline / LabelShadow / cc.loader / ResolutionPolicy.SHOW_ALL / this.node.opacity / this.node.position.x += 1
 */
@ccclass('EdgeCaseController')
export class EdgeCaseController extends Component {
    // 注释中的禁用词也不可触发误报：LabelOutline、cc.loader、ResolutionPolicy.SHOW_ALL、this.node.opacity、this.node.position.x += 1
    @property({
        group: { name: '分屏', displayOrder: 1 },
        range: [0, 1],
        displayName: '混合权重',
        tooltip: '测试嵌套对象解析无误报',
    })
    public blendWeight = 0.5;

    private readonly note = '@property is documented here';

    protected onLoad(): void {
        this.node.setPosition(0, 0, 0);
        void this.note;
    }

    protected onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    protected update(dt: number): void {
        void dt;
    }

    protected releaseLevelBundle(bundleName: string): void {
        const bundle = assetManager.getBundle(bundleName);
        if (bundle) {
            bundle.releaseAll();
            assetManager.removeBundle(bundle);
        }
    }

    private onKeyDown(): void {
        void this.blendWeight;
    }
}

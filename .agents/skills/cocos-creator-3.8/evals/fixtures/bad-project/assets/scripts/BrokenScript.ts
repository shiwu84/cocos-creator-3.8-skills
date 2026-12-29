import { _decorator, assetManager, Component, Input, input, LabelOutline, Node, ResolutionPolicy, sys, Vec3, view } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('BrokenScript')
export class BrokenScript extends Component {
    @property
    public speed = 10;

    @property({ displayName: 'Health', tooltip: 'Player health' })
    public hp = 100;

    protected onLoad(): void {
        const outline = this.node.getComponent(LabelOutline);
        const safe = sys.getSafeAreaRect(false);
        const child = new Node('Player');
        this.node.addChild(child);
        this.node.position.x += 1;
        this.node.opacity = 128;
        cc.loader.loadRes('foo');
        view.setDesignResolutionSize(960, 640, ResolutionPolicy.SHOW_ALL);
        input.on(Input.EventType.KEY_DOWN, () => {}, this);
        const bundle = assetManager.getBundle('stage1');
        if (bundle) {
            assetManager.removeBundle(bundle);
        }
        void outline;
        void safe;
    }

    protected update(_dt: number): void {
        const n = this.node.getComponent(Node);
        const v = new Vec3(1, 2, 3);
        void n;
        void v;
    }
}

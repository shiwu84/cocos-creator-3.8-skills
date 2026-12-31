import { _decorator, Button, Component, Label } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 极简点击计分回合示例（Cocos Creator 3.8.8）。
 * 所有按钮与文本节点的布局、样式、Widget 对齐均在编辑器中完成配置，本脚本仅驱动运行期状态更新。
 */
@ccclass('TapRound')
export class TapRound extends Component {
    @property({
        type: Button,
        displayName: '点击目标按钮',
        tooltip: '在编辑器内配置好的得分点击目标按钮（如节点：点击目标）',
    })
    public targetButton: Button | null = null;

    @property({
        type: Button,
        displayName: '重开按钮',
        tooltip: '在编辑器内配置好的回合重置按钮（如节点：重新开始按钮）',
    })
    public restartButton: Button | null = null;

    @property({
        type: Label,
        displayName: '得分文本',
        tooltip: '在编辑器内配置好的分数显示 Label（如节点：得分文本）',
    })
    public scoreLabel: Label | null = null;

    @property({
        displayName: '获胜目标次数',
        tooltip: '达到该点击次数后本回合判定胜利并禁用目标按钮',
    })
    public targetScore = 3;

    private _score = 0;

    protected onEnable(): void {
        if (!this.targetButton || !this.restartButton || !this.scoreLabel || this.targetButton === this.restartButton) {
            throw new Error('TapRound 需要在编辑器中绑定两个不同的 Button（点击目标按钮、重开按钮）和一个得分文本 Label');
        }
        this.targetButton.node.on(Button.EventType.CLICK, this.onHit, this);
        this.restartButton.node.on(Button.EventType.CLICK, this.resetRound, this);
        this.resetRound();
    }

    protected onDisable(): void {
        this.targetButton?.node.off(Button.EventType.CLICK, this.onHit, this);
        this.restartButton?.node.off(Button.EventType.CLICK, this.resetRound, this);
    }

    private onHit(): void {
        const goal = Math.max(1, Math.floor(this.targetScore));
        if (this._score >= goal) return;
        this._score++;
        this.refresh();
    }

    private resetRound(): void {
        this._score = 0;
        this.refresh();
    }

    private refresh(): void {
        if (!this.targetButton || !this.scoreLabel) return;
        const goal = Math.max(1, Math.floor(this.targetScore));
        const won = this._score >= goal;
        this.targetButton.interactable = !won;
        this.scoreLabel.string = won ? `${this._score}/${goal} 胜利` : `${this._score}/${goal}`;
    }
}

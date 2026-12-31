import {
    _decorator,
    Component,
    Enum,
    EventKeyboard,
    Game,
    game,
    Input,
    input,
    KeyCode,
    Vec3,
} from 'cc';

const { ccclass, property } = _decorator;

/** 键盘控制方案枚举（适配双人同屏 1P WASD / 2P 方向键） */
export enum ControlScheme {
    /** 玩家1：WASD 键 */
    WASD = 0,
    /** 玩家2：方向键 */
    ARROWS = 1,
}

const WASD_DIRS = new Map<KeyCode, [number, number]>([
    [KeyCode.KEY_A, [-1, 0]],
    [KeyCode.KEY_D, [1, 0]],
    [KeyCode.KEY_S, [0, -1]],
    [KeyCode.KEY_W, [0, 1]],
]);

const ARROW_DIRS = new Map<KeyCode, [number, number]>([
    [KeyCode.ARROW_LEFT, [-1, 0]],
    [KeyCode.ARROW_RIGHT, [1, 0]],
    [KeyCode.ARROW_DOWN, [0, -1]],
    [KeyCode.ARROW_UP, [0, 1]],
]);

/**
 * 2D 键盘移动示例（Cocos Creator 3.8.8）。
 * 挂在编辑器内已摆好初始位置的角色节点（如 `玩家1` / `玩家2`）上；
 * onLoad 读取编辑器设定的出生点坐标，不覆写静态初始布局。
 */
@ccclass('KeyboardMovement2D')
export class KeyboardMovement2D extends Component {
    @property({
        type: Enum(ControlScheme),
        displayName: '控制键位',
        tooltip: '选择 1P（WASD）或 2P（方向键），避免双人同屏键位冲突',
    })
    public controlScheme: ControlScheme = ControlScheme.WASD;

    @property({
        displayName: '连续移动',
        tooltip: '勾选后按住持续移动；取消勾选则每次按键步进一格',
    })
    public continuous = false;

    @property({
        displayName: '单步移动距离',
        tooltip: '步进模式下每次按下方向键移动的单位距离',
    })
    public stepSize = 32;

    @property({
        displayName: '连续移动速度',
        tooltip: '连续模式下每秒移动的单位距离',
    })
    public moveSpeed = 160;

    @property({
        displayName: '水平活动半径',
        tooltip: '相对编辑器出生点 X 方向的最大偏移范围',
    })
    public boundHalfWidth = 64;

    @property({
        displayName: '垂直活动半径',
        tooltip: '相对编辑器出生点 Y 方向的最大偏移范围',
    })
    public boundHalfHeight = 64;

    @property({
        displayName: '允许 R 键复位',
        tooltip: '勾选后按下 R 键可将角色重置回编辑器设定的初始出生点',
    })
    public allowResetKey = true;

    public steps = 0;
    private readonly _origin = new Vec3();
    private readonly _held = new Set<KeyCode>();

    protected onLoad(): void {
        this._origin.set(this.node.position);
    }

    protected onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
        game.on(Game.EVENT_HIDE, this.releaseHeldKeys, this);
    }

    protected onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
        game.off(Game.EVENT_HIDE, this.releaseHeldKeys, this);
        this.releaseHeldKeys();
    }

    protected update(dt: number): void {
        if (!this.continuous || !this._held.size) return;
        const dirMap = this.getDirectionMap();
        let x = 0;
        let y = 0;
        for (const key of this._held) {
            const dir = dirMap.get(key);
            if (!dir) continue;
            x += dir[0];
            y += dir[1];
        }
        const length = Math.hypot(x, y);
        if (length <= 0) return;
        const distance = (this.moveSpeed * dt) / length;
        this.moveBy(x * distance, y * distance);
    }

    /** 将角色复位到编辑器初始出生点 */
    public resetToOrigin(): void {
        this.releaseHeldKeys();
        this.steps = 0;
        this.node.setPosition(this._origin);
    }

    private getDirectionMap(): Map<KeyCode, [number, number]> {
        return this.controlScheme === ControlScheme.ARROWS ? ARROW_DIRS : WASD_DIRS;
    }

    private releaseHeldKeys(): void {
        this._held.clear();
    }

    private onKeyUp(event: EventKeyboard): void {
        this._held.delete(event.keyCode);
    }

    private onKeyDown(event: EventKeyboard): void {
        if (this.allowResetKey && event.keyCode === KeyCode.KEY_R) {
            this.resetToOrigin();
            return;
        }
        const dir = this.getDirectionMap().get(event.keyCode);
        if (!dir || this._held.has(event.keyCode)) return;
        this._held.add(event.keyCode);
        if (!this.continuous && this.moveBy(dir[0] * this.stepSize, dir[1] * this.stepSize)) {
            this.steps++;
        }
    }

    private moveBy(dx: number, dy: number): boolean {
        const pos = this.node.position;
        const origin = this._origin;
        const halfW = Math.max(0, this.boundHalfWidth);
        const halfH = Math.max(0, this.boundHalfHeight);
        const nextX = Math.max(origin.x - halfW, Math.min(origin.x + halfW, pos.x + dx));
        const nextY = Math.max(origin.y - halfH, Math.min(origin.y + halfH, pos.y + dy));
        if (pos.x === nextX && pos.y === nextY) return false;
        this.node.setPosition(nextX, nextY, pos.z);
        return true;
    }
}

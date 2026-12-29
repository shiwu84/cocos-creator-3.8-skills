import {
    _decorator,
    Camera,
    Component,
    EventGamepad,
    EventKeyboard,
    Game,
    game,
    geometry,
    Input,
    input,
    KeyCode,
    Node,
    Rect,
    ResolutionPolicy,
    screen,
    Vec2,
    view,
} from 'cc';

const { ccclass, property } = _decorator;

type PlayerIndex = 1 | 2;
type GamepadDevice = EventGamepad['gamepad'];

const P1_KEY_DIRS = new Map<KeyCode, [number, number]>([
    [KeyCode.KEY_A, [-1, 0]],
    [KeyCode.KEY_D, [1, 0]],
    [KeyCode.KEY_S, [0, -1]],
    [KeyCode.KEY_W, [0, 1]],
]);

const P2_KEY_DIRS = new Map<KeyCode, [number, number]>([
    [KeyCode.ARROW_LEFT, [-1, 0]],
    [KeyCode.ARROW_RIGHT, [1, 0]],
    [KeyCode.ARROW_DOWN, [0, -1]],
    [KeyCode.ARROW_UP, [0, 1]],
]);

const FULL_RECT = new Rect(0, 0, 1, 1);
const LEFT_HALF_RECT = new Rect(0, 0, 0.5, 1);
const RIGHT_HALF_RECT = new Rect(0.5, 0, 0.5, 1);

export interface PlayerRayResult {
    playerIndex: PlayerIndex;
    camera: Camera;
    ray: geometry.Ray;
}

/**
 * 通用双人左右半屏分屏控制器（Cocos Creator 3.8.8；公司默认设计分辨率 1700×720，单侧半屏 850×720）。
 *
 * 编辑器所见即所得约定：
 * - 单屏HUD、左屏HUD、右屏HUD、分屏分割线 的布局、尺寸与百分比 Widget 均在编辑器内配置；
 * - 本组件只负责运行期动态切换 Camera.rect/enabled、显隐 HUD 容器、动态防黑边策略、双人输入与半屏射线换算，
 *   不覆写任何静态节点的位置、缩放、旋转或尺寸。
 */
@ccclass('SplitScreenController')
export class SplitScreenController extends Component {
    @property({
        type: Camera,
        displayName: '玩家1相机',
        tooltip: '单屏模式占全屏 (0,0,1,1)，双人左右分屏模式占左半屏 (0,0,0.5,1)',
    })
    public player1Camera: Camera | null = null;

    @property({
        type: Camera,
        displayName: '玩家2相机',
        tooltip: '单屏模式禁用，双人左右分屏模式占右半屏 (0.5,0,0.5,1)',
    })
    public player2Camera: Camera | null = null;

    @property({
        type: Node,
        displayName: '单屏HUD',
        tooltip: '在编辑器内配置好 Widget 的单人/菜单界面容器节点，分屏时隐藏',
    })
    public singleHudNode: Node | null = null;

    @property({
        type: Node,
        displayName: '左屏HUD',
        tooltip: '在编辑器内配置左半屏百分比 Widget（right=0.5）的玩家1 HUD 容器',
    })
    public leftHudNode: Node | null = null;

    @property({
        type: Node,
        displayName: '右屏HUD',
        tooltip: '在编辑器内配置右半屏百分比 Widget（left=0.5）的玩家2 HUD 容器',
    })
    public rightHudNode: Node | null = null;

    @property({
        type: Node,
        displayName: '分屏分割线',
        tooltip: '在编辑器内配置水平居中（horizontalCenter=0）与上下贴边的中线节点',
    })
    public dividerNode: Node | null = null;

    @property({
        displayName: '默认启用分屏',
        tooltip: '勾选后启动时直接进入左右各半屏双人模式；取消勾选则以全屏单视角启动',
    })
    public startInSplitMode = false;

    @property({
        displayName: '设计宽度',
        tooltip: '项目基准设计宽度，默认 1700（请与 Project Settings 中 designResolution 保持一致）',
    })
    public designWidth = 1700;

    @property({
        displayName: '设计高度',
        tooltip: '项目基准设计高度，默认 720（请与 Project Settings 中 designResolution 保持一致）',
    })
    public designHeight = 720;

    @property({
        displayName: '摇杆死区',
        tooltip: '手柄左摇杆轴值小于此阈值时视为居中归零，防止漂移',
    })
    public stickDeadzone = 0.15;

    private _isSplitScreen = false;
    private _currentPolicy: number | null = null;
    private readonly _p1Keys = new Set<KeyCode>();
    private readonly _p2Keys = new Set<KeyCode>();
    private readonly _gamepadSlots = new Map<number, PlayerIndex>();
    private readonly _gamepadState = new Map<number, Vec2>();

    /** 当前是否处于左右半屏双人模式 */
    public get isSplitScreen(): boolean {
        return this._isSplitScreen;
    }

    protected onLoad(): void {
        this.applyAspectRatioPolicy();
        this.setSplitScreen(this.startInSplitMode);
    }

    protected onEnable(): void {
        screen.on('window-resize', this.onWindowOrCanvasResize, this);
        view.on('canvas-resize', this.onWindowOrCanvasResize, this);
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
        input.on(Input.EventType.GAMEPAD_CHANGE, this.onGamepadChange, this);
        input.on(Input.EventType.GAMEPAD_INPUT, this.onGamepadInput, this);
        game.on(Game.EVENT_HIDE, this.clearAllInputs, this);
        this.applyAspectRatioPolicy();
    }

    protected onDisable(): void {
        screen.off('window-resize', this.onWindowOrCanvasResize, this);
        view.off('canvas-resize', this.onWindowOrCanvasResize, this);
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
        input.off(Input.EventType.GAMEPAD_CHANGE, this.onGamepadChange, this);
        input.off(Input.EventType.GAMEPAD_INPUT, this.onGamepadInput, this);
        game.off(Game.EVENT_HIDE, this.clearAllInputs, this);
        this.clearAllInputs();
    }

    /** 在单人全屏与双人左右半屏之间切换 */
    public toggleSplitScreen(): void {
        this.setSplitScreen(!this._isSplitScreen);
    }

    /** 显式设置是否启用双人左右半屏分屏 */
    public setSplitScreen(enabled: boolean): void {
        this._isSplitScreen = enabled;

        if (this.player1Camera) {
            this.player1Camera.enabled = true;
            this.player1Camera.rect = enabled ? LEFT_HALF_RECT.clone() : FULL_RECT.clone();
        }
        if (this.player2Camera) {
            this.player2Camera.enabled = enabled;
            if (enabled) {
                this.player2Camera.rect = RIGHT_HALF_RECT.clone();
            }
        }

        if (this.singleHudNode) this.singleHudNode.active = !enabled;
        if (this.leftHudNode) this.leftHudNode.active = enabled;
        if (this.rightHudNode) this.rightHudNode.active = enabled;
        if (this.dividerNode) this.dividerNode.active = enabled;
    }

    /** 根据屏幕 X 坐标（像素，原点左下角）判断所属玩家 */
    public getPlayerIndexForScreenX(screenX: number): PlayerIndex {
        if (!this._isSplitScreen) return 1;
        const midX = screen.windowSize.width * 0.5;
        return screenX < midX ? 1 : 2;
    }

    /** 根据屏幕 X 坐标返回对应玩家相机 */
    public getCameraForScreenX(screenX: number): Camera | null {
        const playerIndex = this.getPlayerIndexForScreenX(screenX);
        return playerIndex === 1 ? this.player1Camera : this.player2Camera;
    }

    /** 按左右半屏归属将屏幕点击坐标转换为对应玩家相机的世界射线 */
    public screenPointToRayForPlayer(
        screenX: number,
        screenY: number,
        outRay: geometry.Ray = new geometry.Ray(),
    ): PlayerRayResult | null {
        const playerIndex = this.getPlayerIndexForScreenX(screenX);
        const camera = playerIndex === 1 ? this.player1Camera : this.player2Camera;
        if (!camera || !camera.enabled) return null;
        camera.screenPointToRay(screenX, screenY, outRay);
        return { playerIndex, camera, ray: outRay };
    }

    /** 查询指定玩家当前是否已绑定手柄 */
    public isGamepadConnected(playerIndex: PlayerIndex): boolean {
        for (const slot of this._gamepadSlots.values()) {
            if (slot === playerIndex) return true;
        }
        return false;
    }

    /** 读取指定玩家归一化后的移动向量（合并 1P WASD / 2P 方向键 与对应 deviceId 手柄） */
    public getPlayerMoveInput(playerIndex: PlayerIndex, out: Vec2 = new Vec2()): Vec2 {
        out.set(0, 0);

        const keys = playerIndex === 1 ? this._p1Keys : this._p2Keys;
        const map = playerIndex === 1 ? P1_KEY_DIRS : P2_KEY_DIRS;
        for (const code of keys) {
            const dir = map.get(code);
            if (!dir) continue;
            out.x += dir[0];
            out.y += dir[1];
        }

        for (const [deviceId, slot] of this._gamepadSlots.entries()) {
            if (slot !== playerIndex) continue;
            const padVec = this._gamepadState.get(deviceId);
            if (!padVec) continue;
            out.x += padVec.x;
            out.y += padVec.y;
            break;
        }

        const lenSq = out.lengthSqr();
        if (lenSq > 1) {
            const inv = 1 / Math.sqrt(lenSq);
            out.set(out.x * inv, out.y * inv);
        }
        return out;
    }

    /**
     * 动态防黑边适配策略（禁止 SHOW_ALL）：
     * - 屏幕更宽（如 21:9）时使用 FIXED_HEIGHT 保持纵向视野完整且无黑边；
     * - 屏幕更窄（如 4:3 / 16:10）时使用 FIXED_WIDTH 防止左右半屏 HUD 被裁切且无黑边。
     */
    public applyAspectRatioPolicy(): void {
        const winSize = screen.windowSize;
        if (winSize.width <= 0 || winSize.height <= 0 || this.designWidth <= 0 || this.designHeight <= 0) {
            return;
        }
        const designRatio = this.designWidth / this.designHeight;
        const actualRatio = winSize.width / winSize.height;
        const targetPolicy = actualRatio >= designRatio
            ? ResolutionPolicy.FIXED_HEIGHT
            : ResolutionPolicy.FIXED_WIDTH;

        if (this._currentPolicy === targetPolicy) return;
        this._currentPolicy = targetPolicy;
        view.setDesignResolutionSize(this.designWidth, this.designHeight, targetPolicy);
    }

    private onWindowOrCanvasResize(): void {
        this.applyAspectRatioPolicy();
    }

    private onKeyDown(event: EventKeyboard): void {
        if (P1_KEY_DIRS.has(event.keyCode)) {
            this._p1Keys.add(event.keyCode);
        } else if (P2_KEY_DIRS.has(event.keyCode)) {
            this._p2Keys.add(event.keyCode);
        }
    }

    private onKeyUp(event: EventKeyboard): void {
        this._p1Keys.delete(event.keyCode);
        this._p2Keys.delete(event.keyCode);
    }

    private onGamepadChange(event: EventGamepad): void {
        const gamepad = event.gamepad;
        if (!gamepad) return;

        if (gamepad.connected) {
            this.assignGamepadSlot(gamepad.deviceId);
        } else {
            this._gamepadSlots.delete(gamepad.deviceId);
            this._gamepadState.delete(gamepad.deviceId);
        }
    }

    private onGamepadInput(event: EventGamepad): void {
        const gamepad = event.gamepad;
        if (!gamepad) return;

        const slot = this.assignGamepadSlot(gamepad.deviceId);
        if (!slot) return;

        const move = this.readGamepadDirection(gamepad);
        let stored = this._gamepadState.get(gamepad.deviceId);
        if (!stored) {
            stored = new Vec2();
            this._gamepadState.set(gamepad.deviceId, stored);
        }
        stored.set(move.x, move.y);
    }

    private assignGamepadSlot(deviceId: number): PlayerIndex | null {
        const existing = this._gamepadSlots.get(deviceId);
        if (existing) return existing;

        const used = new Set(this._gamepadSlots.values());
        let nextSlot: PlayerIndex | null = null;
        if (!used.has(1)) nextSlot = 1;
        else if (!used.has(2)) nextSlot = 2;

        if (nextSlot) {
            this._gamepadSlots.set(deviceId, nextSlot);
        }
        return nextSlot;
    }

    private readGamepadDirection(gamepad: GamepadDevice): Vec2 {
        const stick = gamepad.leftStick.getValue();
        const deadzone = Math.max(0, Math.min(0.9, this.stickDeadzone));
        let x = Math.abs(stick.x) >= deadzone ? stick.x : 0;
        let y = Math.abs(stick.y) >= deadzone ? stick.y : 0;

        if (gamepad.dpad.left.getValue() > 0) x -= 1;
        if (gamepad.dpad.right.getValue() > 0) x += 1;
        if (gamepad.dpad.down.getValue() > 0) y -= 1;
        if (gamepad.dpad.up.getValue() > 0) y += 1;

        return new Vec2(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
    }

    private clearAllInputs(): void {
        this._p1Keys.clear();
        this._p2Keys.clear();
        this._gamepadState.clear();
    }
}

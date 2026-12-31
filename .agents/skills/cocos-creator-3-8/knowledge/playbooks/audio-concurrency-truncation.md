# 多音效并发截断与语音池限流排障剧本（Cocos Creator 3.8.8）

本剧本仅聚焦单一缺陷：**多音效同时触发时的截断、小游戏端延迟与 `InnerAudioContext` 泄漏**（混音、响度与音量闪避另见通用 `audio-design` 技能）。

关联文档：[玩法开发](../domains/gameplay.md) · [工程硬规则](../core/rules.md)

## 1. 截断根因速查

1. **单组件复用 `play()`**：对同一个 `AudioSource` 连续调用 `play()`，后一音会立刻掐断前一音。
2. **高频 `playOneShot()` 击穿并发上限**：连续挖矿、批量拾取、双人同屏并发调用 `playOneShot()` 会打满 `AudioSource.maxAudioChannel` / 小游戏 `InnerAudioContext` 并发上限（真机通常仅 `4–8` 路稳定并发），引擎强制 `stop()` 旧音效造成截断与 Android 延迟，且被强停实例可能不触发 `ended` 回调，引发 `Too many InnerAudioContext instance` 泄漏。
3. **BGM 与短音效共用通道池**：高频杂音打满池后把背景音乐或关键提示音挤停。

## 2. 四条硬防线（缺一不可）

1. **BGM 独立 `AudioSource` 通道**：挂载在常驻单例专用子节点上，绝不进入短音效语音池。
2. **固定容量 `AudioSource` 语音池（Voice Pool）**：小游戏默认 `6` 路（上限 `8` 路）；高频短音效禁用 `playOneShot()`，改用池内 `source.clip = clip; source.play()` 复用。
3. **优先级抢占（Priority Stealing）**：按重要度分级（高：重要结算/UI > 中：核心事件 > 低：高频动作）。池满时**仅高优先级可抢占最旧的低优先级**；低优先级遇到满池直接丢弃，绝不掐断高优先级。
4. **同音冷却（Cooldown）+ 同类并发上限（Per-Cue Cap）**：同一音效设置 `50–85ms` 冷却窗且同类最多同时占 `2` 路；持续性动作（如按住吸矿、摇盘）改为单路循环音而非高频点播。

## 3. 最小可复用 TypeScript 模板（`SfxVoicePool.ts`）

```ts
import { _decorator, AudioClip, AudioSource, Component, director, Game, game, Node } from 'cc';

const { ccclass, property } = _decorator;

export interface SfxPlayOptions {
    /** 优先级：数值越大越不容易被抢占（默认 0=低） */
    priority?: number;
    /** 同名音效冷却时间（毫秒，建议 50–85ms） */
    cooldownMs?: number;
    /** 同名音效最大并发路数（默认 2） */
    maxSameCue?: number;
    /** 单次音量缩放 [0, 1] */
    volume?: number;
}

interface ActiveVoice {
    source: AudioSource;
    key: string;
    priority: number;
    startedAt: number;
}

@ccclass('音效语音池')
export class SfxVoicePool extends Component {
    private static _instance: SfxVoicePool | null = null;

    public static get instance(): SfxVoicePool | null {
        return SfxVoicePool._instance;
    }

    @property({ displayName: '语音池容量', tooltip: '小游戏真机建议 6 路，上限 8 路，防止击穿并发通道' })
    public poolSize: number = 6;

    @property({ displayName: '默认同音冷却毫秒', tooltip: '同一音效两次触发之间的最短间隔（ms）' })
    public defaultCooldownMs: number = 65;

    private _bgmSource: AudioSource | null = null;
    private readonly _freeSources: AudioSource[] = [];
    private readonly _activeVoices: ActiveVoice[] = [];
    private readonly _lastPlayAt = new Map<string, number>();

    protected onLoad(): void {
        if (SfxVoicePool._instance && SfxVoicePool._instance !== this) {
            this.node.destroy();
            return;
        }
        SfxVoicePool._instance = this;
        director.addPersistRootNode(this.node);

        const bgmNode = new Node('背景音乐通道');
        this.node.addChild(bgmNode);
        this._bgmSource = bgmNode.addComponent(AudioSource);
        this._bgmSource.loop = true;

        const size = Math.max(1, Math.min(8, Math.floor(this.poolSize)));
        for (let i = 0; i < size; i += 1) {
            const node = new Node(`音效通道_${i}`);
            this.node.addChild(node);
            const source = node.addComponent(AudioSource);
            source.loop = false;
            this._freeSources.push(source);
        }
    }

    protected onEnable(): void {
        game.on(Game.EVENT_HIDE, this.onAppHide, this);
        game.on(Game.EVENT_SHOW, this.onAppShow, this);
    }

    protected onDisable(): void {
        game.off(Game.EVENT_HIDE, this.onAppHide, this);
        game.off(Game.EVENT_SHOW, this.onAppShow, this);
    }

    protected onDestroy(): void {
        if (SfxVoicePool._instance === this) {
            SfxVoicePool._instance = null;
        }
    }

    public playBgm(clip: AudioClip | null, volume: number = 0.4): void {
        if (!clip || !this._bgmSource) return;
        this._bgmSource.stop();
        this._bgmSource.clip = clip;
        this._bgmSource.volume = Math.max(0, Math.min(1, volume));
        this._bgmSource.loop = true;
        this._bgmSource.play();
    }

    public playSfx(key: string, clip: AudioClip | null, options: SfxPlayOptions = {}): boolean {
        if (!clip) return false;
        const now = Date.now();
        const cooldownMs = options.cooldownMs ?? this.defaultCooldownMs;
        const lastAt = this._lastPlayAt.get(key) ?? 0;
        if (cooldownMs > 0 && now - lastAt < cooldownMs) return false;

        this.reclaimFinishedVoices();

        const maxSameCue = Math.max(1, options.maxSameCue ?? 2);
        let sameCueCount = 0;
        for (const v of this._activeVoices) {
            if (v.key === key) sameCueCount += 1;
        }
        if (sameCueCount >= maxSameCue) return false;

        const priority = options.priority ?? 0;
        let source = this._freeSources.pop() ?? null;
        if (!source) {
            let victimIndex = -1;
            for (let i = 0; i < this._activeVoices.length; i += 1) {
                const candidate = this._activeVoices[i];
                if (candidate.priority >= priority) continue;
                if (
                    victimIndex === -1
                    || candidate.priority < this._activeVoices[victimIndex].priority
                    || (candidate.priority === this._activeVoices[victimIndex].priority
                        && candidate.startedAt < this._activeVoices[victimIndex].startedAt)
                ) {
                    victimIndex = i;
                }
            }
            if (victimIndex === -1) return false;
            const victim = this._activeVoices.splice(victimIndex, 1)[0];
            victim.source.stop();
            source = victim.source;
        }

        source.clip = clip;
        source.volume = Math.max(0, Math.min(1, options.volume ?? 1));
        source.loop = false;
        source.play();

        this._lastPlayAt.set(key, now);
        this._activeVoices.push({ source, key, priority, startedAt: now });
        return true;
    }

    private reclaimFinishedVoices(): void {
        for (let i = this._activeVoices.length - 1; i >= 0; i -= 1) {
            const voice = this._activeVoices[i];
            if (!voice.source.playing) {
                this._activeVoices.splice(i, 1);
                this._freeSources.push(voice.source);
            }
        }
    }

    private onAppHide(): void {
        for (const v of this._activeVoices) {
            v.source.stop();
            this._freeSources.push(v.source);
        }
        this._activeVoices.length = 0;
        this._bgmSource?.pause();
    }

    private onAppShow(): void {
        this._bgmSource?.play();
    }
}
```

## 4. 验收清单

- [ ] 1 秒内连发 20+ 次同音效无截断爆音，且同时活跃 `AudioSource` 不超池上限；
- [ ] 高频低优音效触发时，正在播放的高优提示音与 BGM 不被掐断；
- [ ] 抖音/微信小游戏 Android 真机连续触发无 `Too many InnerAudioContext instance` 警告或明显延迟；
- [ ] 切后台再恢复（`EVENT_HIDE`/`EVENT_SHOW`）无叠音或假占槽；
- [ ] 双人分屏场景仅挂一套常驻音频管理节点，不按相机/角色重复播放 BGM。

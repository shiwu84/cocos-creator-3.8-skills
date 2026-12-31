# 工程硬规则（Cocos Creator 3.8.8）

本文件是本项目所有场景、预制体、资产与脚本的强制基准。新建或修改资产前逐条对齐，并在提交前执行统一验证流水线（`node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .`）。

## 1. P0 / P1 / P2 三级规范优先级矩阵与冲突裁决

所有自动校验规则统一按 **P0 / P1 / P2** 三级治理（权威注册表由规则引擎维护）：

| 优先级 | 含义与门禁策略 | 对应规则 ID |
| --- | --- | --- |
| **P0** | **阻断级不变量**：影响引擎正确性、防黑边、内存安全、资产完整性或编译通过。默认阻断交付，**禁止在 `.cocos-skill.json` 中静默豁免或降级**。 | `V00_P0_OVERRIDE_FORBIDDEN`、`V01_FORBIDDEN_API`、`V04_DIRECT_POS_MUTATION`、`V05_SHOW_ALL_OR_EXACT_FIT`、`V06_REMOVE_BUNDLE_WITHOUT_RELEASE`、`V07_ASSETS_AND_META`、`V08_TYPESCRIPT_CHECK` |
| **P1** | **高优工程规范**：保障编辑器所见即所得、中文协作可读性与 `1280×720` 多比例适配。允许在 `.cocos-skill.json` 中按真实需求显式覆盖。 | `V02_PROPERTY_CN_META`、`V03_CN_NAMING`、`V04_WYSIWYG_STATIC_UI`、`V04_WIDGET_ALWAYS`、`V05_NON_1280x720`、`V05_MISSING_WIDGET` |
| **P2** | **性能与稳定性建议**：消除隐蔽泄漏、重复注册与帧热路径抖动，可结合实际剖析结果按项目需要调整或豁免。 | `V06_UNMATCHED_LISTENER`、`V06_PERSIST_SINGLETON_GUARD`、`V09_HOT_PATH_ANTI_PATTERN` |

### 1.1 四条冲突裁决顺序

当规则、文档、编辑器资产与项目配置之间出现分歧时，严格按以下顺序裁决：

1. **`P0 > P1 > P2`**：高优先级规则无条件覆盖低优先级建议。
2. **`工程实际 temp/declarations/cc.d.ts > 文档缓存`**：若手册描述与目标工程生成的 `cc.d.ts` 不一致，以真实声明文件为准（并反哺更新文档或记录 `lessons.jsonl`）。
3. **`编辑器所见即所得（.scene/.prefab）> 脚本静态假设`**：节点的层级、初始 Transform、`UITransform`、`Widget` 与相机参数以场景/预制体实际序列化内容为事实源。
4. **`.cocos-skill.json 显式 P1/P2 覆盖 > 默认规则（禁止静默跳过 P0）`**：合法的项目级白名单/规则覆盖仅限 P1/P2。

### 1.2 项目级覆盖配置（`.cocos-skill.json`）

可在目标游戏工程根目录放置可选的 `.cocos-skill.json`，用于显式声明项目特例（**仅限 P1 / P2**）：

```json
{
  "allowedEnglishNodes": ["CustomAnchor"],
  "disabledRules": ["V09_HOT_PATH_ANTI_PATTERN"]
}
```

- **P0 保护**：在 `disabledRules` 中写入任意 P0 规则（例如 `V01_FORBIDDEN_API`）会立即触发 `V00_P0_OVERRIDE_FORBIDDEN`（**P0**）并令校验失败；配置文件本身 JSON 损坏或字段非法会触发 `V00_CONFIG_ERROR`。
- **可审计原则**：仅在确实存在历史节点名或经实测无风险的热路径时启用覆盖，避免大面积静音。

## 2. 引擎版本与 API 边界（P0）

- 仅面向 **Cocos Creator 3.8.8** 官方公开 API，脚本统一从 `'cc'` 与 `'cc/env'` 导入。
- 调用陌生 API 前，先核对工程生成的 `temp/declarations/cc.d.ts` 或运行 `node .agents/skills/cocos-creator-3-8/scripts/capabilities.cjs <符号> --project . --kind api --exact`。
- 严禁使用 2.x / 旧 3.x 废弃 API 及非 3.8.8 语法；完整禁用与迁移清单见 [api-3.8.8.md](api-3.8.8.md)。
- 文本描边与阴影统一配置在 `Label` 组件本身（`enableOutline` / `outlineColor` / `outlineWidth`、`enableShadow` / `shadowColor` / `shadowOffset` / `shadowBlur`），使用系统字体或 TTF 且避免 `CacheMode.CHAR`。

## 3. 双人左右半屏分屏与通用设计分辨率（默认 `1700×720`）

- 设计分辨率以项目 `settings/v2/packages/project.json` 为准，可在 `.cocos-skill.json` 通过 `designResolution` 显式声明（未配置时默认按默认双人横屏基准 **`1700 × 720`** 核验，`V05_NON_TARGET_RESOLUTION`，P1）。
- 在 `settings/v2/packages/project.json` → `general.designResolution` 中配置目标宽高（默认 `width: 1700`、`height: 720`）、`fitHeight: true`、`fitWidth: false`（并在运行时按实际宽高比动态切换 `ResolutionPolicy.FIXED_HEIGHT` / `ResolutionPolicy.FIXED_WIDTH`）。
- **严禁**使用 `ResolutionPolicy.SHOW_ALL`（产生上下/左右黑边）或 `ResolutionPolicy.EXACT_FIT`（画面拉伸变形）（`V05_SHOW_ALL_OR_EXACT_FIT`，P0）。
- **双人模式固定为左右各半屏**：
  - 1P 相机：`camera1P.rect = new Rect(0, 0, 0.5, 1)`（默认 `1700×720` 下逻辑视口 `850 × 720`）。
  - 2P 相机：`camera2P.rect = new Rect(0.5, 0, 0.5, 1)`（默认 `1700×720` 下逻辑视口 `850 × 720`）。
  - 单人/菜单/大厅态：主相机恢复 `new Rect(0, 0, 1, 1)`，关闭 2P 相机。
  - HUD 采用百分比 `Widget` 锚定（`左屏HUD`、`右屏HUD`、`分屏分割线`），详情见 [../domains/split-screen.md](../domains/split-screen.md)。

## 4. 编辑器所见即所得（WYSIWYG）与代码控制边界

开发者打开 `.scene` 或 `.prefab` 时看到的静态排版必须与运行时初始画面一致。按以下边界严格分工：

| 内容类别 | 唯一配置源 | 允许的代码操作 |
| --- | --- | --- |
| 静态 UI 布局（按钮、面板、标签、图标、分割线、过场遮罩、加载进度条） | Cocos Creator 编辑器（`.scene` / `.prefab`） | 通过 `@property` 绑定引用；仅更新动态文本、进度、`active`、`UIOpacity` 淡入淡出 |
| 静态场景道具、背景层、装饰物 | 编辑器场景层级与 Transform | 仅在交互触发时播放受击、破坏或显隐变化 |
| 出生点与刷怪锚点（如 `玩家1出生点`、`玩家2出生点`、`敌人刷新点`） | 编辑器空节点（Position / Rotation） | 只读锚点世界/局部坐标，用于摆放或生成实体，禁止硬编码坐标覆盖 |
| 预制体内部子节点结构与初始外观 | 编辑器 `.prefab` 资产 | 运行时通过 `instantiate(prefab)` 或 `NodePool` 复用，不手搓静态子节点树 |
| 节点初始 Position / Rotation / Scale、`UITransform` 尺寸与锚点、`Widget` 边距/对齐 | 编辑器 Inspector | 运行时保留初始值，仅在需要移动/缩放动画时基于初始值做相对变换 |
| 默认相机位置、FOV、`orthoHeight`、`clearFlags`、`visibility` 层级 | 编辑器 `Camera` 组件 | 运行时仅修改 `Camera.rect`（分屏切换）、跟随偏移、震动或开关 `enabled` |
| 运行时动态实体（子弹、敌人、掉落物、特效、浮动伤害字） | 编辑器制作 `.prefab` 模板 | 代码通过 `instantiate` / `NodePool` 动态生成、定位与回收 |
| 实时状态与动效 | TypeScript 组件脚本 | 位移、旋转、跳跃、击退、物理速度、`tween` 动效、过场进度、输入响应 |

若纯动态池化元素（如世界飘字、运行时临时占位节点）确实需要在脚本内执行 `new Node` 并挂载 UI 组件，可在对应创建处显式添加 `// @cocos-skill-allow: dynamic-pool` 注释以豁免 `V04_WYSIWYG_STATIC_UI`（仅限该 P1 规则，严禁用于静态 UI 或 P0 规则）。

**`Widget` 与动画协同红线（`V04_WIDGET_ALWAYS`，P1）**：
- 严禁对启用了 `Widget.AlignMode.ALWAYS` 的节点直接调用 `setPosition` 或 `setContentSize`（每帧会被 `Widget` 覆盖导致抖动或失效）。
- 需要代码位移或缩放的 UI，二选一：将 `Widget.alignMode` 设为 `ONCE` / `ON_WINDOW_RESIZE`；或保持外层容器由 `Widget` 锚定，仅对内层子节点执行 `tween` / 位移。
- 修改节点位置统一调用 `node.setPosition(...)`，严禁直接修改 `node.position.x/y/z`（`V04_DIRECT_POS_MUTATION`，P0）。

## 5. `@property` 中文 `displayName` 与 `tooltip` 规范（P1）

脚本中每一个暴露给编辑器的 `@property` **必须**包含中文 `displayName` 和 `tooltip`（`V02_PROPERTY_CN_META`）。严禁裸写 `@property` 或 `@property(Type)`。

```ts
import { _decorator, Component, Label, Node, Prefab } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('关卡HUD示例')
export class LevelHudExample extends Component {
    @property({ type: Label, displayName: '得分文本', tooltip: '显示当前对局实时得分的标签组件' })
    public scoreLabel: Label | null = null;

    @property({ type: Node, displayName: '玩家1出生点', tooltip: '编辑器中摆放的玩家1初始出生锚点' })
    public player1Spawn: Node | null = null;

    @property({ type: Prefab, displayName: '子弹预制体', tooltip: '发射时从对象池或实例化生成的子弹预制体' })
    public bulletPrefab: Prefab | null = null;

    @property({ displayName: '移动速度', tooltip: '单位：像素/秒，控制角色水平与垂直移动速率' })
    public moveSpeed: number = 320;
}
```

- 引用节点/组件/资源时显式写明 `type`（数组写法：`type: [Node]`）。
- `displayName` 控制 Inspector 标签，保持简短准确的中文名词；`tooltip` 说明单位、用途或约束条件。
- 禁用写法示例（仅作反例警示）：`@property scoreLabel: Label | null = null;`、`@property(Node) spawnPoint: Node | null = null;`。

## 6. 中文节点与预制体命名规范（P1）

- 所有业务场景节点名称**必须使用中文**（`V03_CN_NAMING`），清晰表达职责：
  - 界面与 HUD：`主菜单`、`单屏HUD`、`左屏HUD`、`右屏HUD`、`分屏分割线`、`安全区域`、`全屏背景`、`得分文本`、`开始按钮`
  - 过场与管理：`过场管理器`、`过场遮罩`、`加载进度条`、`加载提示文本`、`游戏控制器`
  - 角色与锚点：`玩家1`、`玩家2`、`玩家角色`、`受击目标`、`玩家1出生点`、`玩家2出生点`、`敌人刷新点`
- **唯一例外**：Cocos Creator 新建场景自带的内置模板节点 `Canvas`、`Camera`（以及旧模板中的 `Main Camera`，新项目统一优先使用 `Canvas` 与 `Camera`），或在 `.cocos-skill.json` 中经 `allowedEnglishNodes` 显式放行的历史节点名。
- 所有 `.prefab` **文件名**与**预制体根节点名**必须使用中文，例如：`玩家角色.prefab`（根节点 `玩家角色`）、`过场动画层.prefab`（根节点 `过场管理器`）、`子弹预制体.prefab`（根节点 `子弹`）。
- TypeScript 类名/文件名保持 PascalCase 英文标识符（如 `SplitScreenController.ts`），`@ccclass('...')` 与文件类名保持清晰稳定，避免重复类名冲突。

## 7. `Widget` 多分辨率防黑边检查清单

在每次修改 UI、背景或分屏 HUD 后，按以下清单核验（详细方案见 [../domains/ui-adaptation.md](../domains/ui-adaptation.md)）：

- [ ] 全屏背景（`全屏背景`）与过场遮罩（`过场遮罩`）置于 `SafeArea` **外层**，并挂载 `Widget` 四边绝对边距为 `0`（`top/bottom/left/right = 0`）。
- [ ] 可交互按钮与关键状态栏放在 `安全区域`（`SafeArea`）**内层**，防止刘海/圆角遮挡。
- [ ] 双人分屏 `左屏HUD` 使用 `left=0, isAbsoluteRight=false, right=0.5`；`右屏HUD` 使用 `isAbsoluteLeft=false, left=0.5, right=0`；`分屏分割线` 水平居中且上下贴边为 `0`。
- [ ] 项目基准比例（默认 `1700×720`）及常见比例 `1280×720`（16:9）、`1680×720`（21:9）、`1024×768`（4:3）、`1152×720`（16:10）均**无黑边、无拉伸、无关键 HUD 裁切**。
- [ ] 动态监听 `screen.on('window-resize', ...)` 与 `view.on('canvas-resize', ...)` 均在 `onEnable` 注册、`onDisable` 注销，无泄漏（`V06_UNMATCHED_LISTENER`，P2）。

## 8. 资产身份、`.meta`/UUID 与 Asset Bundle 完整性（P0）

- 创建或移动资产时，必须成对保留原 `.meta` 文件与 UUID，**严禁**手改 UUID、场景/预制体局部 `__id__` 索引，或手动修改 `library/`、`temp/`、`build/` 来修复引用。
- 删除任何资产前，排查场景、预制体、脚本动态路径和构建配置中的引用。
- Asset Bundle 目录与同级 `.meta`（含 `userData.isBundle: true`）须成对移动、重命名或删除；释放旧包须先 `bundle.releaseAll()` 再 `assetManager.removeBundle(bundle)`（`V06_REMOVE_BUNDLE_WITHOUT_RELEASE`，P0）。保持 `resources/` 精简，通用资源归入 `common` Bundle，详见 [../domains/bundle-and-preload.md](../domains/bundle-and-preload.md)。
- 每次提交前，从游戏工程根目录运行：

```sh
# 推荐：一键运行资产 + 规则 + 类型验证流水线
node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project .

# 单独检查 Git 暂存区中的 assets/ 变更（全量加 --all）
node .agents/skills/cocos-creator-3-8/scripts/check-assets.cjs --all
```

该检查覆盖：成对 `.meta`、Asset Bundle 目录与同级 `.meta` 的 `userData.isBundle` 完整性、JSON 合法性与非空 `uuid`、`.scene`/`.prefab` 的局部 `__id__` 越界（自动跳过 LFS 指针）。退出码：`0` 通过、`1` 发现问题、`2` 参数或读取错误。跨资产引用完整性仍须通过 Cocos Creator AssetDB 导入与实际预览核验。

## 9. 改动范围与验证证据

- 只改当前任务相关文件，保留团队已有的未保存场景与其他未提交改动。
- 源码、配置与文档不得包含真实密钥、私钥或会话凭据。
- 本地开发与验证不自动代表发布、上传、覆盖签名或修改生产配置。
- 汇报结论须与证据层级匹配：编辑器读回、TypeScript 编译、Web 预览截图、小游戏开发者工具与真机运行分别记录，见 [../domains/build-platform-verify.md](../domains/build-platform-verify.md)。

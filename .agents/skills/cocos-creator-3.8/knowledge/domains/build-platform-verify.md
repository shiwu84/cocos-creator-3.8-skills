# Cocos Creator 3.8.8 构建、平台适配与验证参考

本文说明 **Cocos Creator 3.8.8** 的官方命令行构建、本地预览与独立静态服务、小游戏模板适配、3.8.8 原生平台更新（Android 16KB / HarmonyOS NEXT API 21）、Creator 3.x Profiler 诊断以及 **双人左右分屏（公司默认 `1700×720` 横屏）**跨平台冒烟验收流程。

## 1. 提交前静态核验与本地 Web 预览

在触发正式构建或提交代码前，优先运行随包提供的零依赖 Node.js 检查脚本（可在项目根目录直接执行）：

```sh
# 1. 全量审计 assets/（检查 .meta 配对、Bundle 标记、合法 JSON 与 UUID、场景/Prefab __id__ 越界）
node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs --all

# 2. 检查所有场景挂载的脚本组件及 autoReleaseAssets 设置
node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs

# 3. 查验当前工程 API/配置声明（依赖项目生成的 temp/declarations/cc.d.ts）
node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs Label.enableOutline --project .
```

- **编辑器实时预览**：启动 Cocos Creator 3.8.8 后可直接在浏览器预览（默认 `http://localhost:7456`）或使用原生模拟器预览。
- **独立静态服务验证 Web 构建产物**：禁止用 `file://` 直接打开构建包；使用随包 `serve-web.cjs`（仅监听 `127.0.0.1`）：

```sh
node .agents/skills/cocos-creator-3.8/scripts/serve-web.cjs --dir build/web-mobile --port 8765
```

浏览器打开 `http://127.0.0.1:8765` 完成 `1700×720` 与多比例验收（第 6 节）。

## 2. Cocos Creator 3.8.8 官方 CLI 构建

### 2.1 命令格式

```powershell
# Windows（内联参数示例）
& "C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" `
  --project "C:\path\to\game" `
  --build "platform=web-mobile;debug=true;outputName=web-mobile"

# 推荐：使用从构建面板导出的配置文件 JSON，避免引号转义问题
& "C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" `
  --project "C:\path\to\game" `
  --build "configPath=C:\path\to\buildConfig_web-mobile.json"
```

```sh
# macOS 示例
/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
  --project "/path/to/game" \
  --build "platform=web-mobile;debug=false"
```

### 2.2 构建退出码与排障

| 退出码 | 含义 | 排查方式 |
| --- | --- | --- |
| **`36`** | **构建成功** | 继续执行产物检查、服务预览或真机安装验收 |
| **`32`** | **参数无效** | 检查 `--project` 是否存在、`--build` 分号格式或 `configPath` JSON 是否合法 |
| **`34`** | **构建过程中发生意外错误** | 查看项目 `temp/logs/` 或 `logDest` 指定日志；确认编辑器 UI 未占用项目锁、CI 对 `temp/` 与 `library/` 有写权限 |

> **安全提醒**：不要将个人机器路径、开发者工具安装路径、生产签名密钥或真实 AppID 凭证提交到公共仓库默认值。

## 3. 小游戏与多平台构建适配

### 3.1 常用平台注册名与编译宏对照

| 平台宿主 | CLI `platform` 参数 | 编译期宏（`cc/env` / 引擎宏） | 重点核对项 |
| --- | --- | --- | --- |
| Web 移动 / 桌面 | `web-mobile` / `web-desktop` | `HTML5` | 屏幕方向、本地 HTTP 服务、浏览器 WebGL2 / WebGPU 回退 |
| 微信小游戏 | `wechatgame` | `WECHAT` | `game.js`、`game.json`、`project.config.json`、主包体积、分包与 `workers` 配置 |
| 抖音/字节跳动小游戏 | `bytedance-mini-game` | `BYTEDANCE` | 入口文件、宿主 `tt` API 能力探测、分包加载 |
| 支付宝小游戏 | `alipay-mini-game` | `ALIPAY` | 宿主 `my` API、窗口安全区与音频行为 |
| OPPO 小游戏 | `oppo-mini-game` | `OPPO` | `manifest.json`、签名主体、RPK 包安装与首屏 |
| vivo 小游戏 | `vivo-mini-game` | `VIVO` | `manifest.json`、分包、签名与 RPK 真机运行 |
| Android 原生 | `android` | `NATIVE` / `ANDROID` | 16KB Page Size、`PROP_ENABLE_COMPRESS_SO`、NDK/ABI |
| HarmonyOS NEXT | `harmonyos-next` | `NATIVE` / `OHOS` | API 21（6.0.1）、游戏手柄、全屏触摸坐标与 `.wasm` |

### 3.2 `build-templates/<platform>/` 与运行时适配边界

- **模板定制**：针对单一项目的入口修改、图标、启动页或第三方 SDK 注入，统一放在项目根目录 `build-templates/<平台注册名>/` 下（例如 `build-templates/wechatgame/game.json`），避免直接手改 `build/` 输出目录导致下次构建被覆盖。
- **生命周期与安全区**：在组件 `onEnable` 成对订阅 `game.on(Game.EVENT_HIDE, ...)` 与 `game.on(Game.EVENT_SHOW, ...)`，并在 `onDisable` 解绑。区分 `sys.platform`、`sys.os`、`sys.isMobile` 与 `sys.hasFeature(...)`；安全区优先挂载 `SafeArea` 组件或使用无参 `sys.getSafeAreaRect()` 读取设计分辨率坐标系安全区并核对与 `Canvas` 的对齐（见 [ui-adaptation.md](./ui-adaptation.md)）。
- **业务平台能力隔离**：登录、激励视频、分享、支付等厂商 SDK 能力封装在项目独立的平台适配器中，显式处理 **成功 / 用户取消 / 暂不可用 / 权限拒绝 / 平台不支持** 五类结果，不污染核心玩法脚本。
- **音频手势与触控**：确认冷启动首次手势可发声、切后台恢复无叠音；在目标宿主验证多触点 ID 与 `TOUCH_CANCEL`（对双人左右半屏同屏触控尤为关键）。
- **分包与远程 Bundle**：主包仅保留启动必需资源，关卡与共享资源遵循 [bundle-and-preload.md](./bundle-and-preload.md)；修改压缩方式、Wasm 或远程 Bundle 后核对 `game.json` 分包目录与实际产物路径。
- **Worker 多线程声明**：**`WorkerPool` 不是 Cocos Creator 3.8.8 内置 API**（除非在当前项目的 `temp/declarations/cc.d.ts` 中核实存在）。需要 Worker 时：
  - Web 环境检测 `typeof Worker === 'function'` 后使用标准 `new Worker(...)`；
  - 微信小游戏检测 `typeof wx !== 'undefined' && typeof wx.createWorker === 'function'` 后使用 `wx.createWorker('workers/...')`（须在 `game.json` 配置 `"workers"` 并在 `build-templates/wechatgame/` 中维护脚本）；
  - 缺失能力或初始化失败时必须走明确的同步回退路径。

## 4. Creator 3.8.8 原生平台重点更新

### 4.1 Android：16KB Page Size 与 `PROP_ENABLE_COMPRESS_SO`

- **16KB Page Size 支持**：Creator 3.8.8 已适配 Android 16KB 内存页对齐要求（满足 Google Play 与新一代 Android 设备兼容标准）。构建后须连同所有接入的第三方原生 SDK `.so` 一并核查 ELF 16KB 对齐状态。
- **`PROP_ENABLE_COMPRESS_SO`**：在 Android 工程构建属性中新增 `PROP_ENABLE_COMPRESS_SO`，用于显式控制打包时是否压缩动态库（`.so`）：
  - 压缩可减小 APK/AAB 下载体积，但会增加安装/解压或加载行为约束；
  - 不压缩（配合 16KB 对齐）有利于直接内存映射与 16KB 页面规范要求。按发行渠道与包体指标核验并在真机启动复测。

### 4.2 HarmonyOS NEXT：Game Controller 与 API 21

- Creator 3.8.8 新增 **HarmonyOS NEXT 游戏手柄（Game Controller）支持**与设备类型属性，支持 **HarmonyOS 6.0.1（API 21）**。
- 3.8.8 同步修复了 HarmonyOS NEXT 上全屏切换后的触摸坐标偏移及 `.wasm` 初始化问题；开发双人手柄游戏时，结合 [split-screen.md](./split-screen.md) 在目标设备验证双手柄 `deviceId` 独立映射、断连重连及全屏切换后左右半屏触控精度。
- 区分华为快游戏与原生 HarmonyOS NEXT，二者构建目标、签名和调试工具完全不同。

## 5. Creator 3.x Profiler 性能诊断

- **轻量实时统计**：开发包内启用 `profiler.showStats()` / `profiler.hideStats()`，实时查看帧耗时、DrawCall、顶点/三角形、`device.memoryStatus`（详见 [render-pipeline.md](./render-pipeline.md)）。
- **深度剖析（`cocos-profiler-p0`）**：HTML5 与微信小游戏可使用 Creator 3.x 商店扩展「cocos性能全面剖析」（包标识 `cocos-profiler-p0`）：
  1. 在扩展的构建设置开启 **Profiler**（需状态/事件时再开 **Trace**），开启调试与 Source Map、关闭 MD5 Cache 构建诊断副本（注意插桩会产生额外开销，**最终帧时间 P50/P95 必须在普通发布包真机复测**）。
  2. 操作目标路径（如触发双人战斗、第三次命中打开结算、重开）后导出 `.cprof` / `.cctrace`。
  3. 定位 CPU 热点、逐次 DrawCall（或 WebGPU 探针管线状态）以及进退场内存变化；支持通过扩展随包提供的 `scripts/mcp.cjs`（Node.js 22+ stdio MCP）离线查询录制。
- 原生应用（Android / iOS / HarmonyOS NEXT）使用对应系统的原生 GPU/CPU 抓帧与性能分析器。

## 6. `PlatformSmoke.ts` 跨平台冒烟与双人分屏验收清单

将随包示例 [../../examples/PlatformSmoke.ts](../../examples/PlatformSmoke.ts) 挂载到开发场景的中文节点（如 `平台冒烟检测`），在真实构建包中运行并记录控制台输出与截图：

1. 启动后核对 `[platform-capabilities]`：`sys.platform`、`sys.os`、`sys.isMobile`、`sys.hasFeature`（触摸/手柄/安全区/WASM）、`director.root?.device.gfxAPI`。
2. 连续执行 **切后台 → 恢复** 两轮以及横屏旋转，核对 `[platform-lifecycle]` 与 `[platform-layout]`（`screen.windowSize`、`view.getVisibleSize()`、`sys.getSafeAreaRect()`）。
3. 按以下矩阵逐项验收（公司默认 `1700×720` 横屏基准，严禁 `SHOW_ALL` 黑边）：

| 分辨率 / 比例 | 单人全屏模式 | 双人左右分屏（`左屏HUD` + `右屏HUD`） | 通过标准 |
| --- | --- | --- | --- |
| `1700×720` (公司默认) | `Rect(0, 0, 1, 1)` | 左右各 `850×720` | 背景铺满无黑边，分割线精确居中，全部按钮文字完整可读 |
| `1280×720` (16:9) | `Rect(0, 0, 1, 1)` | 左右各半屏 | `FIXED_WIDTH` 上下铺满无黑边，左右 HUD 完整可读 |
| `1680×720` (21:9) | 超宽横屏无黑边 | 左右各占 50% 宽度 | `Widget` 贴边元素不悬空脱节，安全区避开刘海/圆角 |
| `1024×768` (4:3) | 偏方屏无黑边 | 左右各占 50% 宽度 | 切换动态适配策略后双方核心 HUD 均不被左右裁切 |
| `1152×720` (16:10) | 常见平板/笔记本横屏 | 左右各占 50% 宽度 | 射线拾取与触控半屏判定精确对应各自 `Camera` |

4. **交互与稳定性验收**：
   - 双人键盘（1P `WASD`、2P 方向键）/ 手柄（独立 `deviceId`）/ 双指左右半屏同时操作互不串扰；
   - 受击闪白仅作用于被击中对象（[effect-material.md](./effect-material.md)）；
   - Spine 动画事件与抢断正常（[spine.md](./spine.md)）；
   - 过场常驻节点（[scene-transition-persist.md](./scene-transition-persist.md)）遮罩全程无黑边露缝；
   - 切后台恢复无卡键、无叠音、无画面偏移；
   - 调试统计面板打开时左下角关键文案与按钮可操作。
5. **交付证据记录模板**：记录构建命令与退出码（期望 `36`）、产物目录、实际测试环境（模拟器 / 真机型号 / 系统版本 / 小游戏基础库）、实际 `gfxAPI`、日志截图位置，以及**尚未验证的目标平台清单**（切勿将模拟器结果等同真机验收）。

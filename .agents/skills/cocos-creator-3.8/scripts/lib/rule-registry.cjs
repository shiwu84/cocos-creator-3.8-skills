'use strict';

const path = require('node:path');
const { statIfPresent, readJsonSafe, toPosix } = require('./fs-utils.cjs');

const PRIORITY_RANK = Object.freeze({
    P0: 0,
    P1: 1,
    P2: 2,
});

const DEFAULT_DESIGN_RESOLUTION = Object.freeze({
    width: 1700,
    height: 720,
});

const RULE_GROUPS = Object.freeze([
    'V00_CONFIG_ERROR',
    'V01_FORBIDDEN_API',
    'V02_PROPERTY_CN_META',
    'V03_CN_NAMING',
    'V04_WYSIWYG_BOUNDARY',
    'V05_RESOLUTION_AND_WIDGET',
    'V06_LIFECYCLE_AND_BUNDLE',
    'V07_ASSETS_AND_META',
    'V08_TYPESCRIPT_CHECK',
    'V09_HOT_PATH_ANTI_PATTERN',
]);

const RULES = Object.freeze({
    // P0 — 强制阻断，不可在 .cocos-skill.json 中禁用
    V00_P0_OVERRIDE_FORBIDDEN: Object.freeze({
        id: 'V00_P0_OVERRIDE_FORBIDDEN',
        group: 'V00_CONFIG_ERROR',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: '禁止豁免 P0 规则或配置解析异常',
        description: '.cocos-skill.json 试图禁用 P0 级规则/规则组，或配置文件格式无效。',
        doc: 'knowledge/core/rules.md',
    }),
    V01_FORBIDDEN_API: Object.freeze({
        id: 'V01_FORBIDDEN_API',
        group: 'V01_FORBIDDEN_API',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: '禁用或已废弃 API',
        description: '禁止使用 2.x 全局 cc.*、LabelOutline、LabelShadow、node.width/opacity、Cocos 4.0/PinK 残留符号。',
        doc: 'knowledge/core/api-3.8.8.md',
    }),
    V04_DIRECT_POS_MUTATION: Object.freeze({
        id: 'V04_DIRECT_POS_MUTATION',
        group: 'V04_WYSIWYG_BOUNDARY',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: '禁止直接修改节点坐标分量',
        description: '禁止写 node.position.x/y/z = ...，必须使用 node.setPosition(x, y, z) 触发变换脏标记。',
        doc: 'knowledge/core/rules.md',
    }),
    V05_SHOW_ALL_OR_EXACT_FIT: Object.freeze({
        id: 'V05_SHOW_ALL_OR_EXACT_FIT',
        group: 'V05_RESOLUTION_AND_WIDGET',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: '禁止 SHOW_ALL / EXACT_FIT 黑边拉伸策略',
        description: '禁止使用 ResolutionPolicy.SHOW_ALL/EXACT_FIT 或同时开启 fitWidth 与 fitHeight。',
        doc: 'knowledge/domains/ui-adaptation.md',
    }),
    V06_REMOVE_BUNDLE_WITHOUT_RELEASE: Object.freeze({
        id: 'V06_REMOVE_BUNDLE_WITHOUT_RELEASE',
        group: 'V06_LIFECYCLE_AND_BUNDLE',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: '移除 Bundle 前未释放资源',
        description: '调用 assetManager.removeBundle() 前必须先调用 bundle.releaseAll()，防止资源泄漏。',
        doc: 'knowledge/domains/bundle-and-preload.md',
    }),
    V07_ASSETS_AND_META: Object.freeze({
        id: 'V07_ASSETS_AND_META',
        group: 'V07_ASSETS_AND_META',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: '资产、Bundle 与 .meta/UUID 完整性',
        description: '资产/目录/Bundle 与 .meta 必须成对存在，无孤儿 meta 且场景/预制体局部引用 __id__ 未越界。',
        doc: 'knowledge/core/rules.md',
    }),
    V08_TYPESCRIPT_CHECK: Object.freeze({
        id: 'V08_TYPESCRIPT_CHECK',
        group: 'V08_TYPESCRIPT_CHECK',
        priority: 'P0',
        defaultSeverity: 'ERROR',
        allowOverride: false,
        title: 'TypeScript 类型检查',
        description: '开启 --tsc 时必须通过 tsc --noEmit 检查，避免签名与导入错误。',
        doc: 'knowledge/core/api-3.8.8.md',
    }),

    // P1 — 核心规范，允许在 .cocos-skill.json 中显式豁免
    V02_PROPERTY_CN_META: Object.freeze({
        id: 'V02_PROPERTY_CN_META',
        group: 'V02_PROPERTY_CN_META',
        priority: 'P1',
        defaultSeverity: 'ERROR',
        allowOverride: true,
        title: '@property 必须包含中文 displayName 与 tooltip',
        description: '暴露给编辑器的每个 @property 都需使用配置对象并提供中文 displayName 与 tooltip。',
        doc: 'knowledge/core/rules.md',
    }),
    V03_CN_NAMING: Object.freeze({
        id: 'V03_CN_NAMING',
        group: 'V03_CN_NAMING',
        priority: 'P1',
        defaultSeverity: 'ERROR',
        allowOverride: true,
        title: '节点与预制体中文命名规范',
        description: '除内置 Camera/Canvas 等白名单外，业务节点、程序化 new Node()、预制体文件及根节点均须使用中文。',
        doc: 'knowledge/core/rules.md',
    }),
    V04_WYSIWYG_STATIC_UI: Object.freeze({
        id: 'V04_WYSIWYG_STATIC_UI',
        group: 'V04_WYSIWYG_BOUNDARY',
        priority: 'P1',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: '脚本内动态拼装静态 UI',
        description: '静态 UI 应在 .scene/.prefab 编辑器所见即所得摆放，脚本仅通过 @property 引用或实例化预制体。',
        doc: 'knowledge/core/rules.md',
    }),
    V04_WIDGET_ALWAYS: Object.freeze({
        id: 'V04_WIDGET_ALWAYS',
        group: 'V04_WYSIWYG_BOUNDARY',
        priority: 'P1',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: 'Widget AlignMode.ALWAYS 冲突风险',
        description: '避免与脚本位置/尺寸更新争抢控制权，优先使用 ON_WINDOW_RESIZE(1) 或 ONCE(0)。',
        doc: 'knowledge/domains/ui-adaptation.md',
    }),
    V05_NON_TARGET_RESOLUTION: Object.freeze({
        id: 'V05_NON_TARGET_RESOLUTION',
        group: 'V05_RESOLUTION_AND_WIDGET',
        priority: 'P1',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: '设计分辨率偏离目标基准',
        description: 'settings/v2/packages/project.json 中 designResolution 建议与 .cocos-skill.json 或公司默认双人分屏基准 1700×720 一致。',
        doc: 'knowledge/domains/ui-adaptation.md',
    }),
    V05_MISSING_WIDGET: Object.freeze({
        id: 'V05_MISSING_WIDGET',
        group: 'V05_RESOLUTION_AND_WIDGET',
        priority: 'P1',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: '全屏/半屏布局容器缺少 cc.Widget',
        description: 'Canvas 下 HUD/遮罩/背景/分割线/面板/菜单等直接子节点建议挂载 cc.Widget 防止跨宽高比偏移。',
        doc: 'knowledge/domains/ui-adaptation.md',
    }),

    // P2 — 性能与健壮性建议，允许在 .cocos-skill.json 中显式豁免
    V06_UNMATCHED_LISTENER: Object.freeze({
        id: 'V06_UNMATCHED_LISTENER',
        group: 'V06_LIFECYCLE_AND_BUNDLE',
        priority: 'P2',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: '全局事件监听未配对注销',
        description: '在脚本中注册 input/screen/view/game/director.on(...) 后需在 onDisable() 中配对 .off(...)。',
        doc: 'knowledge/core/core-architecture.md',
    }),
    V06_PERSIST_SINGLETON_GUARD: Object.freeze({
        id: 'V06_PERSIST_SINGLETON_GUARD',
        group: 'V06_LIFECYCLE_AND_BUNDLE',
        priority: 'P2',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: '常驻节点缺少单例防重守卫',
        description: '调用 director.addPersistRootNode() 时应通过单例或 isPersistRootNode() 避免返回起始场景重复创建。',
        doc: 'knowledge/domains/scene-transition-persist.md',
    }),
    V09_HOT_PATH_ANTI_PATTERN: Object.freeze({
        id: 'V09_HOT_PATH_ANTI_PATTERN',
        group: 'V09_HOT_PATH_ANTI_PATTERN',
        priority: 'P2',
        defaultSeverity: 'WARN',
        allowOverride: true,
        title: 'update/lateUpdate 热路径反模式',
        description: '避免在 update()/lateUpdate() 中每帧调用 getComponent、find、new Vec3、new Color 或 instantiate。',
        doc: 'knowledge/playbooks/ui-drawcall-batching.md',
    }),
});

function getRule(id) {
    if (typeof id !== 'string') return null;
    return Object.hasOwn(RULES, id) ? RULES[id] : null;
}

function isValidRuleOrGroup(id) {
    if (typeof id !== 'string') return false;
    return Object.hasOwn(RULES, id) || RULE_GROUPS.includes(id);
}

function groupContainsP0(groupName) {
    return Object.values(RULES).some((rule) => rule.group === groupName && rule.allowOverride === false);
}

function loadProjectConfig(projectDir) {
    const configPath = path.join(projectDir, '.cocos-skill.json');
    const relPath = toPosix(path.relative(projectDir, configPath)) || '.cocos-skill.json';
    const defaultConfig = {
        allowedEnglishNodes: [],
        disabledRules: [],
        designResolution: null,
        defaultFailOn: null,
    };

    if (!statIfPresent(configPath)?.isFile()) {
        return {
            found: false,
            path: relPath,
            config: defaultConfig,
            blockedP0Overrides: [],
            error: null,
        };
    }

    const parsed = readJsonSafe(configPath);
    if (!parsed.ok || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
        return {
            found: true,
            path: relPath,
            config: defaultConfig,
            blockedP0Overrides: [],
            error: parsed.ok ? '.cocos-skill.json 根节点必须是 JSON 对象' : `.cocos-skill.json 解析失败：${parsed.error}`,
        };
    }

    const raw = parsed.data;
    const allowedEnglishNodes = Array.isArray(raw.allowedEnglishNodes)
        ? raw.allowedEnglishNodes.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
        : [];

    const requestedDisabled = Array.isArray(raw.disabledRules)
        ? raw.disabledRules.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
        : [];

    const blockedP0Overrides = [];
    const disabledRules = [];
    for (const item of requestedDisabled) {
        const rule = getRule(item);
        if (rule) {
            if (!rule.allowOverride || rule.priority === 'P0') {
                blockedP0Overrides.push(item);
            } else {
                disabledRules.push(item);
            }
        } else if (RULE_GROUPS.includes(item)) {
            if (groupContainsP0(item)) {
                blockedP0Overrides.push(item);
            } else {
                disabledRules.push(item);
            }
        }
    }

    let designResolution = null;
    if (raw.designResolution && typeof raw.designResolution === 'object'
        && typeof raw.designResolution.width === 'number'
        && typeof raw.designResolution.height === 'number') {
        designResolution = {
            width: raw.designResolution.width,
            height: raw.designResolution.height,
        };
    }

    const defaultFailOn = typeof raw.defaultFailOn === 'string' && Object.hasOwn(PRIORITY_RANK, raw.defaultFailOn)
        ? raw.defaultFailOn
        : null;

    return {
        found: true,
        path: relPath,
        config: {
            allowedEnglishNodes,
            disabledRules,
            designResolution,
            defaultFailOn,
        },
        blockedP0Overrides: [...new Set(blockedP0Overrides)],
        error: null,
    };
}

function shouldFail(countsOrPriority, failOn = 'P1') {
    if (!Object.hasOwn(PRIORITY_RANK, failOn)) {
        throw new Error(`无效的 failOn 等级：${failOn}（可选：P0|P1|P2）`);
    }
    const threshold = PRIORITY_RANK[failOn];
    if (typeof countsOrPriority === 'string') {
        const rank = PRIORITY_RANK[countsOrPriority];
        return rank !== undefined && rank <= threshold;
    }
    if (!countsOrPriority || typeof countsOrPriority !== 'object') return false;
    for (const [level, rank] of Object.entries(PRIORITY_RANK)) {
        if (rank <= threshold && Number(countsOrPriority[level] || 0) > 0) return true;
    }
    return false;
}

module.exports = {
    RULES,
    RULE_GROUPS,
    PRIORITY_RANK,
    DEFAULT_DESIGN_RESOLUTION,
    loadProjectConfig,
    getRule,
    isValidRuleOrGroup,
    shouldFail,
};

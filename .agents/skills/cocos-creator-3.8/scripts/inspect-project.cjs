#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { analyzeProject } = require('./scene-hint.cjs');
const {
    statIfPresent,
    lstatIfPresent,
    toPosix,
    readJsonSafe,
    writeJsonAtomic,
    walkFiles,
    parseJsonl,
} = require('./lib/fs-utils.cjs');
const { loadProjectConfig, DEFAULT_DESIGN_RESOLUTION } = require('./lib/rule-registry.cjs');

const SKILL_ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(SKILL_ROOT, 'manifest.json');
const PROFILE_REL = path.join('.cocos-skill', 'profile.json');
const VALID_SECTIONS = new Set(['all', 'meta', 'bundles', 'scenes', 'prefabs', 'scripts', 'lessons']);
const REFERENCE_RE = /^\s*\/\/\/\s*<reference\s+path=["']([^"']+\.d\.ts)["']/gm;
const CN_RE = /[\u4e00-\u9fff]/;

const FALLBACK_KNOWLEDGE = Object.freeze([
    { id: 'rules', layer: 'core', path: 'knowledge/core/rules.md', title: '核心工程规范与 P0/P1/P2 优先级', triggers: ['规范', '规则', 'P0', 'P1', 'P2', '优先级', 'WYSIWYG', '所见即所得', 'displayName', 'tooltip', '中文命名', 'property'] },
    { id: 'api-3.8.8', layer: 'core', path: 'knowledge/core/api-3.8.8.md', title: 'Cocos Creator 3.8.8 API 与迁移避坑', triggers: ['API', '3.8.8', '迁移', '废弃', 'LabelOutline', 'LabelShadow', 'cc.loader', 'cc.systemEvent', 'UITransform', 'UIOpacity', 'cc/env', 'tsconfig'] },
    { id: 'core-architecture', layer: 'core', path: 'knowledge/core/core-architecture.md', title: '核心架构、对象池与生命周期', triggers: ['架构', '生命周期', 'onLoad', 'onEnable', 'onDisable', 'onDestroy', 'NodePool', '对象池', '事件', 'Prefab', 'instantiate'] },
    { id: 'skill-iteration', layer: 'core', path: 'knowledge/core/skill-iteration.md', title: 'Skill 迭代、评测与沉淀闭环', triggers: ['迭代', '评测', 'eval', 'lesson', '经验', '台账', 'sync', '同步', 'manifest', '晋升'] },
    { id: 'split-screen', layer: 'domains', path: 'knowledge/domains/split-screen.md', title: '双人左右各半屏分屏规范', triggers: ['双人分屏', '分屏', '左右各半屏', '半屏', 'split-screen', 'split', 'Camera', '相机', 'rect', '左屏HUD', '右屏HUD', '分屏分割线', 'FOVAxis', '1P', '2P'] },
    { id: 'scene-transition-persist', layer: 'domains', path: 'knowledge/domains/scene-transition-persist.md', title: '常驻根过场节点与平滑切场景', triggers: ['常驻根', '常驻节点', '过场', 'transition', 'addPersistRootNode', 'isPersistRootNode', '切场景', '切换场景', '防重入', '单例', 'BlockInputEvents'] },
    { id: 'bundle-and-preload', layer: 'domains', path: 'knowledge/domains/bundle-and-preload.md', title: 'Asset Bundle 分包加载与预加载', triggers: ['Asset Bundle', 'Bundle', 'bundle', 'loadBundle', 'removeBundle', '两步卸载', 'releaseAll', '预加载', 'preloadScene', 'preloadDir', '资源包', '分包加载', 'resources'] },
    { id: 'ui-adaptation', layer: 'domains', path: 'knowledge/domains/ui-adaptation.md', title: '多比例 UI 适配与安全区（公司默认 1700×720）', triggers: ['1700x720', '1700×720', '1280x720', '分辨率', '不同分辨率', '适配', 'SafeArea', '安全区', 'Widget', 'FIXED_HEIGHT', 'FIXED_WIDTH', 'SHOW_ALL', 'EXACT_FIT', 'AlignMode', '黑边', '刘海屏', '超宽屏'] },
    { id: 'gameplay', layer: 'domains', path: 'knowledge/domains/gameplay.md', title: '玩法输入、音频与基础交互', triggers: ['玩法', '输入', '键盘', '触控', '手柄', 'EventGamepad', 'KeyCode', 'AudioSource', '音频', '移动', 'input'] },
    { id: 'effect-material', layer: 'domains', path: 'knowledge/domains/effect-material.md', title: 'Effect 着色器与材质实例', triggers: ['Effect', 'Shader', '着色器', '材质', 'Material', 'MaterialInstance', 'getMaterialInstance', '闪白', 'uniform'] },
    { id: 'spine', layer: 'domains', path: 'knowledge/domains/spine.md', title: 'Spine 3.8 骨骼动画与换装', triggers: ['Spine', 'spine', 'sp.Skeleton', '骨骼', '换装', 'AnimationCacheMode', 'SHARED_CACHE', 'atlas', 'skel'] },
    { id: 'render-pipeline', layer: 'domains', path: 'knowledge/domains/render-pipeline.md', title: '渲染管线（CRP/内置）与 3D 渲染', triggers: ['渲染管线', 'CRP', 'pipeline', 'MeshRenderer', '阴影', '光照', '3D', 'skybox', '后处理'] },
    { id: 'build-platform-verify', layer: 'domains', path: 'knowledge/domains/build-platform-verify.md', title: '多平台 CLI 构建与验收', triggers: ['构建', 'build', 'CLI', '36', 'web-mobile', 'web-desktop', '验证', '验收', 'serve-web', '平台'] },
    { id: 'ui-drawcall-batching', layer: 'playbooks', path: 'knowledge/playbooks/ui-drawcall-batching.md', title: 'UI DrawCall 过高与合批优化剧本', triggers: ['DrawCall', 'drawcall', '合批', 'Batcher2D', 'BATCHER2D_MEM_INCREMENT', 'dynamicAtlas', '动态合图', 'CacheMode', '合批优化', 'UI性能', '渲染批次', '热路径', 'GC'] },
    { id: 'memory-leak-audit', layer: 'playbooks', path: 'knowledge/playbooks/memory-leak-audit.md', title: '显存与内存泄漏排查审计剧本', triggers: ['内存泄漏', '显存', '显存泄漏', 'RenderTexture', 'targetTexture', 'addRef', 'decRef', 'releaseAll', 'removeBundle', 'NodePool.clear', '引用计数', 'OOM', '泄漏'] },
    { id: 'physics-2d-3d-pitfalls', layer: 'playbooks', path: 'knowledge/playbooks/physics-2d-3d-pitfalls.md', title: '2D/3D 物理碰撞坑点与锁死修复', triggers: ['物理', 'Box2D', 'box2d', 'RigidBody2D', 'RigidBody', 'PhysicsSystem2D', 'PhysicsSystem', '碰撞回调', '锁死', '销毁刚体', '穿透', 'isTrigger', 'raycast', 'BEGIN_CONTACT', 'Contact2DType', '2D碰撞'] },
    { id: 'minigame-first-screen', layer: 'playbooks', path: 'knowledge/playbooks/minigame-first-screen.md', title: '微信/抖音小游戏首包瘦身剧本', triggers: ['首包', '4MB', '微信', '微信小游戏', '抖音', '小游戏', '小游戏瘦身', '瘦身', 'subpackage', 'ASTC', 'MD5 Cache', 'start-scene', '远程Bundle', 'wechatgame'] },
    { id: 'debugging-triage', layer: 'playbooks', path: 'knowledge/playbooks/debugging-triage.md', title: '黑屏/无法点击/报错快速排障剧本', triggers: ['黑屏', '启动黑屏', '无法点击', '点击穿透', '闪退', '排障', '排查', '报错', 'localSetLayout', '白屏', '卡死', '定位', 'debug'] },
]);

function inspectMeta(project) {
    const warnings = [];
    const pkgPath = path.join(project, 'package.json');
    let projectName = null;
    let creatorVersion = null;
    if (statIfPresent(pkgPath)?.isFile()) {
        const pkg = readJsonSafe(pkgPath);
        if (pkg.ok && pkg.data && typeof pkg.data === 'object') {
            projectName = typeof pkg.data.name === 'string' ? pkg.data.name : null;
            creatorVersion = typeof pkg.data.creator?.version === 'string' ? pkg.data.creator.version : null;
            if (!creatorVersion) {
                warnings.push('package.json 未声明 creator.version，建议确认是否为 Cocos Creator 3.8.8 工程');
            } else if (creatorVersion !== '3.8.8') {
                warnings.push(`当前工程 creator.version 为 ${creatorVersion}，与本技能目标版本 3.8.8 不同`);
            }
        } else {
            warnings.push(`package.json 解析失败：${pkg.error}`);
        }
    } else {
        warnings.push('未找到 package.json');
    }

    const hasTsconfig = Boolean(statIfPresent(path.join(project, 'tsconfig.json'))?.isFile());

    const declPath = path.join(project, 'temp', 'declarations', 'cc.d.ts');
    const declarations = {
        exists: false,
        path: null,
        references: [],
    };
    if (statIfPresent(declPath)?.isFile()) {
        declarations.exists = true;
        declarations.path = toPosix(path.relative(project, declPath));
        const content = fs.readFileSync(declPath, 'utf8');
        let match;
        REFERENCE_RE.lastIndex = 0;
        while ((match = REFERENCE_RE.exec(content)) !== null) {
            const targetAbs = path.resolve(path.dirname(declPath), match[1]);
            declarations.references.push({
                raw: match[1],
                resolved: toPosix(targetAbs),
                exists: Boolean(statIfPresent(targetAbs)?.isFile()),
            });
        }
    }

    const settingsPath = path.join(project, 'settings', 'v2', 'packages', 'project.json');
    let designResolution = {
        found: false,
        width: null,
        height: null,
        fitWidth: null,
        fitHeight: null,
        status: 'MISSING',
    };
    let customLayers = [];
    let collisionGroups = [];
    let renderPipeline = null;

    const projCfg = loadProjectConfig(project);
    const expectedRes = projCfg.config.designResolution || DEFAULT_DESIGN_RESOLUTION;

    if (statIfPresent(settingsPath)?.isFile()) {
        const settings = readJsonSafe(settingsPath);
        if (settings.ok && settings.data && typeof settings.data === 'object') {
            const data = settings.data;
            const dr = data.general?.designResolution;
            if (dr && typeof dr === 'object') {
                const width = typeof dr.width === 'number' ? dr.width : null;
                const height = typeof dr.height === 'number' ? dr.height : null;
                const fitWidth = typeof dr.fitWidth === 'boolean' ? dr.fitWidth : false;
                const fitHeight = typeof dr.fitHeight === 'boolean' ? dr.fitHeight : false;
                let status = 'OK_TARGET_RESOLUTION';
                if (fitWidth && fitHeight) {
                    status = 'BLACK_BAR_RISK_SHOW_ALL';
                    warnings.push('designResolution 同时开启 fitWidth 与 fitHeight（等同 SHOW_ALL 黑边模式），建议改为动态 FIXED_HEIGHT/FIXED_WIDTH');
                } else if (width !== expectedRes.width || height !== expectedRes.height) {
                    status = 'NON_TARGET_RESOLUTION';
                    warnings.push(`当前设计分辨率为 ${width}×${height}，与目标基准 ${expectedRes.width}×${expectedRes.height} 不一致（可在 .cocos-skill.json 中通过 designResolution 显式配置）`);
                }
                designResolution = { found: true, width, height, fitWidth, fitHeight, status, expected: expectedRes };
            }
            if (Array.isArray(data.layer)) {
                customLayers = data.layer
                    .filter((item) => item && typeof item === 'object')
                    .map((item) => ({ name: item.name ?? '', value: item.value ?? null }));
            }
            if (Array.isArray(data.physics?.collisionGroups)) {
                collisionGroups = data.physics.collisionGroups
                    .filter((item) => item && typeof item === 'object')
                    .map((item) => ({ name: item.name ?? '', index: item.index ?? null }));
            }
            if (data.general?.renderPipeline) {
                renderPipeline = data.general.renderPipeline;
            } else if (data['render-pipeline'] || data.renderPipeline) {
                renderPipeline = data['render-pipeline'] || data.renderPipeline;
            }
        } else {
            warnings.push(`settings/v2/packages/project.json 解析失败：${settings.error}`);
        }
    } else {
        warnings.push('未找到 settings/v2/packages/project.json');
    }

    return {
        projectName,
        creatorVersion,
        hasTsconfig,
        declarations,
        designResolution,
        customLayers,
        collisionGroups,
        renderPipeline,
        warnings,
    };
}

function inspectBundles(project) {
    const assetsDir = path.join(project, 'assets');
    const warnings = [];
    const bundles = [];

    walkFiles(assetsDir, {
        onDir(dirPath) {
            const metaPath = `${dirPath}.meta`;
            if (!statIfPresent(metaPath)?.isFile()) return;
            const parsed = readJsonSafe(metaPath);
            if (!parsed.ok || !parsed.data || typeof parsed.data !== 'object') return;
            const ud = parsed.data.userData;
            if (!ud || ud.isBundle !== true) return;
            const relPath = toPosix(path.relative(project, dirPath));
            let sceneCount = 0;
            let assetCount = 0;
            walkFiles(dirPath, {
                onFile(_filePath, fileName) {
                    if (fileName.endsWith('.meta')) return;
                    assetCount += 1;
                    if (fileName.endsWith('.scene')) sceneCount += 1;
                },
            });
            bundles.push({
                name: typeof ud.bundleName === 'string' && ud.bundleName ? ud.bundleName : path.basename(dirPath),
                relPath,
                priority: typeof ud.priority === 'number' ? ud.priority : null,
                compressionType: ud.compressionType ?? null,
                isRemote: Boolean(ud.isRemote),
                sceneCount,
                assetCount,
            });
        },
    });

    bundles.sort((a, b) => a.relPath.localeCompare(b.relPath));

    const resourcesDir = path.join(assetsDir, 'resources');
    let resourcesAssetCount = 0;
    if (statIfPresent(resourcesDir)?.isDirectory()) {
        walkFiles(resourcesDir, {
            onFile(_filePath, fileName) {
                if (fileName.endsWith('.meta')) return;
                resourcesAssetCount += 1;
            },
        });
        if (resourcesAssetCount > 20) {
            warnings.push(`assets/resources/ 下已有 ${resourcesAssetCount} 个资源文件，建议将非首包必需资源迁移至自定义 Asset Bundle`);
        }
    }

    return {
        bundles,
        resourcesAssetCount,
        warnings,
    };
}

function resolveRef(rows, ref) {
    const id = ref?.__id__;
    if (!Number.isInteger(id) || id < 0 || id >= rows.length) return null;
    return rows[id];
}

function isRectApprox(rect, x, y, w, h, eps = 0.01) {
    if (!rect || typeof rect !== 'object') return false;
    return Math.abs((rect.x ?? -1) - x) <= eps
        && Math.abs((rect.y ?? -1) - y) <= eps
        && Math.abs((rect.width ?? -1) - w) <= eps
        && Math.abs((rect.height ?? -1) - h) <= eps;
}

function classifyViewport(cameras) {
    if (!cameras.length) return 'no-camera';
    const hasLeft = cameras.some((c) => isRectApprox(c.rect, 0, 0, 0.5, 1));
    const hasRight = cameras.some((c) => isRectApprox(c.rect, 0.5, 0, 0.5, 1));
    if (hasLeft && hasRight) return 'left-right-split';
    if (cameras.length === 1 && isRectApprox(cameras[0].rect, 0, 0, 1, 1)) return 'single-fullscreen';
    if (cameras.every((c) => isRectApprox(c.rect, 0, 0, 1, 1)) && cameras.length === 2) return 'single-fullscreen';
    return 'multi-camera';
}

function inspectSceneDetail(sceneAbsPath) {
    const parsed = readJsonSafe(sceneAbsPath);
    if (!parsed.ok || !Array.isArray(parsed.data)) {
        return {
            cameras: [],
            viewportLayout: 'unknown',
            canvasCount: 0,
            widgetCount: 0,
            safeAreaCount: 0,
            meshRendererCount: 0,
            spriteCount: 0,
            canvasChildren: [],
            persistCandidates: [],
            parseError: parsed.ok ? '场景根结构不是 JSON 数组' : parsed.error,
        };
    }

    const rows = parsed.data;
    const nodePaths = new Map();
    const visited = new Set();

    const sceneAsset = rows[0];
    const sceneRoot = sceneAsset?.__type__ === 'cc.SceneAsset' ? resolveRef(rows, sceneAsset.scene) : null;
    if (sceneRoot && sceneRoot.__type__ === 'cc.Scene') {
        const queue = [{ node: sceneRoot, id: sceneAsset.scene.__id__, pathStr: '' }];
        while (queue.length) {
            const { node, id, pathStr } = queue.shift();
            if (visited.has(id)) continue;
            visited.add(id);
            nodePaths.set(id, pathStr || '/');
            for (const childRef of node._children || []) {
                const child = resolveRef(rows, childRef);
                if (!child || typeof child !== 'object') continue;
                const childName = typeof child._name === 'string' ? child._name : '<unnamed>';
                const childPath = pathStr ? `${pathStr}/${childName}` : childName;
                queue.push({ node: child, id: childRef.__id__, pathStr: childPath });
            }
        }
    }

    const cameras = [];
    let canvasCount = 0;
    let widgetCount = 0;
    let safeAreaCount = 0;
    let meshRendererCount = 0;
    let spriteCount = 0;
    const canvasChildren = [];
    const persistCandidates = [];

    for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        if (!row || typeof row !== 'object') continue;
        const type = row.__type__;

        if (type === 'cc.Node') {
            const name = typeof row._name === 'string' ? row._name : '';
            if (/过场|SceneTransition/i.test(name)) {
                persistCandidates.push({ kind: 'node', name, path: nodePaths.get(i) ?? name });
            }
        } else if (type === 'cc.Camera') {
            const ownerId = row.node?.__id__;
            const rect = row._rect && typeof row._rect === 'object'
                ? { x: row._rect.x, y: row._rect.y, width: row._rect.width, height: row._rect.height }
                : null;
            cameras.push({
                nodePath: nodePaths.get(ownerId) ?? '<unknown>',
                rect,
                priority: row._priority ?? 0,
                clearFlags: row._clearFlags ?? null,
                visibility: row._visibility ?? null,
                projection: row._projection ?? null,
                orthoHeight: row._orthoHeight ?? null,
                fovAxis: row._fovAxis ?? null,
            });
        } else if (type === 'cc.Canvas') {
            canvasCount += 1;
            const ownerNode = resolveRef(rows, row.node);
            if (ownerNode && Array.isArray(ownerNode._children)) {
                for (const childRef of ownerNode._children) {
                    const child = resolveRef(rows, childRef);
                    if (!child || typeof child !== 'object') continue;
                    const comps = (child._components || []).map((ref) => resolveRef(rows, ref)?.__type__).filter(Boolean);
                    canvasChildren.push({
                        name: typeof child._name === 'string' ? child._name : '<unnamed>',
                        hasWidget: comps.includes('cc.Widget'),
                        hasSafeArea: comps.includes('cc.SafeArea'),
                        hasCamera: comps.includes('cc.Camera'),
                        components: comps,
                    });
                }
            }
        } else if (type === 'cc.Widget') {
            widgetCount += 1;
        } else if (type === 'cc.SafeArea') {
            safeAreaCount += 1;
        } else if (type === 'cc.MeshRenderer') {
            meshRendererCount += 1;
        } else if (type === 'cc.Sprite') {
            spriteCount += 1;
        }
    }

    return {
        cameras,
        viewportLayout: classifyViewport(cameras),
        canvasCount,
        widgetCount,
        safeAreaCount,
        meshRendererCount,
        spriteCount,
        canvasChildren,
        persistCandidates,
        parseError: null,
    };
}

function inspectScenes(project) {
    const base = analyzeProject(project);
    const warnings = [...base.warnings];
    const scenes = base.scenes.map((scene) => {
        const absPath = path.join(project, scene.path);
        const detail = inspectSceneDetail(absPath);
        const persistFromScripts = (scene.components || [])
            .filter((comp) => /过场|SceneTransition/i.test(comp.scriptPath) || /过场|SceneTransition/i.test(comp.nodePath))
            .map((comp) => ({ kind: 'script', nodePath: comp.nodePath, scriptPath: comp.scriptPath }));
        const seen = new Set(detail.persistCandidates.map((c) => `${c.kind}:${c.path ?? c.nodePath}`));
        for (const item of persistFromScripts) {
            const key = `${item.kind}:${item.nodePath}`;
            if (!seen.has(key)) {
                seen.add(key);
                detail.persistCandidates.push(item);
            }
        }
        return {
            path: scene.path,
            autoReleaseAssets: scene.autoReleaseAssets,
            error: scene.error ?? detail.parseError,
            skipped: scene.skipped ?? null,
            mountedScripts: scene.components || [],
            cameras: detail.cameras,
            viewportLayout: detail.viewportLayout,
            canvasCount: detail.canvasCount,
            widgetCount: detail.widgetCount,
            safeAreaCount: detail.safeAreaCount,
            meshRendererCount: detail.meshRendererCount,
            spriteCount: detail.spriteCount,
            canvasChildren: detail.canvasChildren,
            persistCandidates: detail.persistCandidates,
        };
    });

    return {
        sceneCount: scenes.length,
        scriptCount: base.scriptCount,
        scenes,
        warnings,
    };
}

function inspectPrefabs(project) {
    const assetsDir = path.join(project, 'assets');
    const prefabs = [];
    const prefabEntries = [];

    walkFiles(assetsDir, {
        onFile(filePath, fileName) {
            if (!fileName.endsWith('.prefab')) return;
            const relPath = toPosix(path.relative(project, filePath));
            const metaPath = `${filePath}.meta`;
            let uuid = null;
            if (statIfPresent(metaPath)?.isFile()) {
                const meta = readJsonSafe(metaPath);
                if (meta.ok && typeof meta.data?.uuid === 'string') {
                    uuid = meta.data.uuid;
                }
            }
            prefabEntries.push({ filePath, fileName, relPath, uuid });
        },
    });

    for (const entry of prefabEntries) {
        const baseName = entry.fileName.slice(0, -'.prefab'.length);
        const parsed = readJsonSafe(entry.filePath);
        let rootName = null;
        let nestedPrefabCount = 0;
        if (parsed.ok && Array.isArray(parsed.data)) {
            const rows = parsed.data;
            const assetRow = rows[0];
            if (assetRow?.__type__ === 'cc.Prefab') {
                const rootNode = resolveRef(rows, assetRow.data);
                if (rootNode && typeof rootNode._name === 'string') {
                    rootName = rootNode._name;
                }
            }
            for (const row of rows) {
                if (!row || typeof row !== 'object') continue;
                if (row.__type__ === 'cc.PrefabInfo' && row.asset?.__uuid__) {
                    if (!entry.uuid || row.asset.__uuid__ !== entry.uuid) {
                        nestedPrefabCount += 1;
                    }
                }
            }
        }
        prefabs.push({
            path: entry.relPath,
            fileName: entry.fileName,
            rootName,
            hasChineseName: CN_RE.test(baseName) && (rootName === null || CN_RE.test(rootName)),
            nestedPrefabCount,
        });
    }

    prefabs.sort((a, b) => a.path.localeCompare(b.path));
    return {
        count: prefabs.length,
        prefabs,
    };
}

function inspectScripts(project) {
    const assetsDir = path.join(project, 'assets');
    const scripts = [];
    walkFiles(assetsDir, {
        onFile(filePath, fileName) {
            if (!fileName.endsWith('.ts') || fileName.endsWith('.d.ts')) return;
            let content;
            try {
                content = fs.readFileSync(filePath, 'utf8');
            } catch {
                return;
            }
            const ccclasses = [];
            const ccRe = /@ccclass\s*(?:\(\s*['"]([^'"]+)['"]\s*\))?/g;
            let m;
            while ((m = ccRe.exec(content)) !== null) {
                if (m[1]) ccclasses.push(m[1]);
            }
            const exportedClasses = [];
            const clsRe = /export\s+(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/g;
            while ((m = clsRe.exec(content)) !== null) {
                exportedClasses.push(m[1]);
            }
            const propMatches = content.match(/@property\b/g);
            scripts.push({
                path: toPosix(path.relative(project, filePath)),
                ccclasses,
                exportedClasses,
                propertyCount: propMatches ? propMatches.length : 0,
                usesSpine: /\bsp\.Skeleton\b|\bimport\s+[^;]*\bsp\b/.test(content),
                usesPersist: /\baddPersistRootNode\b/.test(content),
            });
        },
    });

    scripts.sort((a, b) => a.path.localeCompare(b.path));
    return {
        count: scripts.length,
        scripts,
    };
}

function resolveLessonsFile(project) {
    const projectFile = path.join(project, '.agents', 'skills', 'cocos-creator-3.8', 'evolution', 'lessons.jsonl');
    if (statIfPresent(projectFile)?.isFile()) {
        return { path: projectFile, source: 'project' };
    }
    const skillFile = path.join(SKILL_ROOT, 'evolution', 'lessons.jsonl');
    if (statIfPresent(skillFile)?.isFile()) {
        return { path: skillFile, source: 'skill' };
    }
    return { path: projectFile, source: 'none' };
}

function inspectLessons(project) {
    const resolved = resolveLessonsFile(project);
    if (resolved.source === 'none') {
        return {
            path: null,
            source: 'none',
            total: 0,
            openCount: 0,
            promotedCount: 0,
            archivedCount: 0,
            recentOpen: [],
        };
    }

    const raw = fs.readFileSync(resolved.path, 'utf8');
    const entries = parseJsonl(raw, { tolerant: true });
    const open = entries.filter((e) => e.status === 'open');
    const promoted = entries.filter((e) => e.status === 'promoted');
    const archived = entries.filter((e) => e.status === 'archived');
    const recentOpen = open.slice(-5).reverse().map((e) => ({
        id: e.id,
        category: e.category,
        title: e.title,
        fix: e.fix,
        createdAt: e.createdAt,
    }));

    return {
        path: toPosix(resolved.path),
        source: resolved.source,
        total: entries.length,
        openCount: open.length,
        promotedCount: promoted.length,
        archivedCount: archived.length,
        recentOpen,
    };
}

function detectMiniGamePlatforms(project) {
    const candidates = new Set();
    const knownMiniGames = ['wechatgame', 'bytedance-mini-game', 'alipay-mini-game', 'taobao-mini-game', 'xiaomi-quick-game', 'oppo-mini-game', 'vivo-mini-game', 'huawei-quick-game', 'honor-mini-game'];
    const templatesDir = path.join(project, 'build-templates');
    if (statIfPresent(templatesDir)?.isDirectory()) {
        try {
            for (const entry of fs.readdirSync(templatesDir, { withFileTypes: true })) {
                if (entry.isDirectory() && (knownMiniGames.includes(entry.name) || /mini-game|quick-game|wechat/i.test(entry.name))) {
                    candidates.add(entry.name);
                }
            }
        } catch {
            // ignore
        }
    }
    const buildDir = path.join(project, 'build');
    if (statIfPresent(buildDir)?.isDirectory()) {
        try {
            for (const entry of fs.readdirSync(buildDir, { withFileTypes: true })) {
                if (entry.isDirectory() && knownMiniGames.includes(entry.name)) {
                    candidates.add(entry.name);
                }
            }
        } catch {
            // ignore
        }
    }
    return [...candidates].sort();
}

function detectFeaturesAndArchetype(project, report) {
    const assetsDir = path.join(project, 'assets');
    const scenesList = report.scenes?.scenes || [];
    const scriptsList = report.scripts?.scripts || [];
    const bundlesList = report.bundles?.bundles || [];
    const prefabsList = report.prefabs?.prefabs || [];

    const splitScenes = scenesList.filter((s) => s.viewportLayout === 'left-right-split');
    const hasSplitScreen = splitScenes.length > 0;
    const hasPersistTransition = scenesList.some((s) => s.persistCandidates?.length > 0)
        || scriptsList.some((s) => s.usesPersist || /过场|SceneTransition/i.test(s.path));
    const hasCustomBundles = bundlesList.length > 0;

    let hasSpineAssets = false;
    let hasCustomEffects = false;
    walkFiles(assetsDir, {
        onFile(_filePath, fileName) {
            const lower = fileName.toLowerCase();
            if (lower.endsWith('.skel') || lower.endsWith('.atlas')) hasSpineAssets = true;
            if (lower.endsWith('.effect')) hasCustomEffects = true;
        },
    });
    const hasSpine = hasSpineAssets || scriptsList.some((s) => s.usesSpine);
    const miniGamePlatforms = detectMiniGamePlatforms(project);
    const hasMiniGameTemplates = miniGamePlatforms.length > 0;
    const hasProjectOverrideConfig = Boolean(loadProjectConfig(project).found);

    let archetype = 'unknown';
    if (hasSplitScreen) {
        const totalMesh = splitScenes.reduce((acc, s) => acc + (s.meshRendererCount || 0), 0);
        const totalSprite = splitScenes.reduce((acc, s) => acc + (s.spriteCount || 0), 0);
        const hasPerspectiveSplit = splitScenes.some((s) => (s.cameras || []).some((c) => c.projection === 1 && (isRectApprox(c.rect, 0, 0, 0.5, 1) || isRectApprox(c.rect, 0.5, 0, 0.5, 1))));
        archetype = (totalMesh > 0 || (hasPerspectiveSplit && totalSprite === 0))
            ? '3d-split-screen'
            : '2d-split-screen';
    } else if (scenesList.length > 0) {
        archetype = 'single-screen';
    }

    const cnPrefabs = prefabsList.filter((p) => p.hasChineseName).length;
    const cnPrefabRate = prefabsList.length ? Number((cnPrefabs / prefabsList.length).toFixed(4)) : 1;

    return {
        archetype,
        features: {
            hasSplitScreen,
            hasPersistTransition,
            hasCustomBundles,
            hasSpine,
            hasCustomEffects,
            hasMiniGameTemplates,
            miniGamePlatforms,
            hasProjectOverrideConfig,
        },
        metrics: {
            cnPrefabRate,
            totalScripts: report.scripts?.count ?? report.scenes?.scriptCount ?? 0,
            totalScenes: report.scenes?.sceneCount ?? 0,
            splitScenes: splitScenes.length,
            resourcesAssetCount: report.bundles?.resourcesAssetCount ?? 0,
        },
    };
}

function buildProfileSnapshot(report) {
    const dr = report.meta?.designResolution;
    const sceneViewports = {};
    for (const scene of report.scenes?.scenes || []) {
        sceneViewports[scene.path] = scene.viewportLayout;
    }
    return {
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        creatorVersion: report.meta?.creatorVersion ?? null,
        designResolution: dr?.found ? { width: dr.width, height: dr.height, fitWidth: dr.fitWidth, fitHeight: dr.fitHeight } : null,
        archetype: report.archetype ?? 'unknown',
        scenePaths: (report.scenes?.scenes || []).map((s) => s.path).sort(),
        bundleNames: (report.bundles?.bundles || []).map((b) => b.name).sort(),
        sceneViewports,
        scriptCount: report.metrics?.totalScripts ?? 0,
    };
}

function diffProfiles(baseline, current) {
    const baseScenes = new Set(Array.isArray(baseline?.scenePaths) ? baseline.scenePaths : []);
    const currScenes = new Set(Array.isArray(current?.scenePaths) ? current.scenePaths : []);
    const addedScenes = [...currScenes].filter((s) => !baseScenes.has(s)).sort();
    const removedScenes = [...baseScenes].filter((s) => !currScenes.has(s)).sort();

    const baseBundles = new Set(Array.isArray(baseline?.bundleNames) ? baseline.bundleNames : []);
    const currBundles = new Set(Array.isArray(current?.bundleNames) ? current.bundleNames : []);
    const addedBundles = [...currBundles].filter((b) => !baseBundles.has(b)).sort();
    const removedBundles = [...baseBundles].filter((b) => !currBundles.has(b)).sort();

    const baseViewports = baseline?.sceneViewports || {};
    const currViewports = current?.sceneViewports || {};
    const viewportChanges = [];
    for (const scenePath of [...currScenes].sort()) {
        if (Object.hasOwn(baseViewports, scenePath) && baseViewports[scenePath] !== currViewports[scenePath]) {
            viewportChanges.push({
                path: scenePath,
                from: baseViewports[scenePath],
                to: currViewports[scenePath],
            });
        }
    }

    const versionChanged = (baseline?.creatorVersion ?? null) !== (current?.creatorVersion ?? null);
    const bDr = baseline?.designResolution || null;
    const cDr = current?.designResolution || null;
    const resolutionChanged = JSON.stringify(bDr) !== JSON.stringify(cDr);
    const scriptCountDelta = (current?.scriptCount ?? 0) - (baseline?.scriptCount ?? 0);

    const hasDrift = Boolean(
        addedScenes.length || removedScenes.length
        || addedBundles.length || removedBundles.length
        || viewportChanges.length || versionChanged
        || resolutionChanged || scriptCountDelta !== 0,
    );

    return {
        hasDrift,
        addedScenes,
        removedScenes,
        addedBundles,
        removedBundles,
        viewportChanges,
        versionChanged,
        resolutionChanged,
        scriptCountDelta,
    };
}

function loadKnowledgeCatalog() {
    if (statIfPresent(MANIFEST_PATH)?.isFile()) {
        const parsed = readJsonSafe(MANIFEST_PATH);
        if (parsed.ok && Array.isArray(parsed.data?.knowledge) && parsed.data.knowledge.length) {
            return parsed.data.knowledge.map((item) => {
                const fallback = FALLBACK_KNOWLEDGE.find((f) => f.id === item.id);
                const triggers = [...new Set([
                    ...(Array.isArray(item.triggers) ? item.triggers : []),
                    ...(fallback ? fallback.triggers : []),
                ])];
                return {
                    id: item.id,
                    layer: item.layer || fallback?.layer || 'domains',
                    path: item.path || fallback?.path || `knowledge/${item.id}.md`,
                    title: item.title || fallback?.title || item.id,
                    triggers,
                };
            });
        }
    }
    return FALLBACK_KNOWLEDGE;
}

function normalizeForMatch(text) {
    return String(text || '').toLowerCase().replace(/×/g, 'x');
}

function recommendContext(report, taskQuery = '') {
    const rawTask = typeof taskQuery === 'string' ? taskQuery.trim() : '';
    const normTask = normalizeForMatch(rawTask);
    const catalog = loadKnowledgeCatalog();
    const features = report?.features || {};

    const scored = catalog.map((doc) => {
        let score = 0;
        if (normTask) {
            const normId = normalizeForMatch(doc.id);
            const normTitle = normalizeForMatch(doc.title);
            if (normTask.includes(normId)) score += 12;
            const seenTriggers = new Set();
            for (const trig of doc.triggers || []) {
                const normTrig = normalizeForMatch(trig).trim();
                if (!normTrig || seenTriggers.has(normTrig)) continue;
                seenTriggers.add(normTrig);
                if (normTask.includes(normTrig)) {
                    const weight = normTrig.length >= 6 ? 7 : (normTrig.length >= 4 ? 5 : (normTrig.length >= 2 ? 3 : 1));
                    score += weight;
                }
            }
            const titleTokens = normTitle.split(/[\s/、，。()（）-]+/).filter((t) => t.length >= 2);
            for (const token of titleTokens) {
                if (normTask.includes(token)) score += 2;
            }
        }

        // Light feature tie-breaker (does not override explicit keyword matches)
        const canBoost = !normTask || score > 0;
        if (canBoost) {
            if (doc.id === 'rules') score += normTask ? 0.1 : 3;
            if (doc.id === 'split-screen' && features.hasSplitScreen) score += normTask ? 0.5 : 2.5;
            if (doc.id === 'scene-transition-persist' && features.hasPersistTransition) score += normTask ? 0.5 : 2;
            if (doc.id === 'bundle-and-preload' && features.hasCustomBundles) score += normTask ? 0.5 : 2;
            if (doc.id === 'spine' && features.hasSpine) score += normTask ? 0.5 : 2;
            if (doc.id === 'effect-material' && features.hasCustomEffects) score += normTask ? 0.5 : 2;
            if (doc.id === 'minigame-first-screen' && features.hasMiniGameTemplates) score += normTask ? 0.5 : 2;
        }

        return {
            id: doc.id,
            path: doc.path,
            layer: doc.layer,
            title: doc.title,
            score: Number(score.toFixed(2)),
        };
    });

    scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const topDocs = normTask ? scored.filter((d) => d.score > 0).slice(0, 6) : scored.slice(0, 6);

    const matchedFiles = [];
    if (normTask) {
        const keywords = normTask.split(/[\s,，、/]+/).filter((t) => t.length >= 2);
        const candidates = [
            ...(report?.scripts?.scripts || []).map((s) => ({ path: s.path, label: s.ccclasses.join(',') })),
            ...(report?.scenes?.scenes || []).map((s) => ({ path: s.path, label: s.viewportLayout })),
            ...(report?.prefabs?.prefabs || []).map((p) => ({ path: p.path, label: p.rootName || '' })),
        ];
        for (const item of candidates) {
            const hay = normalizeForMatch(`${item.path} ${item.label}`);
            if (keywords.some((kw) => hay.includes(kw))) {
                matchedFiles.push(item.path);
                if (matchedFiles.length >= 10) break;
            }
        }
    }

    const suggestedCommand = `node .agents/skills/cocos-creator-3.8/scripts/cocos-skill.cjs verify --project "${report?.project || '.'}"`;

    return {
        task: rawTask || null,
        docs: topDocs,
        matchedFiles,
        suggestedCommand,
    };
}

function inspectProject(projectDir, sectionOrOpts = 'all') {
    let section = 'all';
    let forTask = null;
    let writeProfile = false;
    let diffProfile = false;

    if (typeof sectionOrOpts === 'string') {
        section = sectionOrOpts;
    } else if (sectionOrOpts && typeof sectionOrOpts === 'object') {
        section = sectionOrOpts.section ?? 'all';
        forTask = sectionOrOpts.forTask ?? sectionOrOpts.for ?? null;
        writeProfile = Boolean(sectionOrOpts.writeProfile);
        diffProfile = Boolean(sectionOrOpts.diffProfile);
    }

    if (!VALID_SECTIONS.has(section)) {
        throw new Error(`不支持的 --section 值：${section}（可选：${[...VALID_SECTIONS].join(', ')}）`);
    }
    const resolvedDir = path.resolve(projectDir ?? '.');
    if (!lstatIfPresent(resolvedDir)?.isDirectory()) {
        throw new Error(`工程目录不存在：${resolvedDir}`);
    }
    const project = fs.realpathSync(resolvedDir);

    const include = (name) => section === 'all' || section === name;
    const report = {
        project: toPosix(project),
        section,
    };

    const needAllForProfile = writeProfile || diffProfile;
    if (include('meta') || needAllForProfile) report.meta = inspectMeta(project);
    if (include('bundles') || needAllForProfile) report.bundles = inspectBundles(project);
    if (include('scenes') || needAllForProfile) report.scenes = inspectScenes(project);
    if (include('prefabs') || needAllForProfile) report.prefabs = inspectPrefabs(project);
    if (include('scripts') || needAllForProfile) report.scripts = inspectScripts(project);
    if (include('lessons')) report.lessons = inspectLessons(project);

    const profileSummary = detectFeaturesAndArchetype(project, report);
    report.archetype = profileSummary.archetype;
    report.features = profileSummary.features;
    report.metrics = profileSummary.metrics;

    // Profile drift detection
    const profilePath = path.join(project, PROFILE_REL);
    const snapshot = buildProfileSnapshot(report);
    let drift = null;
    if (statIfPresent(profilePath)?.isFile()) {
        const prev = readJsonSafe(profilePath);
        if (prev.ok && prev.data && typeof prev.data === 'object') {
            drift = {
                comparedTo: toPosix(PROFILE_REL),
                ...diffProfiles(prev.data, snapshot),
            };
        } else {
            drift = {
                comparedTo: toPosix(PROFILE_REL),
                hasDrift: false,
                error: prev.ok ? '基线画像格式无效' : prev.error,
            };
        }
    } else if (diffProfile) {
        drift = {
            comparedTo: null,
            hasDrift: false,
            message: '未找到基线画像 .cocos-skill/profile.json（可先运行 --write-profile 生成）',
        };
    }
    report.drift = drift;

    if (writeProfile) {
        writeJsonAtomic(profilePath, snapshot);
        report.profileWritten = toPosix(PROFILE_REL);
    }

    report.recommendations = recommendContext(report, forTask);

    return report;
}

function formatSummary(report) {
    const lines = [];
    lines.push(`工程洞察报告: ${report.project}`);
    lines.push(`工程画像: archetype=${report.archetype} | 分屏=${report.features?.hasSplitScreen ? '是' : '否'} | 常驻过场=${report.features?.hasPersistTransition ? '是' : '否'} | Bundle=${report.features?.hasCustomBundles ? '是' : '否'} | Spine=${report.features?.hasSpine ? '是' : '否'} | Effect=${report.features?.hasCustomEffects ? '是' : '否'} | 项目配置=${report.features?.hasProjectOverrideConfig ? '有' : '无'}`);
    if (report.metrics) {
        lines.push(`关键指标: 场景=${report.metrics.totalScenes} (分屏=${report.metrics.splitScenes}) | 脚本=${report.metrics.totalScripts} | 预制体中文率=${(report.metrics.cnPrefabRate * 100).toFixed(1)}% | resources=${report.metrics.resourcesAssetCount}`);
    }

    if (report.meta) {
        const m = report.meta;
        const dr = m.designResolution;
        lines.push('\n[工程元数据]');
        lines.push(`  项目名称: ${m.projectName ?? '未知'} | Creator 版本: ${m.creatorVersion ?? '未声明'} | tsconfig: ${m.hasTsconfig ? '有' : '无'}`);
        lines.push(`  类型声明: ${m.declarations.exists ? m.declarations.path : '缺失'} (引用 ${m.declarations.references.length} 项)`);
        lines.push(`  设计分辨率: ${dr.found ? `${dr.width}×${dr.height} (fitWidth=${dr.fitWidth}, fitHeight=${dr.fitHeight})` : '缺失'} [${dr.status}]`);
        lines.push(`  自定义 Layer: ${m.customLayers.length} | 碰撞分组: ${m.collisionGroups.length} | 管线: ${m.renderPipeline ? JSON.stringify(m.renderPipeline) : '默认'}`);
        for (const w of m.warnings) lines.push(`  [警告] ${w}`);
    }

    if (report.bundles) {
        const b = report.bundles;
        lines.push('\n[Asset Bundle 与资源包]');
        lines.push(`  自定义 Bundle 数: ${b.bundles.length} | assets/resources/ 资源数: ${b.resourcesAssetCount}`);
        for (const item of b.bundles) {
            lines.push(`  - ${item.name} (${item.relPath}) priority=${item.priority ?? '-'} compression=${item.compressionType ?? '-'} remote=${item.isRemote} scenes=${item.sceneCount} assets=${item.assetCount}`);
        }
        for (const w of b.warnings) lines.push(`  [警告] ${w}`);
    }

    if (report.scenes) {
        const s = report.scenes;
        lines.push(`\n[场景与相机布局] 共 ${s.sceneCount} 个场景、${s.scriptCount} 个脚本`);
        for (const scene of s.scenes) {
            lines.push(`  - ${scene.path} | layout=${scene.viewportLayout} | autoReleaseAssets=${scene.autoReleaseAssets ?? '未知'} | Canvas=${scene.canvasCount} Widget=${scene.widgetCount} SafeArea=${scene.safeAreaCount}`);
            if (scene.cameras.length) {
                for (const cam of scene.cameras) {
                    const r = cam.rect ? `Rect(${cam.rect.x}, ${cam.rect.y}, ${cam.rect.width}, ${cam.rect.height})` : '未知';
                    lines.push(`    相机: ${cam.nodePath} ${r} priority=${cam.priority} clearFlags=${cam.clearFlags}`);
                }
            }
            if (scene.mountedScripts.length) {
                for (const comp of scene.mountedScripts) {
                    lines.push(`    挂载: ${comp.nodePath} -> ${comp.scriptPath} (${comp.effectiveActive ? '启用' : '未启用'})`);
                }
            }
            if (scene.persistCandidates.length) {
                lines.push(`    常驻过场候选: ${scene.persistCandidates.map((c) => c.path || c.nodePath).join(', ')}`);
            }
        }
        for (const w of s.warnings) lines.push(`  [提示] ${w}`);
    }

    if (report.prefabs) {
        lines.push(`\n[预制体] 共 ${report.prefabs.count} 个`);
        for (const pf of report.prefabs.prefabs) {
            lines.push(`  - ${pf.path} (根节点=${pf.rootName ?? '未知'}, 中文=${pf.hasChineseName ? '是' : '否'}, 嵌套=${pf.nestedPrefabCount})`);
        }
    }

    if (report.scripts) {
        lines.push(`\n[TypeScript 脚本] 共 ${report.scripts.count} 个`);
        for (const sc of report.scripts.scripts) {
            const cls = sc.ccclasses.length ? sc.ccclasses.join(',') : (sc.exportedClasses.join(',') || '-');
            lines.push(`  - ${sc.path} (类=${cls}, @property=${sc.propertyCount})`);
        }
    }

    if (report.lessons) {
        const l = report.lessons;
        lines.push('\n[经验台账]');
        lines.push(`  来源: ${l.source} | 总计: ${l.total} (open=${l.openCount}, promoted=${l.promotedCount}, archived=${l.archivedCount})`);
        for (const item of l.recentOpen) {
            lines.push(`  - [${item.id}] (${item.category}) ${item.title} -> ${item.fix}`);
        }
    }

    if (report.drift) {
        lines.push('\n[画像漂移检测]');
        if (report.drift.message) {
            lines.push(`  ${report.drift.message}`);
        } else if (report.drift.error) {
            lines.push(`  [警告] ${report.drift.error}`);
        } else {
            lines.push(`  基线: ${report.drift.comparedTo} | 变化: ${report.drift.hasDrift ? '有漂移' : '无变化'} | 脚本增减: ${report.drift.scriptCountDelta >= 0 ? '+' : ''}${report.drift.scriptCountDelta}`);
            if (report.drift.addedScenes.length) lines.push(`  新增场景: ${report.drift.addedScenes.join(', ')}`);
            if (report.drift.removedScenes.length) lines.push(`  移除场景: ${report.drift.removedScenes.join(', ')}`);
            if (report.drift.addedBundles.length) lines.push(`  新增 Bundle: ${report.drift.addedBundles.join(', ')}`);
            if (report.drift.removedBundles.length) lines.push(`  移除 Bundle: ${report.drift.removedBundles.join(', ')}`);
            if (report.drift.viewportChanges.length) {
                lines.push(`  视口变化: ${report.drift.viewportChanges.map((v) => `${v.path} (${v.from}->${v.to})`).join(', ')}`);
            }
        }
    }

    if (report.profileWritten) {
        lines.push(`\n已写入基线画像: ${report.profileWritten}`);
    }

    if (report.recommendations && report.recommendations.docs.length) {
        lines.push(`\n[推荐阅读上下文]${report.recommendations.task ? ` 任务="${report.recommendations.task}"` : ''}`);
        for (const doc of report.recommendations.docs) {
            lines.push(`  - [${doc.layer}] ${doc.id} (${doc.path}) score=${doc.score} - ${doc.title}`);
        }
        if (report.recommendations.matchedFiles.length) {
            lines.push(`  相关工程文件: ${report.recommendations.matchedFiles.join(', ')}`);
        }
        lines.push(`  建议验证命令: ${report.recommendations.suggestedCommand}`);
    }

    return lines.join('\n');
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3.8/scripts/inspect-project.cjs [选项]');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>   Cocos Creator 3.8.8 工程根目录（默认当前目录）');
    console.log('  --section <name>  输出分节：all|meta|bundles|scenes|prefabs|scripts|lessons（默认 all）');
    console.log('  --for "<task>"    根据中文/英文开发任务推荐最相关的知识文档与工程文件');
    console.log('  --write-profile   写入基线画像 .cocos-skill/profile.json');
    console.log('  --diff-profile    与 .cocos-skill/profile.json 基线对比并输出漂移报告');
    console.log('  --json            以结构化 JSON 输出');
    console.log('  -h, --help        显示帮助信息');
    console.log('');
    console.log('退出码: 0 成功 | 2 参数或工程目录错误');
}

function main(args = process.argv.slice(2)) {
    const { values } = parseArgs({
        args,
        options: {
            project: { type: 'string' },
            section: { type: 'string' },
            for: { type: 'string' },
            'write-profile': { type: 'boolean' },
            'diff-profile': { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) {
        printHelp();
        return 0;
    }
    const report = inspectProject(values.project ?? '.', {
        section: values.section ?? 'all',
        forTask: values.for ?? null,
        writeProfile: Boolean(values['write-profile']),
        diffProfile: Boolean(values['diff-profile']),
    });
    if (values.json) {
        console.log(JSON.stringify(report, null, 2));
    } else {
        console.log(formatSummary(report));
    }
    return 0;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`工程洞察失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { inspectProject, recommendContext, diffProfiles, formatSummary, main };

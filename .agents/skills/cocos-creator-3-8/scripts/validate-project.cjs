#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { checkAll, checkStaged } = require('./check-assets.cjs');
const {
    statIfPresent,
    lstatIfPresent,
    toPosix,
    readJsonSafe,
    walkFiles,
    lineAtOffset,
    stripCommentsPreserveLines,
} = require('./lib/fs-utils.cjs');
const {
    PRIORITY_RANK,
    DEFAULT_DESIGN_RESOLUTION,
    loadProjectConfig,
    getRule,
    shouldFail,
} = require('./lib/rule-registry.cjs');

const CN_RE = /[\u4e00-\u9fff]/;
const DEFAULT_ALLOWED_EN_NODES = Object.freeze([
    'Camera',
    'Canvas',
    'Main Camera',
    'Main Light',
    'Directional Light',
    'UI Camera',
]);
const ALLOWED_NEW_NODES = new Set(['Camera', 'Canvas', 'Main Camera']);
const LAYOUT_NAME_RE = /HUD|遮罩|背景|分割线|面板|菜单/;

/**
 * Replace contents of string/template literals with spaces while preserving
 * quotes, escapes (length), and newlines so regex scans never match strings.
 */
function maskStringsPreserveLength(source) {
    let out = '';
    let i = 0;
    const len = source.length;
    while (i < len) {
        const ch = source[i];
        if (ch === '\'' || ch === '"' || ch === '`') {
            const quote = ch;
            out += ch;
            i += 1;
            while (i < len) {
                const c = source[i];
                if (c === '\\' && i + 1 < len) {
                    out += source[i + 1] === '\n' ? ' \n' : '  ';
                    i += 2;
                    continue;
                }
                if (c === quote) {
                    out += quote;
                    i += 1;
                    break;
                }
                out += c === '\n' ? '\n' : ' ';
                i += 1;
            }
            continue;
        }
        out += ch;
        i += 1;
    }
    return out;
}

function readBalancedDelim(source, openIdx, openChar, closeChar) {
    let depth = 0;
    let i = openIdx;
    const len = source.length;
    while (i < len) {
        const ch = source[i];
        if (ch === '\'' || ch === '"' || ch === '`') {
            const quote = ch;
            i += 1;
            while (i < len) {
                if (source[i] === '\\') {
                    i += 2;
                    continue;
                }
                if (source[i] === quote) {
                    i += 1;
                    break;
                }
                i += 1;
            }
            continue;
        }
        if (ch === openChar) depth += 1;
        else if (ch === closeChar) {
            depth -= 1;
            if (depth === 0) {
                return { inner: source.slice(openIdx + 1, i), startIdx: openIdx, endIdx: i };
            }
        }
        i += 1;
    }
    return null;
}

function unquoteStringLiteral(raw) {
    const trimmed = raw.trim();
    if (trimmed.length < 2) return null;
    const quote = trimmed[0];
    if ((quote !== '\'' && quote !== '"' && quote !== '`') || trimmed[trimmed.length - 1] !== quote) {
        return null;
    }
    const body = trimmed.slice(1, -1);
    return body.replace(/\\(['"`\\nrt])/g, (_m, ch) => {
        if (ch === 'n') return '\n';
        if (ch === 'r') return '\r';
        if (ch === 't') return '\t';
        return ch;
    });
}

function extractTopLevelObjectOptions(objectInner) {
    const entries = {};
    let partStart = 0;
    let braceDepth = 0;
    let bracketDepth = 0;
    let parenDepth = 0;
    let i = 0;
    const len = objectInner.length;

    const commitPart = (end) => {
        const chunk = objectInner.slice(partStart, end).trim();
        partStart = end + 1;
        if (!chunk) return;
        const m = /^(?:(['"])([^'"]+)\1|([A-Za-z_$][\w$]*))\s*:\s*([\s\S]*)$/.exec(chunk);
        if (!m) return;
        const key = m[2] || m[3];
        entries[key] = m[4].trim();
    };

    while (i < len) {
        const ch = objectInner[i];
        if (ch === '\'' || ch === '"' || ch === '`') {
            const quote = ch;
            i += 1;
            while (i < len) {
                if (objectInner[i] === '\\') {
                    i += 2;
                    continue;
                }
                if (objectInner[i] === quote) {
                    i += 1;
                    break;
                }
                i += 1;
            }
            continue;
        }
        if (ch === '{') braceDepth += 1;
        else if (ch === '}') braceDepth -= 1;
        else if (ch === '[') bracketDepth += 1;
        else if (ch === ']') bracketDepth -= 1;
        else if (ch === '(') parenDepth += 1;
        else if (ch === ')') parenDepth -= 1;
        else if (ch === ',' && braceDepth === 0 && bracketDepth === 0 && parenDepth === 0) {
            commitPart(i);
        }
        i += 1;
    }
    commitPart(len);
    return entries;
}

function createReporter(findings, disabledSet) {
    return function emit(ruleId, { file, line = 1, message, fix, severity }) {
        const meta = getRule(ruleId);
        if (!meta) {
            throw new Error(`未注册的校验规则：${ruleId}`);
        }
        if (meta.allowOverride && (disabledSet.has(meta.id) || disabledSet.has(meta.group))) {
            return false;
        }
        findings.push({
            rule: meta.id,
            group: meta.group,
            priority: meta.priority,
            severity: severity || meta.defaultSeverity,
            file,
            line,
            message,
            fix,
            doc: meta.doc,
        });
        return true;
    };
}

function checkHotPaths(code, masked, relPath, emit) {
    const methodRe = /(?:^|[\s;{}])(?:(?:public|protected|private|override|static)\s+)*(?:update|lateUpdate)\s*\(/g;
    const antiPatterns = [
        { re: /\bgetComponent\s*\(/g, label: 'getComponent(...)', fix: '在 onLoad()/start() 中缓存组件引用，避免每帧查找' },
        { re: /(?<![.\w$])find\s*\(/g, label: 'find(...)', fix: '通过 @property 引用或在初始化阶段缓存目标节点' },
        { re: /\bnew\s+Vec3\s*\(/g, label: 'new Vec3(...)', fix: '在模块/类级复用临时 Vec3 实例，避免每帧分配触发 GC' },
        { re: /\bnew\s+Color\s*\(/g, label: 'new Color(...)', fix: '在模块/类级复用临时 Color 实例，避免每帧分配触发 GC' },
        { re: /\binstantiate\s*\(/g, label: 'instantiate(...)', fix: '使用 NodePool 预热并复用节点，避免在帧循环高频实例化' },
    ];

    let m;
    while ((m = methodRe.exec(masked)) !== null) {
        const openParenIdx = masked.indexOf('(', m.index);
        if (openParenIdx < 0) continue;
        const paren = readBalancedDelim(masked, openParenIdx, '(', ')');
        if (!paren) continue;

        let cursor = paren.endIdx + 1;
        // Skip optional return type annotation until '{' (abort if ';' or '=' comes first)
        let angleDepth = 0;
        let braceIdx = -1;
        while (cursor < masked.length) {
            const ch = masked[cursor];
            if (ch === '<') angleDepth += 1;
            else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
            else if (angleDepth === 0) {
                if (ch === '{') {
                    braceIdx = cursor;
                    break;
                }
                if (ch === ';' || ch === '=') break;
            }
            cursor += 1;
        }
        if (braceIdx < 0) continue;
        const body = readBalancedDelim(masked, braceIdx, '{', '}');
        if (!body) continue;

        const bodyText = body.inner;
        const bodyStart = braceIdx + 1;
        for (const ap of antiPatterns) {
            ap.re.lastIndex = 0;
            let hit;
            while ((hit = ap.re.exec(bodyText)) !== null) {
                emit('V09_HOT_PATH_ANTI_PATTERN', {
                    file: relPath,
                    line: lineAtOffset(code, bodyStart + hit.index),
                    message: `update/lateUpdate 热路径中检测到 ${ap.label}`,
                    fix: ap.fix,
                });
            }
        }
    }
}

function validateTypeScript(absPath, relPath, emit) {
    const raw = fs.readFileSync(absPath, 'utf8');
    const code = stripCommentsPreserveLines(raw);
    const masked = maskStringsPreserveLength(code);

    // V01: Forbidden / deprecated APIs & Cocos 4.0 / PinK leftovers (P0)
    const v01Patterns = [
        { re: /\bcc\.(loader|systemEvent|director|game|find)\b/g, msg: '禁止使用 2.x 全局 cc.* API', fix: "从 'cc' 模块具名导入并使用 3.8.8 官方 API（如 director/game/input/assetManager）" },
        { re: /\bnew\s+cc\./g, msg: '禁止使用 new cc.* 构造器', fix: "从 'cc' 导入对应类后直接实例化" },
        { re: /\bLabelOutline\b/g, msg: 'LabelOutline 在 3.8.2+ 已废弃', fix: '改用 Label 组件内置 enableOutline / outlineColor / outlineWidth' },
        { re: /\bLabelShadow\b/g, msg: 'LabelShadow 在 3.8.2+ 已废弃', fix: '改用 Label 组件内置 enableShadow / shadowColor / shadowOffset / shadowBlur' },
        { re: /\btweenUtil\b/g, msg: 'tweenUtil 已废弃', fix: "从 'cc' 导入 tween(target).to(...).start()" },
        { re: /\bsys\.getSafeAreaRect\(\s*[^)\s][^)]*\)/g, msg: 'Cocos Creator 3.8.8 中 sys.getSafeAreaRect() 无参数', fix: '改为 sys.getSafeAreaRect()' },
        { re: /\bAudioListener\b/g, msg: 'Cocos Creator 3.8.8 无内置 AudioListener 组件', fix: '仅使用 AudioSource 并保持全局 BGM 单例，避免双相机/双角色重复挂载' },
        { re: /\b(?:this\.node|[A-Za-z_$][\w$]*[Nn]ode)\.(width|height|opacity|zIndex|anchorX|anchorY)\b/g, msg: '禁止直接访问 Node 上的 2.x 属性（width/height/opacity/zIndex/anchorX/anchorY）', fix: '改用 UITransform、UIOpacity 与 setSiblingIndex()' },
        { re: /cocos\.config\.json/g, msg: '检测到 Cocos 4.0 配置文件名 cocos.config.json', fix: 'Creator 3.8.8 请使用 settings/v2/packages/project.json' },
        { re: /\bcocos\s+(?:tools|agent)\b/g, msg: '检测到已移除的 cocos-cli 命令', fix: '改用 node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs' },
        { re: /\bpink_[a-z_]+\b/g, msg: '检测到 PinK 私有工具引用', fix: '改用 Cocos Creator 3.8.8 官方 API 与编辑器工作流' },
    ];
    for (const rule of v01Patterns) {
        rule.re.lastIndex = 0;
        let m;
        while ((m = rule.re.exec(masked)) !== null) {
            emit('V01_FORBIDDEN_API', {
                file: relPath,
                line: lineAtOffset(code, m.index),
                message: `${rule.msg}（命中：${m[0]}）`,
                fix: rule.fix,
            });
        }
    }

    // V02: @property must use options object with Chinese displayName and tooltip (P1)
    const propRe = /@property\b/g;
    let pm;
    while ((pm = propRe.exec(masked)) !== null) {
        let cursor = pm.index + pm[0].length;
        while (cursor < code.length && /\s/.test(code[cursor])) cursor += 1;
        if (code[cursor] !== '(') {
            emit('V02_PROPERTY_CN_META', {
                file: relPath,
                line: lineAtOffset(code, pm.index),
                message: '禁止使用裸 @property',
                fix: "改为 @property({ type: ..., displayName: '中文名称', tooltip: '中文说明' })",
            });
            continue;
        }
        const balanced = readBalancedDelim(code, cursor, '(', ')');
        if (!balanced) {
            emit('V02_PROPERTY_CN_META', {
                file: relPath,
                line: lineAtOffset(code, pm.index),
                message: '@property 参数括号未闭合',
                fix: '补全括号并提供中文 displayName 与 tooltip',
            });
            continue;
        }
        const trimmed = balanced.inner.trim();
        if (!trimmed.startsWith('{')) {
            emit('V02_PROPERTY_CN_META', {
                file: relPath,
                line: lineAtOffset(code, pm.index),
                message: '@property 必须传入配置对象并包含中文 displayName 与 tooltip',
                fix: "改为 @property({ type: ..., displayName: '中文名称', tooltip: '中文说明' })",
            });
            continue;
        }
        const obj = readBalancedDelim(trimmed, 0, '{', '}');
        if (!obj) {
            emit('V02_PROPERTY_CN_META', {
                file: relPath,
                line: lineAtOffset(code, pm.index),
                message: '@property 配置对象花括号未闭合',
                fix: '补全配置对象并提供中文 displayName 与 tooltip',
            });
            continue;
        }
        const opts = extractTopLevelObjectOptions(obj.inner);
        const displayName = opts.displayName ? unquoteStringLiteral(opts.displayName) : null;
        const tooltip = opts.tooltip ? unquoteStringLiteral(opts.tooltip) : null;
        if (!displayName || !CN_RE.test(displayName)) {
            emit('V02_PROPERTY_CN_META', {
                file: relPath,
                line: lineAtOffset(code, pm.index),
                message: '@property 缺少中文 displayName',
                fix: "补充 displayName: '中文名称'",
            });
        }
        if (!tooltip || !CN_RE.test(tooltip)) {
            emit('V02_PROPERTY_CN_META', {
                file: relPath,
                line: lineAtOffset(code, pm.index),
                message: '@property 缺少中文 tooltip',
                fix: "补充 tooltip: '中文说明'",
            });
        }
    }

    // V03: new Node('...') must be Chinese (except Camera/Canvas/Main Camera) (P1)
    const newNodeLocRe = /\bnew\s+Node\s*\(/g;
    let nm;
    while ((nm = newNodeLocRe.exec(masked)) !== null) {
        const openIdx = code.indexOf('(', nm.index);
        if (openIdx < 0) continue;
        const balanced = readBalancedDelim(code, openIdx, '(', ')');
        if (!balanced) continue;
        const nodeName = unquoteStringLiteral(balanced.inner);
        if (nodeName && !ALLOWED_NEW_NODES.has(nodeName) && !CN_RE.test(nodeName)) {
            emit('V03_CN_NAMING', {
                file: relPath,
                line: lineAtOffset(code, nm.index),
                message: `程序化创建节点 "${nodeName}" 未使用中文命名`,
                fix: '除 Camera/Canvas 外所有节点均须使用中文名称',
            });
        }
    }

    // V04_DIRECT_POS_MUTATION (P0)
    const posMutRe = /\b(?:this\.node|[A-Za-z_$][\w$]*[Nn]ode)\.position\.[xyz]\s*(?:[+\-*/]?=)/g;
    let posM;
    while ((posM = posMutRe.exec(masked)) !== null) {
        emit('V04_DIRECT_POS_MUTATION', {
            file: relPath,
            line: lineAtOffset(code, posM.index),
            message: `禁止直接修改节点坐标分量（${posM[0]}）`,
            fix: '使用 node.setPosition(x, y, z) 更新运行时位置',
        });
    }

    // V04_WYSIWYG_STATIC_UI (P1)
    const staticUiMatch = /\bnew\s+Node\b/.exec(masked);
    const uiCompMatch = /\.addComponent\s*\(\s*(?:Button|Label|Sprite|Canvas|Widget)\s*\)/.exec(masked);
    const allowDynamicPool = /\/\/\s*@cocos-skill-allow:\s*(?:V04_WYSIWYG_STATIC_UI|dynamic-pool)\b/.test(raw);
    if (staticUiMatch && uiCompMatch && !allowDynamicPool) {
        emit('V04_WYSIWYG_STATIC_UI', {
            file: relPath,
            line: lineAtOffset(code, uiCompMatch.index),
            message: '检测到脚本内动态创建静态 UI 组件（new Node + addComponent(UI)）',
            fix: '请遵循编辑器所见即所得，将静态 UI 在 .scene/.prefab 中搭建并通过 @property 引用；若为纯动态元素请使用预制体 + NodePool（或显式添加 // @cocos-skill-allow: dynamic-pool 注释豁免）',
        });
    }

    // V05_SHOW_ALL_OR_EXACT_FIT (P0)
    const resPolicyRe = /\bResolutionPolicy\.(SHOW_ALL|EXACT_FIT)\b/g;
    let rm;
    while ((rm = resPolicyRe.exec(masked)) !== null) {
        emit('V05_SHOW_ALL_OR_EXACT_FIT', {
            file: relPath,
            line: lineAtOffset(code, rm.index),
            message: `禁止使用 ${rm[0]}（会产生黑边或拉伸）`,
            fix: '改为动态 FIXED_HEIGHT / FIXED_WIDTH 适配 1280×720 横屏',
        });
    }

    // V06_REMOVE_BUNDLE_WITHOUT_RELEASE (P0)
    const removeMatch = /\bassetManager\.removeBundle\s*\(/.exec(masked);
    if (removeMatch && !/\breleaseAll\s*\(/.test(masked)) {
        emit('V06_REMOVE_BUNDLE_WITHOUT_RELEASE', {
            file: relPath,
            line: lineAtOffset(code, removeMatch.index),
            message: '调用 assetManager.removeBundle() 前未发现 releaseAll()',
            fix: '先确认无引用后执行 bundle.releaseAll()，再调用 assetManager.removeBundle(bundle)',
        });
    }

    // V06_UNMATCHED_LISTENER (P2)
    const listenerTargets = ['input', 'screen', 'view', 'game', 'director'];
    for (const target of listenerTargets) {
        const onMatch = new RegExp(`\\b${target}\\.on\\s*\\(`).exec(masked);
        const hasOff = new RegExp(`\\b${target}\\.off\\s*\\(`).test(masked);
        if (onMatch && !hasOff) {
            emit('V06_UNMATCHED_LISTENER', {
                file: relPath,
                line: lineAtOffset(code, onMatch.index),
                message: `注册了 ${target}.on(...) 但同文件未见对应的 ${target}.off(...)`,
                fix: `请在 onDisable() 中配对注销 ${target}.off(...)，避免重复回调与内存泄漏`,
            });
        }
    }

    // V06_PERSIST_SINGLETON_GUARD (P2)
    const persistMatch = /\bdirector\.addPersistRootNode\s*\(/.exec(masked);
    if (persistMatch && !/\b(?:_instance|instance|isPersistRootNode|getChildByName)\b/.test(masked)) {
        emit('V06_PERSIST_SINGLETON_GUARD', {
            file: relPath,
            line: lineAtOffset(code, persistMatch.index),
            message: '调用 director.addPersistRootNode() 未检测到单例防重守卫',
            fix: '请在 onLoad 中通过静态单例或 director.isPersistRootNode() 防止返回起始场景时重复创建常驻节点',
        });
    }

    // V09_HOT_PATH_ANTI_PATTERN (P2)
    checkHotPaths(code, masked, relPath, emit);
}

function resolveRef(rows, ref) {
    const id = ref?.__id__;
    if (!Number.isInteger(id) || id < 0 || id >= rows.length) return null;
    return rows[id];
}

function validateSceneOrPrefab(absPath, relPath, emit, allowedEnglishNodes) {
    const isPrefab = relPath.endsWith('.prefab');
    if (isPrefab) {
        const baseName = path.basename(relPath, '.prefab');
        if (!CN_RE.test(baseName)) {
            emit('V03_CN_NAMING', {
                file: relPath,
                line: 1,
                message: `预制体文件名 "${path.basename(relPath)}" 未使用中文命名`,
                fix: '所有 .prefab 文件名及其根节点必须使用中文命名（同步维护 .meta）',
            });
        }
    }

    const parsed = readJsonSafe(absPath);
    if (!parsed.ok || !Array.isArray(parsed.data)) {
        return; // JSON syntax errors are reported by V07_ASSETS_AND_META
    }
    const rows = parsed.data;

    for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        if (!row || typeof row !== 'object') continue;
        if (row.__type__ === 'cc.Node') {
            const name = typeof row._name === 'string' ? row._name : '';
            if (name && !allowedEnglishNodes.has(name) && !CN_RE.test(name)) {
                emit('V03_CN_NAMING', {
                    file: relPath,
                    line: 1,
                    message: `节点 "${name}" 未使用中文命名`,
                    fix: '除 Built-in Camera/Canvas（及 .cocos-skill.json 白名单）外所有业务节点均须使用中文名称',
                });
            }
        } else if (row.__type__ === 'cc.Widget') {
            if (row._alignMode === 1) {
                const owner = resolveRef(rows, row.node);
                const ownerName = owner?._name ?? '<未知节点>';
                emit('V04_WIDGET_ALWAYS', {
                    file: relPath,
                    line: 1,
                    message: `节点 "${ownerName}" 的 Widget 使用 AlignMode.ALWAYS（_alignMode=1）`,
                    fix: '避免脚本与 ALWAYS 模式争抢位置/尺寸，优先改为 ON_WINDOW_RESIZE(2) 或 ONCE(0)',
                });
            }
        } else if (!isPrefab && row.__type__ === 'cc.Canvas') {
            const owner = resolveRef(rows, row.node);
            if (owner && Array.isArray(owner._children)) {
                for (const childRef of owner._children) {
                    const child = resolveRef(rows, childRef);
                    if (!child || typeof child !== 'object') continue;
                    const name = typeof child._name === 'string' ? child._name : '';
                    if (!name || allowedEnglishNodes.has(name) || !LAYOUT_NAME_RE.test(name)) continue;
                    const comps = (child._components || []).map((ref) => resolveRef(rows, ref)?.__type__).filter(Boolean);
                    if (!comps.includes('cc.Widget')) {
                        emit('V05_MISSING_WIDGET', {
                            file: relPath,
                            line: 1,
                            message: `Canvas 直接子节点 "${name}" 疑似全屏/半屏布局容器，但未挂载 cc.Widget`,
                            fix: '为 HUD/遮罩/背景/分割线/面板/菜单挂载 cc.Widget 防止不同分辨率黑边或偏移',
                        });
                    }
                }
            }
        }
    }
}

function validateProjectSettings(project, emit, expectedRes) {
    const settingsPath = path.join(project, 'settings', 'v2', 'packages', 'project.json');
    if (!statIfPresent(settingsPath)?.isFile()) return;
    const parsed = readJsonSafe(settingsPath);
    if (!parsed.ok) return;
    const dr = parsed.data?.general?.designResolution;
    if (!dr || typeof dr !== 'object') return;
    const relPath = 'settings/v2/packages/project.json';
    if (dr.fitWidth === true && dr.fitHeight === true) {
        emit('V05_SHOW_ALL_OR_EXACT_FIT', {
            file: relPath,
            line: 1,
            message: 'designResolution 同时开启 fitWidth 与 fitHeight（等同 SHOW_ALL，易产生黑边）',
            fix: '改为 fitHeight: true, fitWidth: false 并在运行时按宽高比动态切换 FIXED_HEIGHT / FIXED_WIDTH',
        });
    }
    const targetW = expectedRes?.width ?? DEFAULT_DESIGN_RESOLUTION.width;
    const targetH = expectedRes?.height ?? DEFAULT_DESIGN_RESOLUTION.height;
    if (dr.width !== targetW || dr.height !== targetH) {
        emit('V05_NON_TARGET_RESOLUTION', {
            file: relPath,
            line: 1,
            message: `designResolution 为 ${dr.width}×${dr.height}，与目标基准 ${targetW}×${targetH} 不一致`,
            fix: `将 general.designResolution 设置为 width: ${targetW}, height: ${targetH}，或在 .cocos-skill.json 中配置项目的 designResolution`,
        });
    }
}

function runAssetCheckQuiet(project, staged) {
    const errors = [];
    const origLog = console.log;
    const origErr = console.error;
    let exitCode = 0;
    try {
        console.log = () => {};
        console.error = (...parts) => {
            const msg = parts.map((p) => String(p)).join(' ').trim();
            if (msg) errors.push(msg);
        };
        exitCode = staged ? checkStaged(project) : checkAll(project);
    } catch (error) {
        errors.push(`资产检查执行异常：${error.message}`);
        exitCode = 2;
    } finally {
        console.log = origLog;
        console.error = origErr;
    }
    return { exitCode, errors };
}

function runTscCheck(project, emit, configWarnings) {
    const tsconfigPath = path.join(project, 'tsconfig.json');
    if (!statIfPresent(tsconfigPath)?.isFile()) {
        configWarnings.push('未找到 tsconfig.json，已跳过 V08 TypeScript 类型检查');
        return;
    }

    const candidates = [
        path.join(project, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc'),
        'tsc',
    ];
    let ran = false;
    for (const cmd of candidates) {
        const res = spawnSync(cmd, ['--noEmit', '--pretty', 'false'], {
            cwd: project,
            encoding: 'utf8',
            shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
            windowsHide: true,
        });
        if (res.error && res.error.code === 'ENOENT') continue;
        ran = true;
        if (res.status !== 0) {
            const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
            const lineRe = /^(.+?)\((\d+),\d+\):\s*error\s+(TS\d+):\s*(.+)$/gm;
            let matched = false;
            let m;
            while ((m = lineRe.exec(output)) !== null) {
                matched = true;
                emit('V08_TYPESCRIPT_CHECK', {
                    file: toPosix(m[1]),
                    line: Number(m[2]),
                    message: `${m[3]}: ${m[4].trim()}`,
                    fix: '根据 temp/declarations/cc.d.ts 修复类型或签名不匹配',
                });
            }
            if (!matched) {
                emit('V08_TYPESCRIPT_CHECK', {
                    file: 'tsconfig.json',
                    line: 1,
                    message: output.trim().slice(0, 300) || `tsc 退出码 ${res.status}`,
                    fix: '检查 tsconfig.json 与编译报错',
                });
            }
        }
        break;
    }
    if (!ran) {
        configWarnings.push('当前环境未安装本地 tsc，已跳过 V08 TypeScript 类型检查');
    }
}

function validateProject(projectDir, options = {}) {
    const resolvedDir = path.resolve(projectDir ?? '.');
    if (!lstatIfPresent(resolvedDir)?.isDirectory()) {
        throw new Error(`工程目录不存在：${resolvedDir}`);
    }
    const project = fs.realpathSync(resolvedDir);
    const findings = [];
    const configWarnings = [];
    const staged = Boolean(options.staged);
    const useTsc = Boolean(options.tsc);

    const cfgRes = loadProjectConfig(project);
    const allowedEnglishNodes = new Set([
        ...DEFAULT_ALLOWED_EN_NODES,
        ...(cfgRes.config.allowedEnglishNodes || []),
    ]);
    const disabledSet = new Set(cfgRes.config.disabledRules || []);

    const failOn = options.failOn
        ?? (options.strict ? 'P2' : (cfgRes.config.defaultFailOn ?? 'P1'));
    if (!Object.hasOwn(PRIORITY_RANK, failOn)) {
        throw new Error(`无效的 --fail-on 等级：${failOn}（可选：P0|P1|P2）`);
    }

    const emit = createReporter(findings, disabledSet);

    if (cfgRes.error) {
        configWarnings.push(cfgRes.error);
        emit('V00_P0_OVERRIDE_FORBIDDEN', {
            file: cfgRes.path,
            line: 1,
            message: cfgRes.error,
            fix: '修复 .cocos-skill.json 语法并确保根节点为 JSON 对象',
        });
    }
    for (const blocked of cfgRes.blockedP0Overrides) {
        const msg = `.cocos-skill.json 禁止禁用 P0 规则/规则组 "${blocked}"（已拒绝豁免并继续执行）`;
        configWarnings.push(msg);
        emit('V00_P0_OVERRIDE_FORBIDDEN', {
            file: cfgRes.path,
            line: 1,
            message: msg,
            fix: `从 disabledRules 中移除 "${blocked}"；仅允许豁免 P1/P2 规则`,
        });
    }

    let targetFiles = null;
    let runV07 = true;
    let checkSettings = true;

    if (options.files && options.files.length) {
        targetFiles = options.files
            .map((item) => path.resolve(project, item))
            .filter((fp) => statIfPresent(fp)?.isFile());
        const hasAssetOrMeta = targetFiles.some((fp) => {
            const lower = fp.toLowerCase();
            return !lower.endsWith('.ts') || lower.endsWith('.ts.meta');
        });
        const hasSettings = targetFiles.some((fp) => toPosix(path.relative(project, fp)).startsWith('settings/'));
        runV07 = staged || hasAssetOrMeta;
        checkSettings = hasSettings;
    } else {
        targetFiles = walkFiles(path.join(project, 'assets'));
    }

    if (checkSettings) {
        validateProjectSettings(project, emit, cfgRes.config.designResolution);
    }

    for (const absPath of targetFiles) {
        const relPath = toPosix(path.relative(project, absPath));
        const lower = relPath.toLowerCase();
        if (lower.endsWith('.ts') && !lower.endsWith('.d.ts')) {
            validateTypeScript(absPath, relPath, emit);
        } else if (lower.endsWith('.scene') || lower.endsWith('.prefab')) {
            validateSceneOrPrefab(absPath, relPath, emit, allowedEnglishNodes);
        }
    }

    if (runV07 && statIfPresent(path.join(project, 'assets'))?.isDirectory()) {
        const res = runAssetCheckQuiet(project, staged);
        for (const msg of res.errors) {
            emit('V07_ASSETS_AND_META', {
                file: 'assets/',
                line: 1,
                message: msg,
                fix: '在编辑器刷新资源并确保资产/Bundle 与 .meta 成对存在且 __id__ 未越界',
            });
        }
    }

    if (useTsc) {
        runTscCheck(project, emit, configWarnings);
    }

    const counts = { P0: 0, P1: 0, P2: 0 };
    for (const f of findings) {
        if (Object.hasOwn(counts, f.priority)) counts[f.priority] += 1;
    }
    const errorCount = findings.filter((f) => f.severity === 'ERROR').length;
    const warningCount = findings.filter((f) => f.severity === 'WARN').length;
    const passed = !shouldFail(counts, failOn);

    return {
        project: toPosix(project),
        passed,
        failOn,
        strict: failOn === 'P2',
        counts,
        errorCount,
        warningCount,
        findings,
        configWarnings,
    };
}

function formatReport(report) {
    const lines = [];
    const status = report.passed ? 'PASS' : 'FAIL';
    const c = report.counts || { P0: 0, P1: 0, P2: 0 };
    lines.push(`校验结果: ${status} (failOn=${report.failOn}, P0=${c.P0}, P1=${c.P1}, P2=${c.P2}, ERROR=${report.errorCount}, WARN=${report.warningCount})`);
    lines.push(`工程: ${report.project}`);
    if (report.configWarnings?.length) {
        for (const cw of report.configWarnings) lines.push(`[配置提示] ${cw}`);
    }
    if (!report.findings.length) {
        lines.push('未发现任何规范或资产问题。');
        return lines.join('\n');
    }
    const ordered = [...report.findings].sort((a, b) => (
        (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9)
        || a.file.localeCompare(b.file)
        || a.line - b.line
    ));
    for (const f of ordered) {
        lines.push(`[${f.priority}/${f.severity}] ${f.rule} ${f.file}:${f.line} - ${f.message}`);
        lines.push(`          修复建议: ${f.fix}（参考：${f.doc}）`);
    }
    return lines.join('\n');
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3-8/scripts/validate-project.cjs [选项]');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>     Cocos Creator 3.8.8 工程根目录（默认当前目录）');
    console.log('  --files <a,b,...>   仅增量校验指定文件（逗号分隔路径）');
    console.log('  --staged            V07 资产校验仅检查 Git 暂存区');
    console.log('  --fail-on <lvl>     阻断阈值：P0 | P1 | P2（默认 P1）');
    console.log('  --strict            等价 --fail-on P2（任何发现均阻断）');
    console.log('  --tsc               额外执行 tsc --noEmit 类型检查（V08）');
    console.log('  --json              以结构化 JSON 输出');
    console.log('  -h, --help          显示帮助信息');
    console.log('');
    console.log('退出码: 0 通过 | 1 达到 --fail-on 阻断阈值 | 2 参数或运行错误');
}

function main(args = process.argv.slice(2)) {
    const { values } = parseArgs({
        args,
        options: {
            project: { type: 'string' },
            files: { type: 'string' },
            staged: { type: 'boolean' },
            'fail-on': { type: 'string' },
            strict: { type: 'boolean' },
            tsc: { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) {
        printHelp();
        return 0;
    }
    const files = values.files ? values.files.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const report = validateProject(values.project ?? '.', {
        files,
        staged: Boolean(values.staged),
        failOn: values['fail-on'],
        strict: Boolean(values.strict),
        tsc: Boolean(values.tsc),
    });
    if (values.json) {
        console.log(JSON.stringify(report, null, 2));
    } else {
        console.log(formatReport(report));
    }
    return report.passed ? 0 : 1;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`校验执行失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { validateProject, formatReport, stripCommentsPreserveLines, main };

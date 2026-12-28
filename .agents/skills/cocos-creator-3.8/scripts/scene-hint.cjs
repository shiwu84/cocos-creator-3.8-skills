#!/usr/bin/env node
'use strict';

const { lstatSync, readFileSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const UUID_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LFS_HEADER = Buffer.from('version https://git-lfs.github.com/spec/v1\n');
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

const compare = (a, b) => Number(a > b) - Number(a < b);

function toPosix(filePath) {
    return filePath.split(path.sep).join('/');
}

function isLfsPointer(buffer) {
    return buffer.subarray(0, LFS_HEADER.length).equals(LFS_HEADER);
}

function readJsonFile(filename) {
    const raw = readFileSync(filename);
    if (isLfsPointer(raw)) return { lfs: true };
    const data = JSON.parse(UTF8_DECODER.decode(raw).replace(/^\uFEFF/, ''));
    return { lfs: false, data };
}

// 计算 Cocos Creator 3.8.8 脚本组件序列化 __type__ 所需的完整与压缩 UUID。
function componentIds(uuid) {
    if (typeof uuid !== 'string') throw new TypeError('无效 UUID');
    const code = uuid.replace(/^urn:uuid:/i, '').replace(/[{}-]/g, '').toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(code)) throw new TypeError(`无效 UUID 格式：${uuid}`);
    const normal = `${code.slice(0, 8)}-${code.slice(8, 12)}-${code.slice(12, 16)}-${code.slice(16, 20)}-${code.slice(20)}`;
    const ids = [normal];
    for (const prefix of [2, 5]) {
        let packed = code.slice(0, prefix);
        for (let offset = prefix; offset < 32; offset += 3) {
            const bits = Number.parseInt(code.slice(offset, offset + 3), 16);
            packed += UUID_DIGITS[bits >> 6] + UUID_DIGITS[bits & 63];
        }
        ids.push(packed);
    }
    return ids;
}

function collectAssets(project, assetsDir, warnings) {
    const scenes = [];
    const scriptMetaPaths = [];
    const stack = [assetsDir];

    while (stack.length) {
        const dir = stack.pop();
        const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name));
        for (const entry of entries) {
            if (entry.name.startsWith('.')) continue;
            const fullPath = path.join(dir, entry.name);
            let lstat;
            try {
                lstat = lstatSync(fullPath);
            } catch (error) {
                warnings.push(`无法读取条目 ${toPosix(path.relative(project, fullPath))}：${error.message}`);
                continue;
            }
            if (lstat.isSymbolicLink()) continue;
            if (lstat.isDirectory()) {
                stack.push(fullPath);
            } else if (lstat.isFile()) {
                if (entry.name.endsWith('.scene')) scenes.push(fullPath);
                else if (entry.name.endsWith('.ts.meta')) scriptMetaPaths.push(fullPath);
            }
        }
    }

    scenes.sort(compare);
    scriptMetaPaths.sort(compare);
    return { scenes, scriptMetaPaths };
}

function buildScriptMap(project, scriptMetaPaths, warnings) {
    const typeToScript = new Map();
    const scripts = [];

    for (const metaPath of scriptMetaPaths) {
        const scriptPath = metaPath.slice(0, -5);
        const relScript = toPosix(path.relative(project, scriptPath));
        let scriptStat;
        try {
            scriptStat = lstatSync(scriptPath);
        } catch {
            warnings.push(`孤儿脚本 meta（缺少对应脚本）：${toPosix(path.relative(project, metaPath))}`);
            continue;
        }
        if (scriptStat.isSymbolicLink() || !scriptStat.isFile()) continue;

        let parsed;
        try {
            parsed = readJsonFile(metaPath);
        } catch (error) {
            warnings.push(`脚本 meta 解析失败 ${toPosix(path.relative(project, metaPath))}：${error.message}`);
            continue;
        }
        if (parsed.lfs) {
            warnings.push(`跳过 LFS 指针脚本 meta：${toPosix(path.relative(project, metaPath))}`);
            continue;
        }
        const meta = parsed.data;
        if (meta?.importer !== 'typescript') continue;

        let ids;
        try {
            ids = componentIds(meta.uuid);
        } catch (error) {
            warnings.push(`脚本 meta UUID 异常 ${toPosix(path.relative(project, metaPath))}：${error.message}`);
            continue;
        }

        scripts.push({ path: relScript, uuid: meta.uuid, typeIds: ids });
        for (const id of ids) {
            if (typeToScript.has(id)) {
                warnings.push(`UUID 映射冲突：${id} 同时指向 ${typeToScript.get(id)} 与 ${relScript}`);
                continue;
            }
            typeToScript.set(id, relScript);
        }
    }

    return { typeToScript, scripts };
}

function analyzeScene(project, scenePath, typeToScript, warnings) {
    const relScene = toPosix(path.relative(project, scenePath));
    let parsed;
    try {
        parsed = readJsonFile(scenePath);
    } catch (error) {
        return { path: relScene, autoReleaseAssets: null, error: `场景 JSON 解析失败：${error.message}`, components: [] };
    }
    if (parsed.lfs) {
        warnings.push(`跳过 LFS 指针场景：${relScene}`);
        return { path: relScene, autoReleaseAssets: null, skipped: 'lfs', components: [] };
    }
    const rows = parsed.data;
    if (!Array.isArray(rows) || rows[0]?.__type__ !== 'cc.SceneAsset') {
        return { path: relScene, autoReleaseAssets: null, error: '不是有效的 cc.SceneAsset 序列化数组', components: [] };
    }

    function resolveIndex(ref) {
        const idx = ref?.__id__;
        if (!Number.isInteger(idx) || idx < 0 || idx >= rows.length) {
            throw new RangeError(`局部对象引用 ${JSON.stringify(idx)} 超出范围 [0, ${rows.length - 1}]`);
        }
        return idx;
    }

    let rootIndex;
    try {
        rootIndex = resolveIndex(rows[0].scene);
    } catch (error) {
        return { path: relScene, autoReleaseAssets: null, error: error.message, components: [] };
    }

    const sceneNode = rows[rootIndex];
    if (sceneNode?.__type__ !== 'cc.Scene') {
        return { path: relScene, autoReleaseAssets: null, error: '根节点类型不是 cc.Scene', components: [] };
    }

    const autoReleaseAssets = typeof sceneNode.autoReleaseAssets === 'boolean' ? sceneNode.autoReleaseAssets : null;
    const components = [];
    const visited = new Set();
    const stack = [[rootIndex, '', true]];

    while (stack.length) {
        const [slot, parentPath, parentActive] = stack.pop();
        if (visited.has(slot)) {
            warnings.push(`场景 ${relScene} 检测到节点循环引用 __id__=${slot}`);
            continue;
        }
        visited.add(slot);

        const node = rows[slot];
        if (!node || typeof node !== 'object') continue;
        const nodeName = typeof node._name === 'string' ? node._name : `<未命名:${slot}>`;
        const nodePath = slot === rootIndex ? nodeName : (parentPath ? `${parentPath}/${nodeName}` : nodeName);
        const nodeActive = node._active !== false;
        const activeInHierarchy = parentActive && nodeActive;

        for (const compRef of Array.isArray(node._components) ? node._components : []) {
            let compIdx;
            try {
                compIdx = resolveIndex(compRef);
            } catch (error) {
                warnings.push(`场景 ${relScene} 节点 ${nodePath} 组件引用异常：${error.message}`);
                continue;
            }
            const comp = rows[compIdx];
            if (!comp || typeof comp !== 'object') continue;
            const scriptPath = typeToScript.get(comp.__type__);
            if (!scriptPath) continue;
            const componentEnabled = comp._enabled !== false;
            components.push({
                nodePath,
                scriptPath,
                typeId: comp.__type__,
                nodeActive,
                activeInHierarchy,
                enabled: componentEnabled,
                effectiveActive: activeInHierarchy && componentEnabled,
            });
        }

        const childrenRefs = Array.isArray(node._children) ? [...node._children].reverse() : [];
        for (const childRef of childrenRefs) {
            try {
                const childIdx = resolveIndex(childRef);
                stack.push([childIdx, nodePath, activeInHierarchy]);
            } catch (error) {
                warnings.push(`场景 ${relScene} 节点 ${nodePath} 子节点引用异常：${error.message}`);
            }
        }
    }

    return { path: relScene, autoReleaseAssets, components };
}

function analyzeProject(project) {
    const assetsDir = path.join(project, 'assets');
    let info;
    try {
        info = statSync(assetsDir);
    } catch {
        throw new Error(`未找到 assets 目录：${assetsDir}`);
    }
    if (!info.isDirectory()) throw new Error(`assets 不是目录：${assetsDir}`);

    const warnings = [];
    const { scenes: scenePaths, scriptMetaPaths } = collectAssets(project, assetsDir, warnings);
    const { typeToScript, scripts } = buildScriptMap(project, scriptMetaPaths, warnings);
    const scenes = scenePaths.map(scenePath => analyzeScene(project, scenePath, typeToScript, warnings));

    return {
        project,
        sceneCount: scenes.length,
        scriptCount: scripts.length,
        scenes,
        warnings,
    };
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3.8/scripts/scene-hint.cjs [--project <dir>] [--json] [--help]');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>  Cocos Creator 3.8.8 工程根目录（默认当前目录）');
    console.log('  --json           以 JSON 格式输出全部场景与脚本挂载信息');
    console.log('  -h, --help       显示帮助信息');
    console.log('');
    console.log('退出码: 0 成功 | 2 参数或路径错误');
}

function main(args = process.argv.slice(2)) {
    const { values } = parseArgs({
        args,
        options: {
            project: { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) {
        printHelp();
        return 0;
    }

    const project = path.resolve(values.project ?? '.');
    const report = analyzeProject(project);

    if (values.json) {
        console.log(JSON.stringify(report, null, 2));
        return 0;
    }

    console.log(`工程: ${report.project}`);
    console.log(`共扫描 ${report.sceneCount} 个场景、${report.scriptCount} 个 TypeScript 脚本`);
    for (const scene of report.scenes) {
        const autoRelease = scene.autoReleaseAssets === null ? '未知' : String(scene.autoReleaseAssets);
        console.log(`\n场景: ${scene.path}  (autoReleaseAssets=${autoRelease})`);
        if (scene.error) {
            console.log(`  [错误] ${scene.error}`);
            continue;
        }
        if (scene.skipped) {
            console.log(`  [跳过] ${scene.skipped}`);
            continue;
        }
        if (!scene.components.length) {
            console.log('  （未挂载工程内 TypeScript 脚本组件）');
            continue;
        }
        for (const comp of scene.components) {
            const state = comp.effectiveActive
                ? '启用'
                : (!comp.activeInHierarchy ? '节点未激活' : '组件已禁用');
            console.log(`  - [${state}] 节点: ${comp.nodePath}  ->  ${comp.scriptPath}`);
        }
    }
    for (const warning of report.warnings) {
        console.log(`提示: ${warning}`);
    }
    return 0;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`场景分析失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { analyzeProject, componentIds, main };

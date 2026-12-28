#!/usr/bin/env node
'use strict';

const { readFileSync, readdirSync, realpathSync, statSync } = require('node:fs');
const { homedir } = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');

const ROUTES = {
    api: '在脚本中从 "cc" 或 "cc/env" 导入，核对 temp/declarations/*.d.ts 与 tsconfig 签名，并在编辑器/目标平台验证最小行为。',
    config: '打开 settings/v2/packages/*.json 核对配置项（如 general.designResolution 应为 1280×720 横屏，禁止 SHOW_ALL 黑边）。',
    feature: '核对引擎 cc.config.json 的 modules / dependentModules 与项目引擎模块裁剪设置。',
    source: '打开匹配行检查实现与调用方，核对是否符合 Cocos Creator 3.8.8 官方 API 规范。',
};

const TOPICS = {
    分屏: ['Camera', 'rect', 'Viewport', 'view', 'Rect', 'split'],
    相机: ['Camera', 'screenPointToRay', 'convertToUINode', 'fovAxis', 'orthoHeight', 'clearFlags', 'visibility'],
    常驻节点: ['addPersistRootNode', 'removePersistRootNode', 'isPersistRootNode', 'director'],
    过场: ['addPersistRootNode', 'preloadScene', 'loadScene', 'runScene', 'EVENT_AFTER_SCENE_LAUNCH', 'BlockInputEvents'],
    预加载: ['preloadScene', 'preload', 'preloadDir', 'loadBundle', 'assetManager'],
    bundle: ['AssetManager', 'Bundle', 'loadBundle', 'removeBundle', 'releaseAll', 'assetManager'],
    资源包: ['AssetManager', 'Bundle', 'loadBundle', 'removeBundle', 'releaseAll', 'assetManager'],
    widget: ['Widget', 'AlignMode', 'updateAlignment'],
    适配: ['designResolution', 'ResolutionPolicy', 'Widget', 'SafeArea', 'FIXED_HEIGHT', 'FIXED_WIDTH', 'window-resize', 'canvas-resize'],
    安全区: ['SafeArea', 'getSafeAreaRect', 'SAFE_AREA'],
    对象池: ['NodePool', 'poolHandlerComp', 'reuse', 'unuse', 'put', 'get'],
    预制体: ['Prefab', 'instantiate'],
    场景: ['Scene', 'SceneAsset', 'director', 'loadScene', 'runScene', 'preloadScene', 'autoReleaseAssets'],
    节点: ['Node', 'UITransform', 'UIOpacity', 'setPosition', 'setSiblingIndex', 'isValid'],
    组件: ['Component', 'addComponent', 'getComponent', 'onLoad', 'onEnable', 'start', 'lateUpdate'],
    动画: ['Animation', 'SkeletalAnimation', 'AnimationClip', 'AnimationState'],
    物理: ['PhysicsSystem', 'PhysicsSystem2D', 'RigidBody', 'RigidBody2D'],
    碰撞: ['Collider', 'Collider2D', 'Contact2DType', 'BoxCollider', 'BoxCollider2D'],
    材质: ['Material', 'MaterialInstance', 'getMaterialInstance', 'setProperty'],
    着色器: ['EffectAsset', 'Pass', 'Shader'],
    shader: ['EffectAsset', 'Pass', 'Shader'],
    音频: ['AudioSource', 'AudioClip'],
    输入: ['Input', 'input', 'EventKeyboard', 'EventTouch', 'EventMouse', 'KeyCode'],
    手柄: ['EventGamepad', 'GAMEPAD_INPUT', 'GAMEPAD_CHANGE', 'deviceId', 'Gamepad'],
    补间: ['Tween', 'tween', 'stopAllByTarget'],
    文本: ['Label', 'RichText', 'enableOutline', 'enableShadow'],
    描边: ['enableOutline', 'outlineColor', 'outlineWidth', 'Label'],
    阴影: ['enableShadow', 'shadowColor', 'shadowOffset', 'shadowBlur', 'Label'],
    性能: ['profiler', 'Profiler', 'showStats', 'hideStats', 'BATCHER2D_MEM_INCREMENT'],
    spine: ['sp', 'Skeleton', 'AnimationCacheMode', 'setSkin', 'setSlotsToSetupPose', 'setAnimation'],
};

const ID = '[A-Za-z_$][\\w$]*';
const IDENTIFIER = new RegExp(`^${ID}$`);
const MODULE = /^(?:export\s+)?declare\s+(?:module\s+["']([^"']+)["']|namespace\s+([\w$]+))\s*\{/;
const DECL = new RegExp(`^(?:(export)\\s+)?(?:declare\\s+)?(?:abstract\\s+)?(const enum|namespace|class|interface|enum|type|function|const|let|var|import)\\s+(${ID})\\b`);
const MEMBER = new RegExp(`^(?:(?:public|protected|static|abstract|readonly|override|get|set)\\s+)*(${ID})\\s*\\??\\s*(?=[:(<])`);
const ENUM_MEMBER = new RegExp(`^(${ID})\\s*(?:[=,]|$)`);
const COMPONENT_LIFECYCLE = new Set(['onLoad', 'start', 'onEnable', 'onDisable', 'update', 'lateUpdate', 'onDestroy']);
const REFERENCE = /^\s*\/\/\/\s*<reference\s+path=["']([^"']+\.d\.ts)["']/gm;
const SOURCE_SUFFIXES = new Set(['.ts', '.tsx', '.js', '.cjs', '.mjs', '.effect', '.chunk', '.json']);
const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'temp', '__tests__', 'tests']);

const compare = (left, right) => Number(left > right) - Number(left < right);

function statIfPresent(filename) {
    try {
        return statSync(filename);
    } catch (error) {
        if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return undefined;
        throw error;
    }
}

const isDirectory = filename => Boolean(statIfPresent(filename)?.isDirectory());
const isFile = filename => Boolean(statIfPresent(filename)?.isFile());

function realPath(filename) {
    return realpathSync(filename);
}

function readText(filename) {
    return readFileSync(filename, 'utf8').replace(/^\uFEFF/, '');
}

function children(directory) {
    if (!isDirectory(directory)) return [];
    return readdirSync(directory).sort(compare).map(name => path.join(directory, name));
}

function* walkFiles(directory, skip = IGNORE_DIRS) {
    if (!isDirectory(directory)) return;
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name));
    for (const item of entries) {
        if (item.name.startsWith('.')) continue;
        const filename = path.join(directory, item.name);
        if (item.isDirectory()) {
            if (!skip.has(item.name)) yield* walkFiles(filename, skip);
        } else if (item.isFile()) {
            yield filename;
        }
    }
}

function makeEntry(kind, name, filename, line, detail, origin) {
    return { kind, name, path: filename, line, detail, origin };
}

function* codeLines(content) {
    let inBlockComment = false;
    const lines = content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
        let line = lines[index];
        if (inBlockComment) {
            const end = line.indexOf('*/');
            if (end === -1) continue;
            line = line.slice(end + 2);
            inBlockComment = false;
        }
        while (line.trimStart().startsWith('/*')) {
            const start = line.indexOf('/*');
            const end = line.indexOf('*/', start + 2);
            if (end === -1) {
                inBlockComment = true;
                line = '';
                break;
            }
            line = line.slice(0, start) + line.slice(end + 2);
        }
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('//')) {
            const pieces = line.split('\t');
            let expanded = pieces.shift();
            for (const piece of pieces) expanded += ' '.repeat(4 - (expanded.length % 4)) + piece;
            yield [index + 1, expanded];
        }
    }
}

function* parseDeclarations(filename, content, origin) {
    const parents = [];
    for (const [lineNo, line] of codeLines(content)) {
        const trimmed = line.trim();
        const indent = line.length - line.trimStart().length;
        while (parents.length && indent <= parents.at(-1).indent) parents.pop();

        const ambient = MODULE.exec(trimmed);
        if (ambient) {
            const name = ambient[1] || ambient[2];
            parents.push({ indent, owner: name, container: 'ambient' });
            yield makeEntry('api', name, filename, lineNo, trimmed.slice(0, 220), origin);
            continue;
        }

        const parent = parents.at(-1);
        if (!parent) {
            // 兼容顶层无包裹 declare/export 声明（例如独立 .d.ts 文件）。
            const topDecl = DECL.exec(trimmed);
            if (topDecl) {
                const [, , category, name] = topDecl;
                if (name !== '__private' && category !== 'import') {
                    yield makeEntry('api', name, filename, lineNo, trimmed.slice(0, 220), origin);
                    if (trimmed.endsWith('{') && category !== 'function') {
                        parents.push({ indent, owner: name, container: category, hidden: false });
                    }
                }
            }
            continue;
        }

        if (parent.hidden || (parent.child !== undefined && indent !== parent.child)) continue;
        parent.child ??= indent;
        const { owner, container } = parent;
        let category;
        let name;
        if (container === 'ambient' || container === 'namespace') {
            const decl = DECL.exec(trimmed);
            if (!decl) {
                const aliases = /^export\s*\{([^}]+)\}/.exec(trimmed);
                for (const part of aliases?.[1].split(',') || []) {
                    const pair = part.trim().split(/\s+as\s+/);
                    if (pair.length >= 1 && pair.every(v => IDENTIFIER.test(v))) {
                        yield makeEntry('api', `${owner}.${pair.at(-1)}`, filename, lineNo, `export ${part.trim()}`, origin);
                    }
                }
                continue;
            }
            [, , category, name] = decl;
            if (category === 'import') continue;
        } else if (container === 'const enum' || container === 'enum') {
            const member = ENUM_MEMBER.exec(trimmed);
            if (!member) continue;
            category = 'member';
            name = member[1];
        } else {
            const member = MEMBER.exec(trimmed);
            if (!member) continue;
            category = 'member';
            name = member[1];
            if (trimmed.startsWith('protected ') && (owner !== 'cc.Component' || !COMPONENT_LIFECYCLE.has(name))) continue;
        }

        const qualified = `${owner}.${name}`;
        if (name !== '__private') yield makeEntry('api', qualified, filename, lineNo, trimmed.slice(0, 220), origin);
        if (trimmed.endsWith('{') && category !== 'function') {
            parents.push({ indent, owner: qualified, container: category, hidden: name === '__private' });
        }
    }
}

function lineContaining(content, pattern) {
    const idx = content.split(/\r?\n/).findIndex(line => pattern.test(line));
    return idx >= 0 ? idx + 1 : 1;
}

function quotedKey(name) {
    return new RegExp('^\\s*' + JSON.stringify(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:');
}

function flattenConfig(filename, origin, warnings) {
    const rows = [];
    let content;
    try {
        content = readText(filename);
    } catch (error) {
        warnings.push(`配置读取失败 ${filename}：${error.message}`);
        return rows;
    }
    let data;
    try {
        data = JSON.parse(content);
    } catch (error) {
        warnings.push(`配置 JSON 解析失败 ${filename}：${error.message}`);
        return rows;
    }
    const baseName = path.basename(filename, '.json');
    function visit(value, keyPath, lastKey) {
        if (value === null || typeof value !== 'object') {
            const detail = `${keyPath} = ${JSON.stringify(value)}`;
            const line = lastKey ? lineContaining(content, quotedKey(lastKey)) : 1;
            rows.push(makeEntry('config', keyPath, filename, line, detail.slice(0, 220), origin));
            return;
        }
        if (Array.isArray(value)) {
            const summary = JSON.stringify(value);
            const line = lastKey ? lineContaining(content, quotedKey(lastKey)) : 1;
            rows.push(makeEntry('config', keyPath, filename, line, `${keyPath} = ${summary}`.slice(0, 220), origin));
            return;
        }
        for (const [k, v] of Object.entries(value)) {
            const nextPath = `${keyPath}.${k}`;
            const line = lineContaining(content, quotedKey(k));
            if (v && typeof v === 'object' && !Array.isArray(v)) {
                rows.push(makeEntry('config', nextPath, filename, line, JSON.stringify(v).slice(0, 220), origin));
                visit(v, nextPath, k);
            } else {
                visit(v, nextPath, k);
            }
        }
    }
    visit(data, baseName, '');
    return rows;
}

function buildIndex(project, engine, warnings) {
    const rows = [];
    const seenDeclarations = new Set();

    function readDeclaration(filename, origin) {
        let resolved;
        try {
            resolved = realPath(filename);
        } catch {
            warnings.push(`声明引用缺失：${filename}`);
            return;
        }
        if (seenDeclarations.has(resolved)) return;
        seenDeclarations.add(resolved);
        if (!isFile(resolved)) {
            warnings.push(`声明引用不是文件：${resolved}`);
            return;
        }
        let content;
        try {
            content = readText(resolved);
        } catch (error) {
            warnings.push(`声明读取失败 ${resolved}：${error.message}`);
            return;
        }
        for (const match of content.matchAll(REFERENCE)) {
            const target = path.resolve(path.dirname(resolved), match[1]);
            readDeclaration(target, origin);
        }
        for (const row of parseDeclarations(resolved, content, origin)) rows.push(row);
    }

    if (project) {
        const projectDeclDir = path.join(project, 'temp', 'declarations');
        const declared = children(projectDeclDir).filter(file => file.endsWith('.d.ts'));
        if (!declared.length) {
            warnings.push(engine
                ? `工程尚无 temp/declarations/*.d.ts，已回退索引引擎声明：${path.join(engine, 'bin', '.declarations')}`
                : '工程尚无 temp/declarations/*.d.ts；请先在 Cocos Creator 3.8.8 编辑器打开一次工程，或传入 --engine <引擎目录>。');
        }
        for (const file of declared) readDeclaration(file, 'project');

        const settingsDir = path.join(project, 'settings', 'v2', 'packages');
        const configs = children(settingsDir).filter(file => file.endsWith('.json'));
        for (const file of configs) rows.push(...flattenConfig(file, 'project', warnings));
    }

    if (engine) {
        const engineConfig = path.join(engine, 'cc.config.json');
        if (isFile(engineConfig)) {
            try {
                const content = readText(engineConfig);
                const parsed = JSON.parse(content);
                for (const [name, info] of Object.entries(parsed.features || {})) {
                    const parts = ['modules', 'dependentModules']
                        .filter(key => Array.isArray(info?.[key]) && info[key].length)
                        .map(key => `${key}=${info[key].join(',')}`);
                    rows.push(makeEntry('feature', name, engineConfig, lineContaining(content, quotedKey(name)), parts.join(' ') || 'engine feature', 'engine'));
                }
            } catch (error) {
                warnings.push(`引擎 cc.config.json 读取失败：${error.message}`);
            }
        } else {
            warnings.push(`引擎目录缺少 cc.config.json：${engineConfig}`);
        }

        const engineDeclDir = path.join(engine, 'bin', '.declarations');
        const engineDecls = children(engineDeclDir).filter(file => file.endsWith('.d.ts'));
        if (!engineDecls.length) warnings.push(`引擎目录缺少 bin/.declarations/*.d.ts：${engineDeclDir}`);
        for (const file of engineDecls) readDeclaration(file, 'engine');
    }

    return rows;
}

function searchSources(query, project, engine) {
    const roots = [];
    if (project && isDirectory(path.join(project, 'assets'))) {
        roots.push({ dir: path.join(project, 'assets'), origin: 'project' });
    }
    if (engine && isDirectory(path.join(engine, 'cocos'))) {
        roots.push({ dir: path.join(engine, 'cocos'), origin: 'engine' });
    }
    const lowerQuery = query.toLowerCase();
    const hits = [];
    for (const { dir, origin } of roots) {
        for (const filename of walkFiles(dir)) {
            if (!SOURCE_SUFFIXES.has(path.extname(filename).toLowerCase())) continue;
            let content;
            try {
                content = readText(filename);
            } catch {
                continue;
            }
            const lines = content.split(/\r?\n/);
            const idx = lines.findIndex(line => line.toLowerCase().includes(lowerQuery));
            if (idx >= 0) {
                hits.push(makeEntry('source', path.basename(filename), filename, idx + 1, lines[idx].trim().slice(0, 220), origin));
            }
        }
    }
    return hits.sort((a, b) => compare(a.path, b.path) || compare(a.line, b.line));
}

function rankRow(row, term) {
    const name = row.name.toLowerCase();
    const query = term.toLowerCase();
    if (name === query) return 0;
    if (name.endsWith(`.${query}`) || name.endsWith(`/${query}`)) return 1;
    const leaf = name.split(/[./]/).at(-1) || name;
    if (leaf.startsWith(query)) return 2;
    if (name.includes(query)) return 3;
    if (row.detail && row.detail.toLowerCase().includes(query)) return 4;
    return Infinity;
}

function compareEntries(a, b) {
    return compare(a.kind, b.kind)
        || compare(a.name, b.name)
        || compare(a.path, b.path)
        || compare(a.line, b.line)
        || compare(a.origin, b.origin);
}

function expandHome(inputPath) {
    if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
        return path.join(homedir(), inputPath.slice(2));
    }
    return inputPath;
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3.8/scripts/capabilities.cjs [查询词] [--project <dir>] [--engine <dir>] [--kind api|config|feature|source|all] [--exact] [--limit <n>] [--json] [--help]');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>  Cocos Creator 3.8.8 工程根目录（默认当前目录）');
    console.log('  --engine <dir>   可选引擎安装目录（索引 cc.config.json、bin/.declarations/ 与 cocos/）');
    console.log('  --kind <type>    索引类型：api | config | feature | source | all（默认 all）');
    console.log('  --exact          仅匹配完整名称或末段符号名（禁用中文别名扩展）');
    console.log('  --limit <n>      最大显示条数（默认 30）');
    console.log('  --json           以 JSON 格式输出');
    console.log('  -h, --help       显示帮助信息');
    console.log('');
    console.log(`支持中文主题别名: ${Object.keys(TOPICS).filter(k => /[\u4e00-\u9fff]/.test(k)).join('、')}`);
    console.log('退出码: 0 命中或统计 | 1 未命中 | 2 参数或路径错误');
}

function main(argv = process.argv.slice(2)) {
    const { values, positionals } = parseArgs({
        args: argv,
        options: {
            project: { type: 'string' },
            engine: { type: 'string' },
            kind: { type: 'string' },
            limit: { type: 'string' },
            exact: { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        allowPositionals: true,
        strict: true,
    });

    if (values.help) {
        printHelp();
        return 0;
    }

    if (positionals.length > 1) throw new Error('只接受一个查询词参数');
    const limit = Number(values.limit ?? 30);
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('--limit 必须是正整数');

    const kind = values.kind ?? 'all';
    if (kind !== 'all' && !Object.hasOwn(ROUTES, kind)) {
        throw new Error(`无效的 --kind：${kind}（可选：all, ${Object.keys(ROUTES).join(', ')}）`);
    }

    let engine;
    if (values.engine) {
        const resolved = realPath(expandHome(values.engine));
        if (!isDirectory(resolved)) throw new Error(`--engine 不是有效目录：${resolved}`);
        engine = resolved;
    }

    let project;
    if (values.project || !engine) {
        const candidate = values.project ?? '.';
        const resolved = realPath(expandHome(candidate));
        if (!isDirectory(resolved)) throw new Error(`--project 不是有效目录：${resolved}`);
        project = resolved;
    }

    const query = (positionals[0] ?? '').trim();
    if (!query && kind === 'source') throw new Error('--kind source 需要提供查询词');
    if (values.exact && (!query || kind === 'source')) throw new Error('--exact 需要配合索引查询词使用（非 source 模式）');

    const warnings = [];
    const index = kind === 'source' ? [] : buildIndex(project, engine, warnings);
    const counts = {};
    for (const row of index) counts[row.kind] = (counts[row.kind] || 0) + 1;

    let selected = index.filter(row => kind === 'all' || row.kind === kind);
    if (query) {
        const lowerTopic = query.toLowerCase();
        const terms = [query, ...(!values.exact && Object.hasOwn(TOPICS, lowerTopic) ? TOPICS[lowerTopic] : [])];
        const ranked = [];
        for (const row of selected) {
            const scores = terms.map(term => rankRow(row, term));
            const score = Math.min(...scores);
            if (!Number.isFinite(score)) continue;
            if (values.exact && score > 1) continue;
            ranked.push({ score, termIdx: scores.indexOf(score), row });
        }
        selected = ranked
            .sort((a, b) => compare(a.score, b.score)
                || compare(a.termIdx, b.termIdx)
                || compare(a.row.origin !== 'project', b.row.origin !== 'project')
                || compare(a.row.name.length, b.row.name.length)
                || compareEntries(a.row, b.row))
            .map(item => item.row);

        if (kind === 'source' || (kind === 'all' && !selected.length && !values.exact)) {
            const hits = searchSources(query, project, engine);
            if (hits.length) selected = hits;
            else if (kind === 'all' && Object.hasOwn(TOPICS, lowerTopic)) {
                for (const alias of TOPICS[lowerTopic]) {
                    const aliasHits = searchSources(alias, project, engine);
                    if (aliasHits.length) selected.push(...aliasHits);
                }
            }
        }
    } else if (kind === 'all') {
        selected = selected.filter(row => row.kind === 'config' || row.kind === 'feature');
    }

    if (query && !selected.length) {
        warnings.push('未找到匹配项；请核对拼写、确认已打开过编辑器生成 temp/declarations/*.d.ts，或传入 --engine <引擎目录> / 使用 --kind source。');
    }

    const results = selected.slice(0, limit);
    const verify = Object.fromEntries([...new Set(results.map(item => item.kind))].map(k => [k, ROUTES[k]]));
    const sortedCounts = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => compare(a, b)));
    const roots = {};
    if (project) roots.project = project;
    if (engine) roots.engine = engine;

    if (values.json) {
        console.log(JSON.stringify({
            roots,
            query: query || null,
            kind,
            counts: sortedCounts,
            match_count: selected.length,
            results,
            verify,
            warnings,
        }, null, 2));
    } else {
        if (!query) {
            const summary = Object.entries(sortedCounts).map(([k, v]) => `${k}=${v}`).join('  ') || '空';
            console.log(`索引统计: ${summary}`);
        }
        console.log(`命中 ${selected.length} 条，显示 ${results.length} 条`);
        for (const item of results) {
            console.log(`[${item.kind}/${item.origin}] ${item.name}  ${item.path}${item.line ? `:${item.line}` : ''}`);
            console.log(`  ${item.detail}`);
        }
        for (const [k, direction] of Object.entries(verify)) {
            console.log(`[核对 ${k}] ${direction}`);
        }
        for (const warning of warnings) console.log(`提示: ${warning}`);
    }

    return selected.length || !query ? 0 : 1;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`检索失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { main, TOPICS };

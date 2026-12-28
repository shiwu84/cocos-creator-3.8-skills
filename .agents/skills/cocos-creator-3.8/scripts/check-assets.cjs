#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { lstatSync, readFileSync, readdirSync, statSync } = require('node:fs');
const { extname, join, posix, relative, resolve, sep } = require('node:path');
const { parseArgs } = require('node:util');

// 覆盖 Cocos Creator 3.8.8 常见导入资源后缀及 Spine 配套图集，不使用通配符 '*'。
const PAIRED_EXTS = new Set([
    '.scene', '.fire', '.prefab', '.terrain', '.tmx', '.bin',
    '.ts', '.tsx', '.js', '.cjs', '.mjs', '.json', '.txt', '.html', '.htm', '.xml', '.css', '.less', '.scss',
    '.stylus', '.yaml', '.ini', '.csv', '.proto', '.md', '.markdown',
    '.effect', '.chunk', '.mtl', '.pmtl', '.material', '.rpp', '.stg', '.flow',
    '.jpg', '.png', '.jpeg', '.webp', '.tga', '.hdr', '.bmp', '.psd', '.tif', '.tiff', '.exr', '.znt',
    '.texture', '.cubemap', '.rt', '.plist', '.pac', '.labelatlas', '.ttf', '.fnt',
    '.fbx', '.gltf', '.glb', '.mesh', '.skeleton', '.animation', '.anim', '.animgraph', '.animgraphvari',
    '.animask', '.skel', '.atlas', '.dbbin', '.mp3', '.wav', '.ogg', '.aac', '.pcm', '.m4a', '.mp4',
]);
const SCENE_OR_PREFAB = /\.(?:scene|fire|prefab)$/i;
const LFS_HEADER = Buffer.from('version https://git-lfs.github.com/spec/v1\n');
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

function git(project, ...args) {
    return execFileSync('git', ['-C', project, ...args], {
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
    });
}

function gitPaths(project, ...args) {
    return new Set(git(project, ...args).toString('utf8').split('\0').filter(Boolean));
}

function toPosix(filePath) {
    return filePath.split(sep).join('/');
}

function isLfsPointer(buffer) {
    return buffer.subarray(0, LFS_HEADER.length).equals(LFS_HEADER);
}

function checkReferences(items) {
    const pending = [...items];
    while (pending.length) {
        const value = pending.pop();
        if (!value || typeof value !== 'object') continue;
        if (!Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, '__id__')) {
            if (!Number.isInteger(value.__id__) || value.__id__ < 0 || value.__id__ >= items.length) {
                throw new Error(`局部对象引用 ${JSON.stringify(value.__id__)} 超出序列化对象表范围 [0, ${items.length - 1}]，请在编辑器重新导入并检查引用`);
            }
        } else {
            for (const child of Object.values(value)) pending.push(child);
        }
    }
}

function parseJsonStrict(raw) {
    return JSON.parse(UTF8_DECODER.decode(raw).replace(/^\uFEFF/, ''));
}

function validateMetaObject(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.uuid !== 'string' || !data.uuid.trim()) {
        throw new Error('缺少非空 uuid，请用 Cocos Creator 编辑器重新导入检查 meta');
    }
}

// Git 只追踪文件不追踪空目录，从暂存文件路径逐级反推目录集合。
function inferDirectories(files) {
    const result = new Set();
    for (const file of files) {
        let dir = posix.dirname(file);
        while (dir !== 'assets' && dir !== '.' && !result.has(dir)) {
            result.add(dir);
            dir = posix.dirname(dir);
        }
    }
    return result;
}

function checkStaged(project) {
    const changed = gitPaths(project, 'diff', '--cached', '--relative', '--no-renames', '--name-only', '-z', '--', 'assets');
    const tracked = gitPaths(project, 'ls-files', '--cached', '-z', '--', 'assets');
    const stagedDirs = inferDirectories(tracked);
    const inspect = new Set(changed);
    for (const dir of inferDirectories(changed)) {
        // 移走目录最后一个子文件时，未修改的 Bundle sidecar meta 可能遗留为孤儿。
        const sidecar = `${dir}.meta`;
        if (!stagedDirs.has(dir) && tracked.has(sidecar)) inspect.add(sidecar);
    }

    const issues = new Set();
    for (const relPath of [...inspect].sort()) {
        const isMeta = relPath.endsWith('.meta');
        const asset = isMeta ? relPath.slice(0, -5) : relPath;
        const isDir = stagedDirs.has(asset);
        const isStaged = tracked.has(relPath);
        const shouldValidate = isStaged && changed.has(relPath);

        if (!isDir && changed.has(relPath) && PAIRED_EXTS.has(extname(asset).toLowerCase())
            && tracked.has(asset) !== tracked.has(`${asset}.meta`)) {
            issues.add(`${asset} 与其 .meta 未成对进入暂存区；请先在编辑器完成导入或同步移动/删除`);
        }

        // 仅已删除 sidecar 但仍有存活子文件时需要读取 HEAD 旧 blob 核对是否为 Bundle。
        if (!isStaged && !(isMeta && isDir)) continue;
        if (!isMeta && !SCENE_OR_PREFAB.test(relPath)) continue;

        const raw = git(project, 'cat-file', 'blob', `${isStaged ? '' : 'HEAD'}:./${relPath}`);
        if (isLfsPointer(raw)) {
            console.log(`跳过 LFS 指针内容：${relPath}`);
            continue;
        }
        try {
            const data = parseJsonStrict(raw);
            if (isMeta) {
                if (data?.userData?.isBundle && !tracked.has(asset) && isDir !== isStaged) {
                    issues.add(`Asset Bundle 目录 ${asset} 与 ${relPath} 未成对进入暂存区，请同步移动或删除`);
                }
                if (shouldValidate) validateMetaObject(data);
            } else if (Array.isArray(data)) {
                checkReferences(data);
            }
        } catch (error) {
            if (shouldValidate) issues.add(`${relPath}：${error.message}`);
        }
    }

    for (const issue of issues) console.error(issue);
    console.log(`已检查 assets/ 下 ${changed.size} 个暂存路径，发现 ${issues.size} 个问题`);
    return issues.size ? 1 : 0;
}

function walkAssets(project, assetsDir) {
    const fileSet = new Set();
    const dirSet = new Set();
    const stack = [assetsDir];
    while (stack.length) {
        const current = stack.pop();
        for (const entry of readdirSync(current, { withFileTypes: true })) {
            if (entry.name.startsWith('.')) continue;
            const fullPath = join(current, entry.name);
            const relPath = toPosix(relative(project, fullPath));
            const lstat = lstatSync(fullPath);
            if (lstat.isSymbolicLink()) continue;
            if (lstat.isDirectory()) {
                dirSet.add(relPath);
                stack.push(fullPath);
            } else if (lstat.isFile()) {
                fileSet.add(relPath);
            }
        }
    }
    return { fileSet, dirSet };
}

function checkAll(project) {
    const assetsDir = join(project, 'assets');
    let assetsInfo;
    try {
        assetsInfo = statSync(assetsDir);
    } catch {
        throw new Error(`未找到 assets 目录：${assetsDir}`);
    }
    if (!assetsInfo.isDirectory()) throw new Error(`assets 不是目录：${assetsDir}`);

    const { fileSet, dirSet } = walkAssets(project, assetsDir);
    const issues = new Set();

    for (const relPath of [...fileSet].sort()) {
        const isMeta = relPath.endsWith('.meta');
        const asset = isMeta ? relPath.slice(0, -5) : relPath;
        const assetExists = fileSet.has(asset) || dirSet.has(asset);

        if (!isMeta && PAIRED_EXTS.has(extname(relPath).toLowerCase()) && !fileSet.has(`${relPath}.meta`)) {
            issues.add(`${relPath} 缺少配对的 ${relPath}.meta；请在编辑器重新导入`);
        }

        if (isMeta && !assetExists) {
            issues.add(`${relPath} 为孤儿 meta（对应资源或目录 ${asset} 不存在）`);
        }

        if (!isMeta && !SCENE_OR_PREFAB.test(relPath)) continue;

        const raw = readFileSync(join(project, relPath));
        if (isLfsPointer(raw)) {
            console.log(`跳过 LFS 指针内容：${relPath}`);
            continue;
        }
        try {
            const data = parseJsonStrict(raw);
            if (isMeta) {
                validateMetaObject(data);
                if (data?.userData?.isBundle && !dirSet.has(asset)) {
                    issues.add(`Asset Bundle ${relPath} 标记了 isBundle=true，但对应目录 ${asset} 不存在或不是目录`);
                }
            } else if (Array.isArray(data)) {
                checkReferences(data);
            }
        } catch (error) {
            issues.add(`${relPath}：${error.message}`);
        }
    }

    for (const relDir of [...dirSet].sort()) {
        const metaPath = `${relDir}.meta`;
        if (!fileSet.has(metaPath)) {
            issues.add(`目录 ${relDir} 缺少配对的 ${metaPath}；请在编辑器刷新资源`);
        }
    }

    for (const issue of issues) console.error(issue);
    console.log(`已全量检查 assets/ 下 ${fileSet.size} 个文件、${dirSet.size} 个目录，发现 ${issues.size} 个问题`);
    return issues.size ? 1 : 0;
}

function check(project, options = {}) {
    return options.all ? checkAll(project) : checkStaged(project);
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3.8/scripts/check-assets.cjs [--project <dir>] [--all] [--help]');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>  Cocos Creator 3.8.8 工程根目录（默认当前目录）');
    console.log('  --all            全量检查工作区 assets/ 目录（不依赖 Git 暂存区）');
    console.log('  -h, --help       显示帮助信息');
    console.log('');
    console.log('退出码: 0 无问题 | 1 发现资源问题 | 2 参数或执行错误');
}

function main(args = process.argv.slice(2)) {
    const { values } = parseArgs({
        args,
        options: {
            project: { type: 'string' },
            all: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) {
        printHelp();
        return 0;
    }
    const project = resolve(values.project ?? '.');
    return check(project, { all: Boolean(values.all) });
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`检查失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { check, checkAll, checkStaged, main };

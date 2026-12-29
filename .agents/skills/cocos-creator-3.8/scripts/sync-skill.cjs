#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');

const SKILL_REL = path.join('.agents', 'skills', 'cocos-creator-3.8');
const LESSONS_REL = '.agents/skills/cocos-creator-3.8/evolution/lessons.jsonl';
const IGNORE_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'Desktop.ini']);
const STATUS_RANK = { open: 1, promoted: 2, archived: 3 };

function toPosix(relPath) {
    return relPath.split(path.sep).join('/');
}

function sha256(buffer) {
    return createHash('sha256').update(buffer).digest('hex');
}

function shouldIgnore(relPosix) {
    const parts = relPosix.split('/');
    if (parts.some((p) => IGNORE_NAMES.has(p))) return true;
    if (relPosix.startsWith('.agents/skills/cocos-creator-3.8/evals/reports/')) return true;
    return false;
}

function collectKitFiles(rootDir) {
    const map = new Map();
    const agentsPath = path.join(rootDir, 'AGENTS.md');
    if (fs.statSync(agentsPath, { throwIfNoEntry: false })?.isFile()) {
        map.set('AGENTS.md', agentsPath);
    }

    const skillDir = path.join(rootDir, SKILL_REL);
    if (fs.statSync(skillDir, { throwIfNoEntry: false })?.isDirectory()) {
        const stack = [skillDir];
        while (stack.length) {
            const dir = stack.pop();
            for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
                if (entry.isSymbolicLink()) continue;
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    stack.push(full);
                } else if (entry.isFile()) {
                    const rel = toPosix(path.relative(rootDir, full));
                    if (!shouldIgnore(rel)) map.set(rel, full);
                }
            }
        }
    }
    return map;
}

function parseJsonl(text) {
    const entries = [];
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        entries.push(JSON.parse(trimmed));
    }
    return entries;
}

function mergeLessons(srcText, dstText) {
    const srcEntries = parseJsonl(srcText);
    const dstEntries = parseJsonl(dstText);
    const merged = new Map();
    const order = [];

    const upsert = (item) => {
        if (!item || typeof item.id !== 'string') return;
        if (!merged.has(item.id)) {
            merged.set(item.id, item);
            order.push(item.id);
            return;
        }
        const prev = merged.get(item.id);
        const prevTime = Date.parse(prev.updatedAt ?? prev.createdAt ?? '') || 0;
        const currTime = Date.parse(item.updatedAt ?? item.createdAt ?? '') || 0;
        if (currTime > prevTime) {
            merged.set(item.id, item);
        } else if (currTime === prevTime) {
            const prevRank = STATUS_RANK[prev.status] ?? 0;
            const currRank = STATUS_RANK[item.status] ?? 0;
            if (currRank > prevRank) merged.set(item.id, item);
        }
    };

    for (const item of dstEntries) upsert(item);
    for (const item of srcEntries) upsert(item);

    const outEntries = order.map((id) => merged.get(id));
    const mergedText = outEntries.length ? `${outEntries.map((e) => JSON.stringify(e)).join('\n')}\n` : '';
    const changed = mergedText !== dstText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    return { mergedText, changed, count: outEntries.length };
}

function computeDiff(projectDir, repoDir) {
    const projFiles = collectKitFiles(projectDir);
    const repoFiles = collectKitFiles(repoDir);
    const allKeys = [...new Set([...projFiles.keys(), ...repoFiles.keys()])].sort();

    const same = [];
    const modified = [];
    const repoOnly = [];
    const projectOnly = [];

    for (const rel of allKeys) {
        const inProj = projFiles.has(rel);
        const inRepo = repoFiles.has(rel);
        if (inRepo && !inProj) {
            repoOnly.push(rel);
        } else if (inProj && !inRepo) {
            projectOnly.push(rel);
        } else {
            const pHash = sha256(fs.readFileSync(projFiles.get(rel)));
            const rHash = sha256(fs.readFileSync(repoFiles.get(rel)));
            if (pHash === rHash) same.push(rel);
            else modified.push(rel);
        }
    }

    return { same, modified, repoOnly, projectOnly, projFiles, repoFiles };
}

function syncDirection(direction, projectDir, repoDir, apply) {
    const isPull = direction === 'pull';
    const srcRoot = isPull ? repoDir : projectDir;
    const dstRoot = isPull ? projectDir : repoDir;
    const diff = computeDiff(projectDir, repoDir);

    const srcOnly = isPull ? diff.repoOnly : diff.projectOnly;
    const dstOnly = isPull ? diff.projectOnly : diff.repoOnly;
    const srcFiles = isPull ? diff.repoFiles : diff.projFiles;
    const dstFiles = isPull ? diff.projFiles : diff.repoFiles;

    const actions = [];
    for (const rel of [...srcOnly, ...diff.modified].sort()) {
        const srcPath = srcFiles.get(rel);
        const dstPath = path.join(dstRoot, rel);
        if (rel === LESSONS_REL && dstFiles.has(rel)) {
            const merged = mergeLessons(
                fs.readFileSync(srcPath, 'utf8'),
                fs.readFileSync(dstPath, 'utf8'),
            );
            if (!merged.changed) continue;
            actions.push({ type: 'merge', file: rel, totalEntries: merged.count });
            if (apply) {
                fs.mkdirSync(path.dirname(dstPath), { recursive: true });
                fs.writeFileSync(dstPath, merged.mergedText, 'utf8');
            }
        } else {
            const type = dstFiles.has(rel) ? 'update' : 'add';
            actions.push({ type, file: rel });
            if (apply) {
                fs.mkdirSync(path.dirname(dstPath), { recursive: true });
                fs.copyFileSync(srcPath, dstPath);
            }
        }
    }

    return { direction, apply, srcRoot, dstRoot, actions, keptDstOnly: dstOnly };
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3.8/scripts/sync-skill.cjs <diff|pull|push> --project <game-dir> --repo <skill-repo-dir> [选项]');
    console.log('');
    console.log('子命令:');
    console.log('  diff  对比游戏工程与中心 Skill 仓库的差异');
    console.log('  pull  从中心仓库同步到游戏工程（默认 dry-run，加 --apply 执行）');
    console.log('  push  从游戏工程回传到中心仓库（默认 dry-run，加 --apply 执行）');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>  目标 Cocos Creator 3.8.8 游戏工程根目录');
    console.log('  --repo <dir>     中心 Skills 仓库根目录');
    console.log('  --apply          实际写入文件（不加则仅预览）');
    console.log('  --json           diff 子命令以 JSON 输出');
    console.log('  -h, --help       显示帮助信息');
    console.log('');
    console.log('说明: evolution/lessons.jsonl 会按唯一 ID 智能合并；不会删除目标侧独有文件。');
}

function main(args = process.argv.slice(2)) {
    const sub = args[0];
    if (!sub || sub === '-h' || sub === '--help') {
        printHelp();
        return 0;
    }
    if (!['diff', 'pull', 'push'].includes(sub)) {
        throw new Error(`未知子命令：${sub}（可选：diff|pull|push）`);
    }
    const { values } = parseArgs({
        args: args.slice(1),
        options: {
            project: { type: 'string' },
            repo: { type: 'string' },
            apply: { type: 'boolean' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) {
        printHelp();
        return 0;
    }
    if (!values.project || !values.repo) {
        throw new Error('必须同时指定 --project <game-dir> 与 --repo <skill-repo-dir>');
    }
    const projectDir = fs.realpathSync(path.resolve(values.project));
    const repoDir = fs.realpathSync(path.resolve(values.repo));

    if (sub === 'diff') {
        const d = computeDiff(projectDir, repoDir);
        const payload = {
            project: toPosix(projectDir),
            repo: toPosix(repoDir),
            sameCount: d.same.length,
            modified: d.modified,
            repoOnly: d.repoOnly,
            projectOnly: d.projectOnly,
        };
        if (values.json) {
            console.log(JSON.stringify(payload, null, 2));
        } else {
            console.log(`对比: 游戏工程=${payload.project} <-> 中心仓库=${payload.repo}`);
            console.log(`一致: ${payload.sameCount} | 差异: ${payload.modified.length} | 仅中心仓库: ${payload.repoOnly.length} | 仅游戏工程: ${payload.projectOnly.length}`);
            for (const f of payload.modified) console.log(`  [~] ${f}`);
            for (const f of payload.repoOnly) console.log(`  [R] ${f}`);
            for (const f of payload.projectOnly) console.log(`  [P] ${f}`);
        }
        return 0;
    }

    const res = syncDirection(sub, projectDir, repoDir, Boolean(values.apply));
    const modeLabel = res.apply ? '已执行' : '预览 (dry-run，未写入；加 --apply 生效)';
    console.log(`${sub} ${modeLabel}: ${res.actions.length} 项变更`);
    for (const act of res.actions) {
        const extra = act.type === 'merge' ? `（合并后共 ${act.totalEntries} 条）` : '';
        console.log(`  [${act.type}] ${act.file}${extra}`);
    }
    if (res.keptDstOnly.length) {
        console.log(`保留目标侧独有文件（${res.keptDstOnly.length} 项，需人工确认是否清理）:`);
        for (const f of res.keptDstOnly) console.log(`  [keep] ${f}`);
    }
    return 0;
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`同步失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { computeDiff, mergeLessons, syncDirection, main };

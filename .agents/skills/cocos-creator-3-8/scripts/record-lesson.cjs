#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const SKILL_ROOT = path.resolve(__dirname, '..');
const VALID_CATEGORIES = new Set([
    'split-screen',
    'persist',
    'bundle',
    'widget',
    'api',
    'wysiwyg',
    'architecture',
    'gameplay',
    'effect',
    'spine',
    'render',
    'build',
    'other',
]);
const VALID_STATUSES = new Set(['open', 'promoted', 'archived']);

function defaultLedgerPath(projectDir) {
    if (projectDir) {
        return path.join(path.resolve(projectDir), '.agents', 'skills', 'cocos-creator-3-8', 'evolution', 'lessons.jsonl');
    }
    return path.join(SKILL_ROOT, 'evolution', 'lessons.jsonl');
}

function readLedger(filePath) {
    if (!fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) return [];
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const entries = [];
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        entries.push(JSON.parse(trimmed));
    }
    return entries;
}

function writeLedger(filePath, entries) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const content = entries.length ? `${entries.map((e) => JSON.stringify(e)).join('\n')}\n` : '';
    fs.writeFileSync(filePath, content, 'utf8');
}

function nextLessonId(entries) {
    const now = new Date();
    const y = String(now.getUTCFullYear());
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    const prefix = `L-${y}${m}${d}-`;
    let maxSeq = 0;
    for (const e of entries) {
        if (typeof e.id === 'string' && e.id.startsWith(prefix)) {
            const num = Number.parseInt(e.id.slice(prefix.length), 10);
            if (Number.isInteger(num) && num > maxSeq) maxSeq = num;
        }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3-8/scripts/record-lesson.cjs <子命令> [选项]');
    console.log('');
    console.log('子命令:');
    console.log('  add      新增一条待沉淀经验（status=open）');
    console.log('  list     查看经验台账（支持 --status / --category / --json）');
    console.log('  promote  将经验标记为已晋升并输出 4 步落地清单');
    console.log('  archive  将过时经验归档');
    console.log('');
    console.log('add 选项:');
    console.log('  --category <cat>      分类（必填）：' + [...VALID_CATEGORIES].join('|'));
    console.log('  --title "<标题>"      简短标题（必填）');
    console.log('  --symptom "<现象>"    问题现象（必填）');
    console.log('  --fix "<方案>"        修复方案（必填）');
    console.log('  --bad-pattern "<re>"  可选：错误模式正则');
    console.log('  --eval-prompt "<p>"   可选：对应评测提示词');
    console.log('  --source "<proj>"     可选：来源工程名');
    console.log('  --file <jsonl>        可选：指定台账文件路径');
    console.log('  --project <dir>       可选：目标工程目录');
    console.log('');
    console.log('promote 选项:');
    console.log('  <id>                  经验编号（如 L-20261229-001）');
    console.log('  --target <ref-path>   更新的参考文档路径');
    console.log('  --validator-rule <id> 关联的 validate-project 规则编号');
    console.log('  --eval-case <case-id> 关联的 evals/cases.json 用例编号');
}

function cmdAdd(args) {
    const { values } = parseArgs({
        args,
        options: {
            category: { type: 'string' },
            title: { type: 'string' },
            symptom: { type: 'string' },
            fix: { type: 'string' },
            'bad-pattern': { type: 'string' },
            'eval-prompt': { type: 'string' },
            source: { type: 'string' },
            file: { type: 'string' },
            project: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) { printHelp(); return 0; }
    for (const req of ['category', 'title', 'symptom', 'fix']) {
        if (!values[req] || !values[req].trim()) {
            throw new Error(`add 子命令缺少必填参数 --${req}`);
        }
    }
    if (!VALID_CATEGORIES.has(values.category)) {
        throw new Error(`无效的 --category：${values.category}（可选：${[...VALID_CATEGORIES].join(', ')}）`);
    }
    if (values['bad-pattern']) {
        // Validate regex syntax eagerly
        new RegExp(values['bad-pattern']);
    }

    const ledgerPath = values.file ? path.resolve(values.file) : defaultLedgerPath(values.project);
    const entries = readLedger(ledgerPath);
    const nowIso = new Date().toISOString();
    const record = {
        id: nextLessonId(entries),
        status: 'open',
        category: values.category,
        title: values.title.trim(),
        symptom: values.symptom.trim(),
        fix: values.fix.trim(),
        badPattern: values['bad-pattern'] ?? null,
        evalPrompt: values['eval-prompt'] ?? null,
        source: values.source ?? null,
        promotedTo: null,
        createdAt: nowIso,
        updatedAt: nowIso,
    };
    entries.push(record);
    writeLedger(ledgerPath, entries);
    console.log(`已记录经验 ${record.id} -> ${ledgerPath}`);
    console.log(`  [${record.category}] ${record.title}`);
    return 0;
}

function cmdList(args) {
    const { values } = parseArgs({
        args,
        options: {
            status: { type: 'string' },
            category: { type: 'string' },
            json: { type: 'boolean' },
            file: { type: 'string' },
            project: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) { printHelp(); return 0; }
    if (values.status && !VALID_STATUSES.has(values.status)) {
        throw new Error(`无效的 --status：${values.status}（可选：open|promoted|archived）`);
    }
    if (values.category && !VALID_CATEGORIES.has(values.category)) {
        throw new Error(`无效的 --category：${values.category}`);
    }

    const ledgerPath = values.file ? path.resolve(values.file) : defaultLedgerPath(values.project);
    let entries = readLedger(ledgerPath);
    if (values.status) entries = entries.filter((e) => e.status === values.status);
    if (values.category) entries = entries.filter((e) => e.category === values.category);

    if (values.json) {
        console.log(JSON.stringify({ file: ledgerPath, count: entries.length, entries }, null, 2));
        return 0;
    }
    console.log(`经验台账: ${ledgerPath}（共 ${entries.length} 条）`);
    for (const e of entries) {
        console.log(`- [${e.id}] (${e.status}/${e.category}) ${e.title}`);
        console.log(`  现象: ${e.symptom}`);
        console.log(`  修复: ${e.fix}`);
        if (e.promotedTo) {
            console.log(`  已晋升至: ${JSON.stringify(e.promotedTo)}`);
        }
    }
    return 0;
}

function cmdPromote(args) {
    const { values, positionals } = parseArgs({
        args,
        options: {
            target: { type: 'string' },
            'validator-rule': { type: 'string' },
            'eval-case': { type: 'string' },
            file: { type: 'string' },
            project: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
        allowPositionals: true,
        strict: true,
    });
    if (values.help) { printHelp(); return 0; }
    const id = positionals[0];
    if (!id) throw new Error('promote 子命令需要指定经验编号 <id>');

    const ledgerPath = values.file ? path.resolve(values.file) : defaultLedgerPath(values.project);
    const entries = readLedger(ledgerPath);
    const entry = entries.find((e) => e.id === id);
    if (!entry) throw new Error(`未找到经验编号：${id}`);

    entry.status = 'promoted';
    entry.promotedTo = {
        target: values.target ?? entry.promotedTo?.target ?? null,
        validatorRule: values['validator-rule'] ?? entry.promotedTo?.validatorRule ?? null,
        evalCase: values['eval-case'] ?? entry.promotedTo?.evalCase ?? null,
    };
    entry.updatedAt = new Date().toISOString();
    writeLedger(ledgerPath, entries);

    console.log(`已将 ${id} 标记为 promoted（${ledgerPath}）`);
    console.log('\n4 步晋升核对清单:');
    console.log(`  1. 更新参考文档（单一事实源）: ${entry.promotedTo.target ?? '待补充 references/*.md'}`);
    console.log(`  2. 添加/核验自动规则: ${entry.promotedTo.validatorRule ?? '视情况补充至 scripts/validate-project.cjs'}`);
    console.log(`  3. 添加评测用例/夹具: ${entry.promotedTo.evalCase ?? '视情况补充至 evals/cases.json 与 fixtures/'}`);
    console.log('  4. 运行自检回归: node .agents/skills/cocos-creator-3-8/scripts/run-evals.cjs --mode self');
    return 0;
}

function cmdArchive(args) {
    const { values, positionals } = parseArgs({
        args,
        options: {
            file: { type: 'string' },
            project: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
        allowPositionals: true,
        strict: true,
    });
    if (values.help) { printHelp(); return 0; }
    const id = positionals[0];
    if (!id) throw new Error('archive 子命令需要指定经验编号 <id>');

    const ledgerPath = values.file ? path.resolve(values.file) : defaultLedgerPath(values.project);
    const entries = readLedger(ledgerPath);
    const entry = entries.find((e) => e.id === id);
    if (!entry) throw new Error(`未找到经验编号：${id}`);

    entry.status = 'archived';
    entry.updatedAt = new Date().toISOString();
    writeLedger(ledgerPath, entries);
    console.log(`已将 ${id} 归档（${ledgerPath}）`);
    return 0;
}

function main(args = process.argv.slice(2)) {
    const sub = args[0];
    if (!sub || sub === '-h' || sub === '--help') {
        printHelp();
        return 0;
    }
    const rest = args.slice(1);
    switch (sub) {
        case 'add': return cmdAdd(rest);
        case 'list': return cmdList(rest);
        case 'promote': return cmdPromote(rest);
        case 'archive': return cmdArchive(rest);
        default: throw new Error(`未知子命令：${sub}（可选：add|list|promote|archive）`);
    }
}

if (require.main === module) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(`经验台账操作失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { readLedger, writeLedger, nextLessonId, main };

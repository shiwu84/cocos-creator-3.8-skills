#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { readJsonSafe, statIfPresent } = require('./lib/fs-utils.cjs');

const SKILL_ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(SKILL_ROOT, 'manifest.json');

const COMMANDS = Object.freeze([
    { name: 'inspect', script: './inspect-project.cjs', desc: '工程全景洞察、画像漂移与按任务文档推荐' },
    { name: 'api', script: './capabilities.cjs', desc: '检索 3.8.8 API、配置、源码（含离线索引/避坑/继承/纠错）' },
    { name: 'validate', script: './validate-project.cjs', desc: '执行 P0/P1/P2 三级规范与资产静态校验' },
    { name: 'verify', script: './verify-pipeline.cjs', desc: '一键验证流水线（洞察 -> 校验 -> 构建 -> Web 冒烟）' },
    { name: 'eval', script: './run-evals.cjs', desc: '运行 Skill 自检评测、评分与回归对比' },
    { name: 'lesson', script: './record-lesson.cjs', desc: '记录、查询、晋升与归档踩坑经验台账' },
    { name: 'sync', script: './sync-skill.cjs', desc: '游戏工程与中心 Skill 仓库双向同步' },
    { name: 'assets', script: './check-assets.cjs', desc: '检查资产、Bundle、.meta 与序列化 __id__ 完整性' },
    { name: 'scenes', script: './scene-hint.cjs', desc: '盘点场景与挂载的 TypeScript 脚本组件' },
    { name: 'serve', script: './serve-web.cjs', desc: '在 127.0.0.1 托管 Web 构建产物用于本地预览' },
    { name: 'manifest', script: null, desc: '输出 Skill 元数据与分层知识索引 manifest.json' },
]);

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs <子命令> [参数...]');
    console.log('');
    console.log('子命令:');
    for (const cmd of COMMANDS) {
        console.log(`  ${cmd.name.padEnd(10)} ${cmd.desc}`);
    }
    console.log('');
    console.log('示例:');
    console.log('  node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs inspect --project . --for "双人分屏 HUD"');
    console.log('  node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs api LabelOutline');
    console.log('  node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs validate --project . --fail-on P1');
    console.log('  node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs verify --project . --write-receipt');
    console.log('');
    console.log('查看子命令帮助: cocos-skill.cjs <子命令> --help');
    console.log('退出码: 透传子命令退出码（0 成功 | 1 校验/未命中 | 2 参数或运行错误）');
}

function runManifest(rest) {
    if (rest.includes('-h') || rest.includes('--help')) {
        console.log('用法: node .agents/skills/cocos-creator-3-8/scripts/cocos-skill.cjs manifest');
        console.log('输出 .agents/skills/cocos-creator-3-8/manifest.json 内容。');
        return 0;
    }
    if (!statIfPresent(MANIFEST_PATH)?.isFile()) {
        console.error(`未找到 manifest.json：${MANIFEST_PATH}`);
        return 2;
    }
    const parsed = readJsonSafe(MANIFEST_PATH);
    if (!parsed.ok) {
        console.error(`manifest.json 解析失败：${parsed.error}`);
        return 2;
    }
    console.log(JSON.stringify(parsed.data, null, 2));
    return 0;
}

function main(args = process.argv.slice(2)) {
    const sub = args[0];
    if (!sub || sub === '-h' || sub === '--help') {
        printHelp();
        return 0;
    }
    const rest = args.slice(1);
    if (sub === 'manifest') {
        return runManifest(rest);
    }
    const entry = COMMANDS.find((item) => item.name === sub && item.script);
    if (!entry) {
        throw new Error(`未知子命令：${sub}（可选：${COMMANDS.map((c) => c.name).join(', ')}）`);
    }
    const mod = require(entry.script);
    if (typeof mod.main !== 'function') {
        throw new Error(`子命令模块未导出 main(): ${entry.script}`);
    }
    const result = mod.main(rest);
    if (result && typeof result.then === 'function') {
        return result.then((code) => (typeof code === 'number' ? code : 0));
    }
    return typeof result === 'number' ? result : 0;
}

if (require.main === module) {
    try {
        Promise.resolve(main()).then((code) => {
            process.exitCode = typeof code === 'number' ? code : 0;
        }).catch((error) => {
            console.error(`执行失败: ${error.message}`);
            process.exitCode = 2;
        });
    } catch (error) {
        console.error(`执行失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { COMMANDS, main };

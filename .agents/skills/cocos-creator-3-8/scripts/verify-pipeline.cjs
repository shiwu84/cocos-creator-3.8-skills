#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { inspectProject } = require('./inspect-project.cjs');
const { validateProject } = require('./validate-project.cjs');
const { serveFiles } = require('./serve-web.cjs');
const {
    statIfPresent,
    lstatIfPresent,
    toPosix,
    writeJsonAtomic,
} = require('./lib/fs-utils.cjs');
const { PRIORITY_RANK, DEFAULT_DESIGN_RESOLUTION, loadProjectConfig } = require('./lib/rule-registry.cjs');

const RECEIPT_REL = path.join('.cocos-skill', 'last-verify.json');

function fetchLocal(port, reqPath, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
        const req = http.get({ hostname: '127.0.0.1', port, path: reqPath, timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                resolve({
                    statusCode: res.statusCode ?? 0,
                    headers: res.headers,
                    body: Buffer.concat(chunks).toString('utf8'),
                });
            });
        });
        req.on('timeout', () => {
            req.destroy(new Error(`请求超时：${reqPath}`));
        });
        req.on('error', reject);
    });
}

function runBuildStage(project, creatorBin, platform) {
    const start = Date.now();
    const targetPlatform = platform || 'web-mobile';
    const buildArg = `platform=${targetPlatform};debug=true`;
    const res = spawnSync(creatorBin, ['--project', project, '--build', buildArg], {
        cwd: project,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 600000,
    });
    const durationMs = Date.now() - start;
    if (res.error) {
        return {
            name: 'build',
            status: 'FAIL',
            durationMs,
            platform: targetPlatform,
            exitCode: null,
            summary: `Creator CLI 启动失败：${res.error.message}`,
        };
    }
    const code = res.status;
    if (code === 36) {
        return {
            name: 'build',
            status: 'PASS',
            durationMs,
            platform: targetPlatform,
            exitCode: code,
            summary: `Creator 3.8.8 构建成功（退出码 36，platform=${targetPlatform}）`,
        };
    }
    const reason = code === 32
        ? '构建参数错误（退出码 32）'
        : (code === 34 ? '构建过程异常失败（退出码 34）' : `构建未返回成功码 36（实际退出码 ${code}）`);
    return {
        name: 'build',
        status: 'FAIL',
        durationMs,
        platform: targetPlatform,
        exitCode: code,
        summary: reason,
        stderrTail: (res.stderr || res.stdout || '').trim().slice(-400),
    };
}

async function runWebSmokeStage(buildDirInput, expectedRes = DEFAULT_DESIGN_RESOLUTION) {
    const start = Date.now();
    const resolvedDir = path.resolve(buildDirInput);
    if (!statIfPresent(resolvedDir)?.isDirectory()) {
        return {
            name: 'web-smoke',
            status: 'FAIL',
            durationMs: Date.now() - start,
            buildDir: toPosix(resolvedDir),
            summary: `Web 构建目录不存在：${resolvedDir}`,
        };
    }

    const server = serveFiles(resolvedDir);
    try {
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        const addr = server.address();
        const port = addr.port;
        const indexRes = await fetchLocal(port, '/index.html');
        if (indexRes.statusCode !== 200 || !indexRes.body.trim()) {
            return {
                name: 'web-smoke',
                status: 'FAIL',
                durationMs: Date.now() - start,
                buildDir: toPosix(resolvedDir),
                indexStatus: indexRes.statusCode,
                summary: `GET /index.html 失败（HTTP ${indexRes.statusCode} 或内容为空）`,
            };
        }

        let settingsCheck = '未检测到 src/settings.json（已跳过分辨率校验）';
        let resolutionOk = true;
        const settingsRes = await fetchLocal(port, '/src/settings.json');
        if (settingsRes.statusCode === 200) {
            try {
                const settings = JSON.parse(settingsRes.body.replace(/^\uFEFF/, ''));
                const dr = settings?.screen?.designResolution || settings?.general?.designResolution || null;
                if (dr && typeof dr.width === 'number' && typeof dr.height === 'number') {
                    const targetW = expectedRes?.width ?? DEFAULT_DESIGN_RESOLUTION.width;
                    const targetH = expectedRes?.height ?? DEFAULT_DESIGN_RESOLUTION.height;
                    resolutionOk = dr.width === targetW && dr.height === targetH;
                    settingsCheck = `designResolution=${dr.width}×${dr.height}` + (resolutionOk ? ' [OK]' : ` [偏离 ${targetW}×${targetH}]`);
                } else {
                    settingsCheck = 'src/settings.json 已返回 200（未包含 designResolution 字段）';
                }
            } catch (error) {
                resolutionOk = false;
                settingsCheck = `src/settings.json 解析失败：${error.message}`;
            }
        }

        return {
            name: 'web-smoke',
            status: resolutionOk ? 'PASS' : 'FAIL',
            durationMs: Date.now() - start,
            buildDir: toPosix(resolvedDir),
            indexStatus: indexRes.statusCode,
            settingsStatus: settingsRes.statusCode,
            summary: `GET /index.html=200; ${settingsCheck}`,
        };
    } catch (error) {
        return {
            name: 'web-smoke',
            status: 'FAIL',
            durationMs: Date.now() - start,
            buildDir: toPosix(resolvedDir),
            summary: `Web 冒烟探针异常：${error.message}`,
        };
    } finally {
        await new Promise((resolve) => {
            server.close(() => resolve());
        });
    }
}

async function runVerifyPipeline(projectDir, options = {}) {
    const resolvedDir = path.resolve(projectDir ?? '.');
    if (!lstatIfPresent(resolvedDir)?.isDirectory()) {
        throw new Error(`工程目录不存在：${resolvedDir}`);
    }
    const project = fs.realpathSync(resolvedDir);
    const failOn = options.failOn ?? 'P1';
    if (!Object.hasOwn(PRIORITY_RANK, failOn)) {
        throw new Error(`无效的 --fail-on 等级：${failOn}（可选：P0|P1|P2）`);
    }

    const stages = [];

    // 1. Inspect stage
    const tInspect = Date.now();
    const inspectReport = inspectProject(project, { section: 'all' });
    stages.push({
        name: 'inspect',
        status: 'PASS',
        durationMs: Date.now() - tInspect,
        archetype: inspectReport.archetype,
        summary: `archetype=${inspectReport.archetype}, scenes=${inspectReport.metrics.totalScenes}, scripts=${inspectReport.metrics.totalScripts}`,
    });

    // 2. Validate stage
    const tValidate = Date.now();
    const valReport = validateProject(project, {
        files: options.files,
        staged: Boolean(options.staged),
        failOn,
        tsc: Boolean(options.tsc),
    });
    const sortedFindings = [...valReport.findings].sort((a, b) => (
        (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9)
        || a.file.localeCompare(b.file)
        || a.line - b.line
    ));
    const fixPlan = sortedFindings.map((f, idx) => ({
        order: idx + 1,
        priority: f.priority,
        severity: f.severity,
        rule: f.rule,
        file: f.file,
        line: f.line,
        message: f.message,
        fix: f.fix,
        doc: f.doc,
    }));
    stages.push({
        name: 'validate',
        status: valReport.passed ? 'PASS' : 'FAIL',
        durationMs: Date.now() - tValidate,
        counts: valReport.counts,
        errorCount: valReport.errorCount,
        warningCount: valReport.warningCount,
        summary: `failOn=${failOn}, P0=${valReport.counts.P0}, P1=${valReport.counts.P1}, P2=${valReport.counts.P2}`,
    });

    // 3. Unit tests stage (optional, auto-runs if tools/tests/run-core-tests.mjs exists)
    const testFile = path.join(project, 'tools', 'tests', 'run-core-tests.mjs');
    if (statIfPresent(testFile)?.isFile()) {
        const tUnit = Date.now();
        const res = spawnSync(process.execPath, ['--experimental-transform-types', testFile], {
            cwd: project,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 60000,
        });
        const durationMs = Date.now() - tUnit;
        const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
        const lines = combined.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (res.error) {
            stages.push({
                name: 'unit-tests',
                status: 'FAIL',
                durationMs,
                summary: `单元测试启动失败：${res.error.message}`,
            });
        } else if (res.status === 0) {
            const passLine = [...lines].reverse().find((line) => /\bPASS\b/i.test(line)) || 'run-core-tests.mjs 退出码 0';
            stages.push({
                name: 'unit-tests',
                status: 'PASS',
                durationMs,
                summary: passLine,
            });
        } else {
            stages.push({
                name: 'unit-tests',
                status: 'FAIL',
                durationMs,
                summary: `单元测试失败（退出码 ${res.status}）`,
                stderrTail: combined.slice(-400),
            });
        }
    } else {
        stages.push({
            name: 'unit-tests',
            status: 'SKIP',
            durationMs: 0,
            summary: '未检测到 tools/tests/run-core-tests.mjs，跳过单元测试阶段',
        });
    }

    // 4. Build stage (optional)
    if (options.creatorBin) {
        stages.push(runBuildStage(project, options.creatorBin, options.platform));
    } else {
        stages.push({
            name: 'build',
            status: 'SKIP',
            durationMs: 0,
            summary: '未指定 --creator-bin，跳过 CLI 构建阶段',
        });
    }

    // 5. Web smoke stage (optional)
    if (options.buildDir) {
        const projCfg = loadProjectConfig(project);
        const expectedRes = projCfg.config.designResolution || DEFAULT_DESIGN_RESOLUTION;
        stages.push(await runWebSmokeStage(options.buildDir, expectedRes));
    } else {
        stages.push({
            name: 'web-smoke',
            status: 'SKIP',
            durationMs: 0,
            summary: '未指定 --build-dir，跳过 Web 冒烟探针阶段',
        });
    }

    const passed = stages.every((s) => s.status !== 'FAIL');
    const receipt = {
        schemaVersion: 1,
        timestamp: new Date().toISOString(),
        project: toPosix(project),
        passed,
        failOn,
        counts: valReport.counts,
        errorCount: valReport.errorCount,
        warningCount: valReport.warningCount,
        stages,
        fixPlan,
        receiptPath: null,
    };

    if (options.writeReceipt) {
        const dest = path.join(project, RECEIPT_REL);
        writeJsonAtomic(dest, { ...receipt, receiptPath: toPosix(RECEIPT_REL) });
        receipt.receiptPath = toPosix(RECEIPT_REL);
    }
    if (options.out) {
        const outAbs = path.resolve(options.out);
        writeJsonAtomic(outAbs, receipt);
        if (!receipt.receiptPath) receipt.receiptPath = toPosix(outAbs);
    }

    return receipt;
}

function formatReceipt(receipt) {
    const lines = [];
    lines.push(`验证流水线结果: ${receipt.passed ? 'PASS' : 'FAIL'} (failOn=${receipt.failOn}, P0=${receipt.counts.P0}, P1=${receipt.counts.P1}, P2=${receipt.counts.P2})`);
    lines.push(`工程: ${receipt.project}`);
    lines.push('\n[阶段明细]');
    for (const s of receipt.stages) {
        lines.push(`  [${s.status}] ${s.name.padEnd(10)} (${s.durationMs}ms) - ${s.summary}`);
    }
    if (receipt.fixPlan.length) {
        lines.push(`\n[修复计划]（按 P0 → P1 → P2 排序，共 ${receipt.fixPlan.length} 项）`);
        for (const item of receipt.fixPlan) {
            lines.push(`  ${item.order}. [${item.priority}/${item.severity}] ${item.rule} ${item.file}:${item.line} - ${item.message}`);
            lines.push(`     建议: ${item.fix}（参考：${item.doc}）`);
        }
    }
    if (receipt.receiptPath) {
        lines.push(`\n验证回执已写入: ${receipt.receiptPath}`);
    }
    if (receipt.passed) {
        lines.push('\n[运行与视觉核验提醒] 若本次涉及场景或 UI 改动，建议再通过 Cocos MCP 执行 validate_scene 与预览截图核验（1700×720 及常见宽高比无黑边/裁切）。');
    }
    return lines.join('\n');
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3-8/scripts/verify-pipeline.cjs [选项]');
    console.log('');
    console.log('选项:');
    console.log('  --project <dir>     Cocos Creator 3.8.8 工程根目录（默认当前目录）');
    console.log('  --files <a,b,...>   仅增量校验指定文件（逗号分隔路径）');
    console.log('  --staged            V07 资产校验仅检查 Git 暂存区');
    console.log('  --fail-on <lvl>     阻断等级：P0 | P1 | P2（默认 P1）');
    console.log('  --tsc               开启 V08 tsc --noEmit 类型检查');
    console.log('  --creator-bin <exe> 可选 Cocos Creator 3.8.8 可执行文件路径，启用 CLI 构建阶段');
    console.log('  --platform <plat>   构建平台（默认 web-mobile）');
    console.log('  --build-dir <dir>   可选 Web 构建目录，启用 127.0.0.1 冒烟探针阶段');
    console.log('  --write-receipt     写入回执到 <project>/.cocos-skill/last-verify.json');
    console.log('  --out <file>        额外将回执 JSON 写入指定文件');
    console.log('  --json              以 JSON 输出回执');
    console.log('  -h, --help          显示帮助信息');
    console.log('');
    console.log('退出码: 0 全部通过 | 1 门禁失败 | 2 参数或运行错误');
}

async function main(args = process.argv.slice(2)) {
    const { values } = parseArgs({
        args,
        options: {
            project: { type: 'string' },
            files: { type: 'string' },
            staged: { type: 'boolean' },
            'fail-on': { type: 'string' },
            tsc: { type: 'boolean' },
            'creator-bin': { type: 'string' },
            platform: { type: 'string' },
            'build-dir': { type: 'string' },
            'write-receipt': { type: 'boolean' },
            out: { type: 'string' },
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
    const receipt = await runVerifyPipeline(values.project ?? '.', {
        files,
        staged: Boolean(values.staged),
        failOn: values['fail-on'] ?? 'P1',
        tsc: Boolean(values.tsc),
        creatorBin: values['creator-bin'],
        platform: values.platform,
        buildDir: values['build-dir'],
        writeReceipt: Boolean(values['write-receipt']),
        out: values.out,
    });
    if (values.json) {
        console.log(JSON.stringify(receipt, null, 2));
    } else {
        console.log(formatReceipt(receipt));
    }
    return receipt.passed ? 0 : 1;
}

if (require.main === module) {
    main().then((code) => {
        process.exitCode = code;
    }).catch((error) => {
        console.error(`验证流水线执行失败: ${error.message}`);
        process.exitCode = 2;
    });
}

module.exports = { runVerifyPipeline, formatReceipt, main };

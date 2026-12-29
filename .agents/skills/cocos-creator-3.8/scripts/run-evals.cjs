#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { inspectProject } = require('./inspect-project.cjs');
const { validateProject } = require('./validate-project.cjs');
const { queryCapabilities } = require('./capabilities.cjs');
const { runVerifyPipeline } = require('./verify-pipeline.cjs');
const { PRIORITY_RANK, isValidRuleOrGroup } = require('./lib/rule-registry.cjs');

const SKILL_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SKILL_ROOT, '..', '..', '..');
const MANIFEST_PATH = path.join(SKILL_ROOT, 'manifest.json');
const CASES_PATH = path.join(SKILL_ROOT, 'evals', 'cases.json');
const ROUTING_CASES_PATH = path.join(SKILL_ROOT, 'evals', 'routing-cases.json');
const GOOD_FIXTURE = path.join(SKILL_ROOT, 'evals', 'fixtures', 'good-project');
const EDGE_FIXTURE = path.join(SKILL_ROOT, 'evals', 'fixtures', 'edge-cases-project');
const BAD_FIXTURE = path.join(SKILL_ROOT, 'evals', 'fixtures', 'bad-project');

const EXPECTED_BAD_GROUPS = [
    'V01_FORBIDDEN_API',
    'V02_PROPERTY_CN_META',
    'V03_CN_NAMING',
    'V04_WYSIWYG_BOUNDARY',
    'V05_RESOLUTION_AND_WIDGET',
    'V06_LIFECYCLE_AND_BUNDLE',
    'V07_ASSETS_AND_META',
    'V09_HOT_PATH_ANTI_PATTERN',
];

function statIfPresent(filePath) {
    return fs.statSync(filePath, { throwIfNoEntry: false });
}

function toPosix(relPath) {
    return relPath.split(path.sep).join('/');
}

function readJson(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function collectFiles(rootDir, exts, out = []) {
    if (!statIfPresent(rootDir)?.isDirectory()) return out;
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.isSymbolicLink() || entry.name === 'node_modules' || entry.name === '.git') continue;
        const full = path.join(rootDir, entry.name);
        if (entry.isDirectory()) collectFiles(full, exts, out);
        else if (entry.isFile() && (!exts || exts.some((ext) => entry.name.toLowerCase().endsWith(ext)))) {
            out.push(full);
        }
    }
    return out;
}

function extractEntryPath(entry) {
    if (typeof entry === 'string') return entry;
    if (entry && typeof entry === 'object' && typeof entry.path === 'string') return entry.path;
    return null;
}

function checkManifestValid() {
    if (!statIfPresent(MANIFEST_PATH)?.isFile()) {
        return { ok: false, detail: '缺少 manifest.json' };
    }
    let manifest;
    try {
        manifest = readJson(MANIFEST_PATH);
    } catch (error) {
        return { ok: false, detail: `manifest.json 解析失败：${error.message}` };
    }

    const issues = [];
    if (manifest.schemaVersion !== 2) {
        issues.push(`schemaVersion=${manifest.schemaVersion}（期望 2）`);
    }
    const knowledge = Array.isArray(manifest.knowledge) ? manifest.knowledge : [];
    if (knowledge.length !== 18) {
        issues.push(`knowledge 数量=${knowledge.length}（期望 18）`);
    }

    const layerSet = new Set(knowledge.map((k) => k?.layer).filter(Boolean));
    for (const layer of ['core', 'domains', 'playbooks']) {
        if (!layerSet.has(layer)) issues.push(`缺少 knowledge 分层 ${layer}`);
    }

    const missingFiles = [];
    const checkRel = (rel, label) => {
        if (!rel) {
            issues.push(`${label} 缺少 path 字段`);
            return;
        }
        if (!statIfPresent(path.join(SKILL_ROOT, rel))) {
            missingFiles.push(rel);
        }
    };

    for (const doc of knowledge) checkRel(extractEntryPath(doc), `knowledge[${doc?.id ?? '?'}]`);
    for (const s of Array.isArray(manifest.scripts) ? manifest.scripts : []) checkRel(extractEntryPath(s), 'scripts');
    for (const ex of Array.isArray(manifest.examples) ? manifest.examples : []) checkRel(extractEntryPath(ex), 'examples');
    if (manifest.evals && typeof manifest.evals === 'object') {
        for (const key of ['cases', 'routingCases', 'rubric']) {
            if (manifest.evals[key]) checkRel(manifest.evals[key], `evals.${key}`);
        }
        for (const fx of Array.isArray(manifest.evals.fixtures) ? manifest.evals.fixtures : []) {
            checkRel(extractEntryPath(fx), 'evals.fixtures');
        }
    } else {
        issues.push('缺少 evals 配置');
    }

    if (missingFiles.length) {
        issues.push(`缺失文件：${missingFiles.slice(0, 5).join(', ')}`);
    }
    return {
        ok: issues.length === 0,
        detail: issues.length === 0
            ? `schemaVersion=2，${knowledge.length} 篇分层文档及脚本/示例/夹具路径全部有效`
            : issues.join('；'),
    };
}

function checkP0OverrideBlocked() {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cocos-skill-p0-'));
    try {
        fs.cpSync(GOOD_FIXTURE, tempRoot, { recursive: true });
        fs.writeFileSync(
            path.join(tempRoot, '.cocos-skill.json'),
            JSON.stringify({ disabledRules: ['V01_FORBIDDEN_API'] }, null, 2),
            'utf8',
        );
        const report = validateProject(tempRoot);
        const hit = report.findings.find(
            (f) => f.rule === 'V00_P0_OVERRIDE_FORBIDDEN' && f.priority === 'P0',
        );
        const ok = Boolean(hit) && report.passed === false;
        return {
            ok,
            detail: ok
                ? '成功拦截 P0 豁免尝试并触发 V00_P0_OVERRIDE_FORBIDDEN'
                : `未按预期阻断（hit=${Boolean(hit)}, passed=${report.passed}, findings=${report.findings.map((f) => f.rule).join(',') || 'none'}）`,
        };
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

function checkRoutingAndApiAccuracy() {
    if (!statIfPresent(ROUTING_CASES_PATH)?.isFile()) {
        return { ok: false, detail: '缺少 evals/routing-cases.json' };
    }
    const data = readJson(ROUTING_CASES_PATH);
    const cases = Array.isArray(data.cases) ? data.cases : [];
    if (!cases.length) {
        return { ok: false, detail: 'routing-cases.json 为空' };
    }

    const failures = [];
    for (const tc of cases) {
        if (tc.kind === 'route') {
            const insp = inspectProject(GOOD_FIXTURE, { forTask: tc.query });
            const docs = Array.isArray(insp?.recommendations?.docs) ? insp.recommendations.docs : [];
            const topK = Number.isInteger(tc.topK) ? tc.topK : 3;
            const topIds = docs.slice(0, topK).map((d) => d.id);
            if (!topIds.includes(tc.expectDoc)) {
                failures.push(`${tc.id}(期望 ${tc.expectDoc}, Top${topK}=[${topIds.join(',')}])`);
            }
        } else if (tc.kind === 'api') {
            const res = queryCapabilities(tc.query, { project: GOOD_FIXTURE });
            if (tc.expectField === 'pitfallsNonEmpty') {
                if (!Array.isArray(res?.pitfalls) || res.pitfalls.length === 0) {
                    failures.push(`${tc.id}(未返回 pitfalls)`);
                }
            } else if (tc.expectField === 'inheritedOrComponentMatch') {
                const hasInherited = Array.isArray(res?.inherited) && res.inherited.length > 0;
                const hasComponentMatch = Array.isArray(res?.matches) && res.matches.some((m) => {
                    const text = `${m?.owner ?? ''} ${m?.symbol ?? ''} ${m?.name ?? ''} ${m?.signature ?? ''}`;
                    return text.includes('getComponent') && text.includes('Component');
                });
                if (!hasInherited && !hasComponentMatch) {
                    failures.push(`${tc.id}(未解析 inherited 或 Component.getComponent)`);
                }
            } else if (tc.expectField === 'suggestionsInclude') {
                const suggestions = Array.isArray(res?.suggestions) ? res.suggestions : [];
                const names = suggestions.map((s) => (typeof s === 'string' ? s : (s?.name ?? s?.symbol ?? '')));
                if (!names.some((n) => n.includes(tc.expectValue))) {
                    failures.push(`${tc.id}(suggestions=[${names.join(',')}] 未含 ${tc.expectValue})`);
                }
            } else {
                failures.push(`${tc.id}(未知 expectField=${tc.expectField})`);
            }
        } else {
            failures.push(`${tc.id}(未知 kind=${tc.kind})`);
        }
    }

    return {
        ok: failures.length === 0,
        detail: failures.length === 0
            ? `${cases.length}/${cases.length} 条中文路由与 API 准确性用例全部通过`
            : `失败 ${failures.length}/${cases.length}：${failures.join('; ')}`,
    };
}

function checkEvalCasesIntegrity() {
    const data = readJson(CASES_PATH);
    const cases = Array.isArray(data.cases) ? data.cases : [];
    const issues = [];
    if (cases.length !== 14) {
        issues.push(`用例数量=${cases.length}（期望 14）`);
    }
    const ids = new Set();
    for (const tc of cases) {
        if (!tc.id || ids.has(tc.id)) issues.push(`重复或缺失用例 ID：${tc.id}`);
        ids.add(tc.id);
        if (!tc.priority || !Object.hasOwn(PRIORITY_RANK, tc.priority)) {
            issues.push(`${tc.id} 无效优先级：${tc.priority}`);
        }
        for (const pat of [...(tc.required_patterns || []), ...(tc.forbidden_patterns || [])]) {
            try {
                // eslint-disable-next-line no-new
                new RegExp(pat);
            } catch (error) {
                issues.push(`${tc.id} 正则编译失败(${pat}): ${error.message}`);
            }
        }
        for (const rule of tc.validator_rules || []) {
            if (!isValidRuleOrGroup(rule)) {
                issues.push(`${tc.id} 未知规则或规则族：${rule}`);
            }
        }
    }
    return {
        ok: issues.length === 0,
        detail: issues.length === 0
            ? `${cases.length} 个用例正则与 validator_rules 全部有效`
            : issues.slice(0, 6).join('；'),
    };
}

function checkFrontmatter(skillMdPath) {
    const content = fs.readFileSync(skillMdPath, 'utf8').replace(/^\uFEFF/, '');
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
    if (!m) return { ok: false, detail: 'SKILL.md 缺少 YAML frontmatter' };
    const fm = m[1];
    const hasName = /^name:\s*cocos-creator-3\.8\s*$/m.test(fm);
    const descMatch = /^description:\s*(.+)$/m.exec(fm);
    const hasDesc = Boolean(descMatch && descMatch[1].trim().length > 10);
    if (!hasName || !hasDesc) {
        return { ok: false, detail: `frontmatter 不完整（name=${hasName}, description=${hasDesc}）` };
    }
    return { ok: true, detail: 'name 与 description 均有效' };
}

function checkMarkdownLinks(mdFiles) {
    const broken = [];
    const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
    for (const file of mdFiles) {
        const content = fs.readFileSync(file, 'utf8');
        let m;
        linkRe.lastIndex = 0;
        while ((m = linkRe.exec(content)) !== null) {
            const rawTarget = m[1].trim().split(/\s+/)[0];
            if (!rawTarget || rawTarget.startsWith('http://') || rawTarget.startsWith('https://')
                || rawTarget.startsWith('mailto:') || rawTarget.startsWith('file://') || rawTarget.startsWith('#')) {
                continue;
            }
            const filePart = decodeURIComponent(rawTarget.split('#')[0]);
            if (!filePart) continue;
            const resolved = path.resolve(path.dirname(file), filePart);
            if (!statIfPresent(resolved)) {
                broken.push(`${toPosix(path.relative(REPO_ROOT, file))} -> ${rawTarget}`);
            }
        }
    }
    return broken;
}

function checkDocsHygiene(mdFiles) {
    const bareProps = [];
    const activeLeaks = [];
    const fenceRe = /```(?:ts|typescript)\r?\n([\s\S]*?)```/g;
    const forbiddenDocPatterns = [
        { re: /\bcocos\s+(?:tools|agent|start-mcp-server)\b/i, label: 'cocos-cli 命令' },
        { re: /\bpink_[a-z_]+\b/i, label: 'PinK 私有工具' },
        { re: /cocos\.config\.json/i, label: 'Cocos 4.0 配置' },
    ];
    const allowContextRe = /禁用|禁止|废弃|勿用|旧|迁移|差异|非\s*3\.8|不是|排除|Cocos\s*4\.0|PinK|cocos-cli|反例|错误示范|❌/;

    for (const file of mdFiles) {
        const rel = toPosix(path.relative(REPO_ROOT, file));
        const content = fs.readFileSync(file, 'utf8');

        let fm;
        fenceRe.lastIndex = 0;
        while ((fm = fenceRe.exec(content)) !== null) {
            const beforeSnippet = content.slice(Math.max(0, fm.index - 120), fm.index);
            const isCounterExample = /反例|错误示范|禁止写法|❌/.test(beforeSnippet) || /反例|错误/.test(fm[1].slice(0, 80));
            if (isCounterExample) continue;
            const block = fm[1];
            const propRe = /@property\b/g;
            let pm;
            while ((pm = propRe.exec(block)) !== null) {
                const tail = block.slice(pm.index + pm[0].length).trimStart();
                if (!tail.startsWith('({')) {
                    bareProps.push(`${rel}: ${block.slice(pm.index, pm.index + 32).replace(/\r?\n/g, ' ')}`);
                }
            }
        }

        const lines = content.split(/\r?\n/);
        let inWarningSection = false;
        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            if (/^#{1,3}\s+/.test(line)) {
                inWarningSection = /差异警示|禁用|废弃|迁移|非\s*3\.8|排雷/.test(line);
                continue;
            }
            if (inWarningSection || allowContextRe.test(line)) continue;
            for (const p of forbiddenDocPatterns) {
                if (p.re.test(line)) {
                    activeLeaks.push(`${rel}:${i + 1} (${p.label})`);
                }
            }
        }
    }
    return { bareProps, activeLeaks };
}

async function runSelfEval() {
    const checks = [];
    const add = (id, passed, detail) => checks.push({ id, passed: Boolean(passed), detail });

    // 1. manifest.json valid
    const mfRes = checkManifestValid();
    add('self.manifest_valid', mfRes.ok, mfRes.detail);

    // 2. Validate bundled examples/*.ts (0 ERROR required)
    const exampleFiles = collectFiles(path.join(SKILL_ROOT, 'examples'), ['.ts'])
        .map((fp) => toPosix(path.relative(SKILL_ROOT, fp)));
    const exReport = validateProject(SKILL_ROOT, { files: exampleFiles });
    const exErrors = exReport.findings.filter((f) => f.severity === 'ERROR');
    add(
        'self.examples_zero_errors',
        exErrors.length === 0,
        exErrors.length === 0
            ? `${exampleFiles.length} 个示例脚本 0 ERROR`
            : exErrors.map((e) => `${e.rule} ${e.file}:${e.line}`).join('; '),
    );

    // 3. good-project: validate 0 ERROR & 0 WARN
    const goodVal = validateProject(GOOD_FIXTURE);
    add(
        'self.good_fixture_clean',
        goodVal.errorCount === 0 && goodVal.warningCount === 0 && goodVal.passed === true,
        `ERROR=${goodVal.errorCount}, WARN=${goodVal.warningCount}` + (goodVal.findings.length ? ` (${goodVal.findings.map((f) => `${f.rule}:${f.file}`).join(', ')})` : ''),
    );

    // 4. edge-cases-project: 0 false positives (0 ERROR & 0 WARN)
    const edgeVal = validateProject(EDGE_FIXTURE);
    add(
        'self.edge_cases_zero_false_positives',
        edgeVal.errorCount === 0 && edgeVal.warningCount === 0 && edgeVal.passed === true,
        `ERROR=${edgeVal.errorCount}, WARN=${edgeVal.warningCount}` + (edgeVal.findings.length ? ` (${edgeVal.findings.map((f) => `${f.rule}:${f.file}:${f.line}`).join(', ')})` : ''),
    );

    // 5. P0 override blocked via .cocos-skill.json
    const p0Res = checkP0OverrideBlocked();
    add('self.p0_override_blocked', p0Res.ok, p0Res.detail);

    // 6. good-project inspector assertions
    const goodInsp = inspectProject(GOOD_FIXTURE);
    const has388 = goodInsp.meta?.creatorVersion === '3.8.8';
    const hasTargetRes = goodInsp.meta?.designResolution?.status === 'OK_TARGET_RESOLUTION'
        && goodInsp.meta?.designResolution?.width === 1700
        && goodInsp.meta?.designResolution?.height === 720;
    const hasSplit = goodInsp.scenes?.scenes?.some((s) => s.viewportLayout === 'left-right-split');
    const hasBundle = goodInsp.bundles?.bundles?.some((b) => b.name === '关卡分包');
    const hasPrefab = goodInsp.prefabs?.prefabs?.some((p) => p.fileName === '玩家角色.prefab');
    const hasScript = goodInsp.scripts?.scripts?.some((s) => s.ccclasses.includes('DemoController'));
    const inspOk = has388 && hasTargetRes && hasSplit && hasBundle && hasPrefab && hasScript;
    add(
        'self.good_fixture_inspector',
        inspOk,
        `3.8.8=${has388}, 1700x720=${hasTargetRes}, split=${hasSplit}, bundle=${hasBundle}, prefab=${hasPrefab}, script=${hasScript}`,
    );

    // 7. bad-project: 100% recall on all 8 static rule families + P0/P1/P2 > 0
    const badVal = validateProject(BAD_FIXTURE);
    const caughtGroups = new Set(badVal.findings.map((f) => f.group || f.rule));
    const missingGroups = EXPECTED_BAD_GROUPS.filter((g) => !caughtGroups.has(g));
    const counts = badVal.counts || { P0: 0, P1: 0, P2: 0 };
    const hasAllPriorities = counts.P0 > 0 && counts.P1 > 0 && counts.P2 > 0;
    add(
        'self.bad_fixture_recall_100',
        missingGroups.length === 0 && hasAllPriorities,
        missingGroups.length === 0 && hasAllPriorities
            ? `已全部命中 8 类规则族（共 ${badVal.findings.length} 条，P0=${counts.P0}, P1=${counts.P1}, P2=${counts.P2}）`
            : `漏检规则族=[${missingGroups.join(', ')}]，P0=${counts.P0}, P1=${counts.P1}, P2=${counts.P2}`,
    );

    // 8. verify-pipeline gates
    const goodPipe = await runVerifyPipeline(GOOD_FIXTURE);
    const badPipe = await runVerifyPipeline(BAD_FIXTURE);
    const badP0Count = badPipe?.counts?.P0 ?? 0;
    const pipeOk = goodPipe?.passed === true && badPipe?.passed === false && badP0Count > 0;
    add(
        'self.verify_pipeline_gates',
        pipeOk,
        `good.passed=${goodPipe?.passed}, bad.passed=${badPipe?.passed}, bad.P0=${badP0Count}`,
    );

    // 9. routing & API accuracy (12 cases)
    const routeRes = checkRoutingAndApiAccuracy();
    add('self.routing_and_api_accuracy', routeRes.ok, routeRes.detail);

    // 10. eval cases integrity (14 cases, regexes compile, valid rule/group names)
    const caseRes = checkEvalCasesIntegrity();
    add('self.eval_cases_integrity', caseRes.ok, caseRes.detail);

    // 11. SKILL.md frontmatter
    const fmRes = checkFrontmatter(path.join(SKILL_ROOT, 'SKILL.md'));
    add('self.skill_frontmatter', fmRes.ok, fmRes.detail);

    // 12. markdown links valid across AGENTS/README/SKILL/knowledge/**/rubric
    const mdFiles = [
        path.join(REPO_ROOT, 'AGENTS.md'),
        path.join(REPO_ROOT, 'README.md'),
        path.join(SKILL_ROOT, 'SKILL.md'),
        ...collectFiles(path.join(SKILL_ROOT, 'knowledge'), ['.md']),
        ...(statIfPresent(path.join(SKILL_ROOT, 'evals', 'rubric.md'))?.isFile()
            ? [path.join(SKILL_ROOT, 'evals', 'rubric.md')]
            : []),
    ].filter((fp) => statIfPresent(fp)?.isFile());

    const brokenLinks = checkMarkdownLinks(mdFiles);
    add(
        'self.markdown_links_valid',
        brokenLinks.length === 0,
        brokenLinks.length === 0 ? `${mdFiles.length} 个文档相对链接全部有效` : `断链：${brokenLinks.join('; ')}`,
    );

    // 13. docs hygiene (0 bare @property + 0 active 4.0/PinK/cocos-cli leaks)
    const { bareProps, activeLeaks } = checkDocsHygiene(mdFiles);
    const hygieneIssues = [];
    if (bareProps.length) hygieneIssues.push(`裸@property(${bareProps.length}): ${bareProps.slice(0, 3).join('; ')}`);
    if (activeLeaks.length) hygieneIssues.push(`旧指令泄漏(${activeLeaks.length}): ${activeLeaks.slice(0, 3).join('; ')}`);
    add(
        'self.docs_hygiene',
        bareProps.length === 0 && activeLeaks.length === 0,
        hygieneIssues.length === 0 ? `${mdFiles.length} 个文档无裸 @property 且无活跃 4.0/PinK/cocos-cli 泄漏` : hygieneIssues.join(' | '),
    );

    // 14. scripts syntax check (recursive including scripts/lib/*.cjs)
    const scriptFiles = collectFiles(path.join(SKILL_ROOT, 'scripts'), ['.cjs']);
    const syntaxFailures = [];
    for (const sf of scriptFiles) {
        const res = spawnSync(process.execPath, ['--check', sf], { encoding: 'utf8', windowsHide: true });
        if (res.status !== 0) {
            syntaxFailures.push(`${toPosix(path.relative(SKILL_ROOT, sf))}: ${(res.stderr || '').trim().split('\n')[0]}`);
        }
    }
    add(
        'self.scripts_syntax_ok',
        syntaxFailures.length === 0,
        syntaxFailures.length === 0 ? `${scriptFiles.length} 个 .cjs 脚本通过 node --check` : syntaxFailures.join('; '),
    );

    const passedCount = checks.filter((c) => c.passed).length;
    return {
        mode: 'self',
        passed: passedCount === checks.length,
        passedCount,
        totalCount: checks.length,
        score: checks.length ? Number((passedCount / checks.length).toFixed(4)) : 0,
        checks,
    };
}

function runGradeEval(caseArg, dirArg) {
    if (!caseArg || !dirArg) {
        throw new Error('--mode grade 必须同时提供 --case <id|all> 与 --dir <submission-dir>');
    }
    const targetDir = fs.realpathSync(path.resolve(dirArg));
    const casesData = readJson(CASES_PATH);
    const allCases = Array.isArray(casesData.cases) ? casesData.cases : [];
    const selected = caseArg === 'all' ? allCases : allCases.filter((c) => c.id === caseArg);
    if (!selected.length) {
        throw new Error(`未找到评测用例：${caseArg}`);
    }

    const scanFiles = collectFiles(targetDir, ['.ts', '.effect', '.scene', '.prefab', '.json']);
    const combinedContent = scanFiles.map((fp) => {
        try { return fs.readFileSync(fp, 'utf8'); } catch { return ''; }
    }).join('\n');

    const valReport = validateProject(targetDir);
    const p0Findings = valReport.findings.filter((f) => f.priority === 'P0');
    const valKeysHit = new Set();
    for (const f of valReport.findings) {
        if (f.rule) valKeysHit.add(f.rule);
        if (f.group) valKeysHit.add(f.group);
    }

    const priorityBreakdown = {
        P0: { total: 0, passed: 0, failed: 0 },
        P1: { total: 0, passed: 0, failed: 0 },
        P2: { total: 0, passed: 0, failed: 0 },
    };
    const checks = [];

    for (const tc of selected) {
        const priority = Object.hasOwn(PRIORITY_RANK, tc.priority) ? tc.priority : 'P1';
        const reqMissing = [];
        for (const pat of tc.required_patterns || []) {
            if (!new RegExp(pat).test(combinedContent)) reqMissing.push(pat);
        }
        const forbHit = [];
        for (const pat of tc.forbidden_patterns || []) {
            if (new RegExp(pat).test(combinedContent)) forbHit.push(pat);
        }
        const ruleViolations = (tc.validator_rules || []).filter((r) => valKeysHit.has(r));
        const p0Blocked = p0Findings.length > 0;

        const passed = reqMissing.length === 0
            && forbHit.length === 0
            && ruleViolations.length === 0
            && !p0Blocked;

        priorityBreakdown[priority].total += 1;
        if (passed) priorityBreakdown[priority].passed += 1;
        else priorityBreakdown[priority].failed += 1;

        const details = [];
        if (p0Blocked) {
            details.push(`存在 P0 阻断项=${[...new Set(p0Findings.map((f) => f.rule))].join(', ')}`);
        }
        if (reqMissing.length) details.push(`缺失模式=${reqMissing.join(' | ')}`);
        if (forbHit.length) details.push(`命中禁用模式=${forbHit.join(' | ')}`);
        if (ruleViolations.length) details.push(`触发校验规则=${ruleViolations.join(', ')}`);

        checks.push({
            id: tc.id,
            title: tc.title,
            category: tc.category,
            priority,
            p0Blocked,
            passed,
            detail: passed ? '全部必需/禁用模式与 P0/校验规则通过' : details.join('；'),
        });
    }

    const passedCount = checks.filter((c) => c.passed).length;
    return {
        mode: 'grade',
        dir: toPosix(targetDir),
        passed: passedCount === checks.length,
        passedCount,
        totalCount: checks.length,
        score: checks.length ? Number((passedCount / checks.length).toFixed(4)) : 0,
        priorityBreakdown,
        validatorSummary: {
            counts: valReport.counts || { P0: p0Findings.length, P1: 0, P2: 0 },
            errorCount: valReport.errorCount,
            warningCount: valReport.warningCount,
            rulesHit: [...new Set(valReport.findings.map((f) => f.rule).filter(Boolean))],
            groupsHit: [...new Set(valReport.findings.map((f) => f.group).filter(Boolean))],
        },
        checks,
    };
}

function runCompare(baselinePath, candidatePath) {
    const base = readJson(path.resolve(baselinePath));
    const cand = readJson(path.resolve(candidatePath));
    const baseMap = new Map((base.checks || []).map((c) => [c.id, c]));
    const candMap = new Map((cand.checks || []).map((c) => [c.id, c]));

    const improved = [];
    const regressions = [];
    const p0Regressions = [];
    const unchangedPass = [];
    const unchangedFail = [];

    for (const [id, cItem] of candMap.entries()) {
        const bItem = baseMap.get(id);
        if (!bItem) continue;
        if (!bItem.passed && cItem.passed) improved.push(id);
        else if (bItem.passed && !cItem.passed) {
            regressions.push(id);
            if (cItem.priority === 'P0' || bItem.priority === 'P0') p0Regressions.push(id);
        } else if (cItem.passed) unchangedPass.push(id);
        else unchangedFail.push(id);
    }

    return {
        mode: 'compare',
        baselineScore: base.score ?? 0,
        candidateScore: cand.score ?? 0,
        delta: Number(((cand.score ?? 0) - (base.score ?? 0)).toFixed(4)),
        improved,
        regressions,
        p0Regressions,
        unchangedPassCount: unchangedPass.length,
        unchangedFailCount: unchangedFail.length,
        passed: regressions.length === 0,
    };
}

function formatResult(res) {
    if (res.mode === 'compare') {
        const lines = [
            `评测对比: ${res.baselineScore} -> ${res.candidateScore} (delta=${res.delta >= 0 ? '+' : ''}${res.delta})`,
            `新增通过 (${res.improved.length}): ${res.improved.join(', ') || '无'}`,
            `发生回归 (${res.regressions.length}): ${res.regressions.join(', ') || '无'}`,
            `保持通过: ${res.unchangedPassCount} | 保持失败: ${res.unchangedFailCount}`,
        ];
        if (res.p0Regressions && res.p0Regressions.length) {
            lines.push(`P0 阻断回归 (${res.p0Regressions.length}): ${res.p0Regressions.join(', ')}`);
        }
        return lines.join('\n');
    }
    const header = res.mode === 'self' ? 'Skill 自检评测' : `用例评分 (${res.dir})`;
    const lines = [`${header}: ${res.passed ? 'PASS' : 'FAIL'} (${res.passedCount}/${res.totalCount}, score=${res.score})`];
    if (res.priorityBreakdown) {
        const pb = res.priorityBreakdown;
        lines.push(`优先级统计: P0=${pb.P0.passed}/${pb.P0.total} | P1=${pb.P1.passed}/${pb.P1.total} | P2=${pb.P2.passed}/${pb.P2.total}`);
    }
    for (const c of res.checks) {
        const tag = c.priority ? `[${c.priority}] ` : '';
        lines.push(`  [${c.passed ? 'PASS' : 'FAIL'}] ${tag}${c.id} - ${c.detail}`);
    }
    return lines.join('\n');
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3.8/scripts/run-evals.cjs [选项]');
    console.log('');
    console.log('模式:');
    console.log('  --mode self                                          运行 14 项技能套件自检与夹具回归（默认）');
    console.log('  --mode grade --case <id|all> --dir <submission-dir>  对提交代码目录评分（含 P0 阻断）');
    console.log('  --mode compare <baseline.json> <candidate.json>      对比两次评测报告并检出回归');
    console.log('');
    console.log('通用选项:');
    console.log('  --out <report.json>  将报告写入 JSON 文件');
    console.log('  --json               以 JSON 输出到标准输出');
    console.log('  -h, --help           显示帮助信息');
    console.log('');
    console.log('退出码: 0 全部通过/无回归 | 1 存在失败或回归 | 2 参数或执行错误');
}

async function main(args = process.argv.slice(2)) {
    const { values, positionals } = parseArgs({
        args,
        options: {
            mode: { type: 'string' },
            case: { type: 'string' },
            dir: { type: 'string' },
            out: { type: 'string' },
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

    const mode = values.mode ?? 'self';
    let result;
    if (mode === 'self') {
        result = await runSelfEval();
    } else if (mode === 'grade') {
        result = runGradeEval(values.case, values.dir);
    } else if (mode === 'compare') {
        if (positionals.length < 2) throw new Error('--mode compare 需要两个 JSON 报告路径：<baseline.json> <candidate.json>');
        result = runCompare(positionals[0], positionals[1]);
    } else {
        throw new Error(`未知模式：${mode}（可选：self|grade|compare）`);
    }

    if (values.out) {
        const outPath = path.resolve(values.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    }

    if (values.json) {
        console.log(JSON.stringify(result, null, 2));
    } else {
        console.log(formatResult(result));
    }
    return result.passed ? 0 : 1;
}

if (require.main === module) {
    Promise.resolve()
        .then(() => main())
        .then((code) => {
            process.exitCode = code;
        })
        .catch((error) => {
            console.error(`评测执行失败: ${error.message}`);
            process.exitCode = 2;
        });
}

module.exports = { runSelfEval, runGradeEval, runCompare, main };

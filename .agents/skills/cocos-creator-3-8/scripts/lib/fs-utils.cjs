'use strict';

const fs = require('node:fs');
const path = require('node:path');

function statIfPresent(filePath) {
    try {
        return fs.statSync(filePath, { throwIfNoEntry: false });
    } catch (error) {
        if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EPERM' || error.code === 'EACCES')) return undefined;
        throw error;
    }
}

function lstatIfPresent(filePath) {
    try {
        return fs.lstatSync(filePath, { throwIfNoEntry: false });
    } catch (error) {
        if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EPERM' || error.code === 'EACCES')) return undefined;
        throw error;
    }
}

function safeRealPath(filePath) {
    const resolved = path.resolve(filePath);
    try {
        return fs.realpathSync(resolved);
    } catch (error) {
        if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EPERM' || error.code === 'EACCES')) {
            return resolved;
        }
        throw error;
    }
}

function toPosix(relPath) {
    return String(relPath).split(path.sep).join('/').replace(/\\/g, '/');
}

function readJsonSafe(filePath) {
    try {
        const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
        return { ok: true, data: JSON.parse(raw) };
    } catch (error) {
        return { ok: false, error: error.message };
    }
}

function writeJsonAtomic(filePath, data, spaces = 2) {
    const target = path.resolve(filePath);
    const dir = path.dirname(target);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(dir, `.${path.basename(target)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
    const payload = `${JSON.stringify(data, null, spaces)}\n`;
    try {
        fs.writeFileSync(tmpPath, payload, 'utf8');
        try {
            fs.renameSync(tmpPath, target);
        } catch (renameErr) {
            if (renameErr && (renameErr.code === 'EPERM' || renameErr.code === 'EEXIST' || renameErr.code === 'EBUSY')) {
                fs.copyFileSync(tmpPath, target);
                fs.unlinkSync(tmpPath);
            } else {
                throw renameErr;
            }
        }
    } catch (error) {
        try {
            if (lstatIfPresent(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
            // Best-effort cleanup
        }
        throw error;
    }
    return target;
}

function walkFiles(rootDir, options = {}) {
    const results = [];
    if (!statIfPresent(rootDir)?.isDirectory()) return results;

    const extensions = Array.isArray(options.extensions) && options.extensions.length
        ? new Set(options.extensions.map((ext) => ext.toLowerCase()))
        : null;
    const skipDirs = options.skipDirs instanceof Set
        ? options.skipDirs
        : (Array.isArray(options.skipDirs) ? new Set(options.skipDirs) : null);
    const skipDotFiles = Boolean(options.skipDotFiles);
    const onFile = typeof options.onFile === 'function' ? options.onFile : null;
    const onDir = typeof options.onDir === 'function' ? options.onDir : null;

    const stack = [rootDir];
    while (stack.length) {
        const dir = stack.pop();
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (skipDotFiles && entry.name.startsWith('.')) continue;
            if (entry.isSymbolicLink()) continue;
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (skipDirs && skipDirs.has(entry.name)) continue;
                if (onDir) onDir(fullPath, entry.name);
                stack.push(fullPath);
            } else if (entry.isFile()) {
                if (extensions) {
                    const lower = entry.name.toLowerCase();
                    let matched = false;
                    for (const ext of extensions) {
                        if (lower.endsWith(ext)) {
                            matched = true;
                            break;
                        }
                    }
                    if (!matched) continue;
                }
                if (onFile) onFile(fullPath, entry.name);
                results.push(fullPath);
            }
        }
    }
    results.sort((a, b) => a.localeCompare(b));
    return results;
}

function lineAtOffset(content, offset) {
    let line = 1;
    const limit = Math.min(offset, content.length);
    for (let i = 0; i < limit; i += 1) {
        if (content.charCodeAt(i) === 10) line += 1;
    }
    return line;
}

/**
 * Strip JS/TS comments while preserving line breaks and string literals
 * so character offsets and line numbers remain identical to source.
 */
function stripCommentsPreserveLines(source) {
    let out = '';
    let i = 0;
    const len = source.length;
    while (i < len) {
        const ch = source[i];
        const next = source[i + 1];

        if (ch === '/' && next === '/') {
            while (i < len && source[i] !== '\n') {
                out += ' ';
                i += 1;
            }
            continue;
        }
        if (ch === '/' && next === '*') {
            out += '  ';
            i += 2;
            while (i < len) {
                if (source[i] === '*' && source[i + 1] === '/') {
                    out += '  ';
                    i += 2;
                    break;
                }
                out += source[i] === '\n' ? '\n' : ' ';
                i += 1;
            }
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') {
            const quote = ch;
            out += ch;
            i += 1;
            while (i < len) {
                const c = source[i];
                out += c;
                i += 1;
                if (c === '\\' && i < len) {
                    out += source[i];
                    i += 1;
                    continue;
                }
                if (c === quote) break;
            }
            continue;
        }
        out += ch;
        i += 1;
    }
    return out;
}

function parseJsonl(text, options = {}) {
    const tolerant = Boolean(options.tolerant);
    const entries = [];
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
            entries.push(JSON.parse(trimmed));
        } catch (error) {
            if (!tolerant) throw error;
        }
    }
    return entries;
}

module.exports = {
    statIfPresent,
    lstatIfPresent,
    safeRealPath,
    toPosix,
    readJsonSafe,
    writeJsonAtomic,
    walkFiles,
    lineAtOffset,
    stripCommentsPreserveLines,
    parseJsonl,
};

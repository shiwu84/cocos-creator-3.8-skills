#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { parseArgs } = require('node:util');

const MIME_TYPES = Object.freeze({
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.cjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.wasm': 'application/wasm',
    '.bin': 'application/octet-stream',
    '.cconb': 'application/octet-stream',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.ogg': 'audio/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.atlas': 'text/plain; charset=utf-8',
    '.fnt': 'text/plain; charset=utf-8',
    '.plist': 'application/xml; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
});

function isUnderRoot(root, file) {
    const relative = path.relative(root, file);
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function serveFiles(root) {
    const origin = fs.realpathSync(root);
    return http.createServer((request, response) => {
        try {
            if (request.method !== 'GET' && request.method !== 'HEAD') {
                response.writeHead(405, { Allow: 'GET, HEAD', 'Content-Length': 0 }).end();
                return;
            }
            const parsedUrl = new URL(request.url || '/', 'http://127.0.0.1');
            const pathname = decodeURIComponent(parsedUrl.pathname);
            if (pathname.includes('\0')) throw new Error('Invalid path');

            const targetPath = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
            const candidate = path.resolve(origin, `.${targetPath}`);
            if (!isUnderRoot(origin, candidate)) throw new Error('Path traversal blocked');

            if (pathname === '/favicon.ico' && !fs.lstatSync(candidate, { throwIfNoEntry: false })) {
                response.writeHead(204).end();
                return;
            }

            const realFile = fs.realpathSync(candidate);
            const info = fs.statSync(realFile);
            if (!isUnderRoot(origin, realFile) || !info.isFile()) throw new Error('Not a regular file');

            const contentType = MIME_TYPES[path.extname(realFile).toLowerCase()] ?? 'application/octet-stream';
            response.writeHead(200, {
                'Content-Type': contentType,
                'Content-Length': info.size,
                'Cache-Control': 'no-store',
            });
            if (request.method === 'HEAD') {
                response.end();
            } else {
                fs.createReadStream(realFile).on('error', () => response.destroy()).pipe(response);
            }
        } catch {
            response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
        }
    });
}

function printHelp() {
    console.log('用法: node .agents/skills/cocos-creator-3-8/scripts/serve-web.cjs --dir <build-dir> [--port <port>] [--help]');
    console.log('');
    console.log('选项:');
    console.log('  --dir <build-dir>  Cocos Creator 3.8.8 Web 构建输出目录（如 build/web-mobile 或 build/web-desktop）');
    console.log('  --port <port>      本地监听端口（默认 8765，允许 0 自动分配空闲端口）');
    console.log('  -h, --help         显示帮助信息');
    console.log('');
    console.log('说明: 仅绑定 127.0.0.1 回环地址，用于本地预览与验证 Web 构建产物。');
    console.log('退出码: 0 正常退出 | 1 监听错误 | 2 参数或目录错误');
}

function main(args = process.argv.slice(2)) {
    const { values } = parseArgs({
        args,
        options: {
            dir: { type: 'string' },
            port: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: true,
    });
    if (values.help) {
        printHelp();
        return 0;
    }
    if (!values.dir) throw new Error('--dir 必须指定已构建的 Web 目录');

    const root = fs.realpathSync(values.dir);
    if (!fs.statSync(root).isDirectory()) throw new Error(`无效的构建目录：${root}`);

    const port = Number(values.port ?? 8765);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`无效端口：${values.port}（允许 0-65535）`);
    }

    const server = serveFiles(root);
    server.on('error', error => {
        console.error(`服务器启动失败: ${error.message}`);
        process.exitCode = 1;
    });
    server.listen(port, '127.0.0.1', () => {
        const address = server.address();
        console.log(`http://127.0.0.1:${address.port}/`);
    });

    const shutdown = () => {
        server.close(() => { process.exitCode = 0; });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return 0;
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`启动失败: ${error.message}`);
        process.exitCode = 2;
    }
}

module.exports = { serveFiles, main };

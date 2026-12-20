#!/usr/bin/env node
// 本地静态预览（只监听 127.0.0.1，仅用于开发检查；不是部署服务）。
// 用法：npm run preview -- [--port 4173] [--host 127.0.0.1] [--dir dist]
// 行为：目录自动找 index.html；目录地址缺少结尾斜杠时 301 到带斜杠地址；其余找不到的一律 404。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
};

function sendText(res, status, text, headers = {}) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

/**
 * 创建预览服务器（不自动 listen，便于测试/嵌入）。
 *
 * @param {{root: string}} options
 * @returns {http.Server}
 */
export function createPreviewServer({ root }) {
  const rootReal = fs.realpathSync(root);

  return http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, '405 Method Not Allowed\n', { Allow: 'GET, HEAD' });
        return;
      }
      let url;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        sendText(res, 400, '400 Bad Request\n');
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        sendText(res, 400, '400 Bad Request\n');
        return;
      }
      if (pathname.includes('\0') || pathname.includes('\\')) {
        sendText(res, 400, '400 Bad Request\n');
        return;
      }

      // 以 / 开头的路径：去掉开头的空段与表示目录的结尾空段；其余空段（//）、. 、.. 一律拒绝。
      const segments = pathname.split('/');
      if (segments[0] === '') segments.shift();
      if (segments.length > 0 && segments[segments.length - 1] === '') segments.pop();
      if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
        sendText(res, 404, '404 Not Found\n');
        return;
      }
      const target = segments.length === 0 ? rootReal : path.resolve(rootReal, ...segments);
      // 双保险：不允许任何路径逃出预览根目录。
      if (target !== rootReal && !target.startsWith(rootReal + path.sep)) {
        sendText(res, 404, '404 Not Found\n');
        return;
      }

      let stat;
      try {
        stat = fs.statSync(target);
      } catch {
        sendText(res, 404, '404 Not Found\n');
        return;
      }

      let file = target;
      if (stat.isDirectory()) {
        if (!pathname.endsWith('/')) {
          res.writeHead(301, { Location: `${url.pathname}/${url.search}` });
          res.end();
          return;
        }
        file = path.join(target, 'index.html');
        try {
          stat = fs.statSync(file);
          if (!stat.isFile()) throw new Error('not a file');
        } catch {
          sendText(res, 404, '404 Not Found\n');
          return;
        }
      } else if (!stat.isFile()) {
        sendText(res, 404, '404 Not Found\n');
        return;
      }

      const headers = {
        'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': stat.size,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
      };
      res.writeHead(200, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(file);
      stream.on('error', () => {
        res.destroy();
      });
      stream.pipe(res);
    } catch (error) {
      if (!res.headersSent) sendText(res, 500, '500 Internal Server Error\n');
      else res.destroy();
    }
  });
}

function main() {
  let values;
  try {
    ({ values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        port: { type: 'string' },
        host: { type: 'string', default: '127.0.0.1' },
        dir: { type: 'string' },
      },
      allowPositionals: false,
      strict: true,
    }));
  } catch (error) {
    console.error(`参数错误：${error.message}\n用法：npm run preview -- [--port 4173] [--host 127.0.0.1] [--dir dist]`);
    process.exitCode = 2;
    return;
  }

  const root = path.resolve(REPO_ROOT, values.dir ?? 'dist');
  const port = Number(values.port ?? process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('参数错误：--port 必须是 0–65535 的整数');
    process.exitCode = 2;
    return;
  }
  if (values.host !== '127.0.0.1' && values.host !== 'localhost') {
    console.error('为安全起见，预览服务器只监听 127.0.0.1（或 localhost）。');
    process.exitCode = 2;
    return;
  }
  try {
    if (!fs.statSync(root).isDirectory()) throw new Error('not a directory');
  } catch {
    console.error(`预览目录不存在：${root}。请先运行 npm run build。`);
    process.exitCode = 1;
    return;
  }

  const server = createPreviewServer({ root });
  server.on('error', (error) => {
    console.error(`预览服务器启动失败：${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, values.host === 'localhost' ? '127.0.0.1' : values.host, () => {
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : port;
    console.log(`本地预览：http://127.0.0.1:${actualPort}/（按 Ctrl+C 停止；仅用于本地检查，不是部署服务）`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

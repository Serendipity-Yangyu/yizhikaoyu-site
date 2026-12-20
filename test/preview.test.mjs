// 本地预览服务器（scripts/preview.mjs）的最小验证：只连 127.0.0.1 回环地址，完全离线可跑。

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createPreviewServer } from '../scripts/preview.mjs';
import { cleanupTemps, tempDir, writeFixtureFiles } from './helpers/env.mjs';

let server;
let base;

before(async () => {
  const root = path.join(tempDir(), 'dist');
  writeFixtureFiles(root, {
    'index.html': '<!DOCTYPE html><p>合成首页 PREVIEW_HOME</p>',
    'timeline/index.html': '<p>合成时间线 PREVIEW_TIMELINE</p>',
    'timeline/demo/index.html': '<p>合成节点 PREVIEW_ENTRY</p>',
    'chapters/guide/index.html': '<p>合成章节 PREVIEW_CHAPTER</p>',
    'assets/site.css': 'body { color: #111; }',
    'assets/site.js': 'export const preview = true;',
    'media/photo.jpg': 'synthetic-bytes',
    'media/empty/.keep': '',
  });
  server = createPreviewServer({ root });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  cleanupTemps();
});

test('目录地址返回 index.html；深层链接可直接访问', async () => {
  for (const [url, marker, type] of [
    ['/', 'PREVIEW_HOME', 'text/html'],
    ['/timeline/', 'PREVIEW_TIMELINE', 'text/html'],
    ['/timeline/demo/', 'PREVIEW_ENTRY', 'text/html'],
    ['/chapters/guide/', 'PREVIEW_CHAPTER', 'text/html'],
  ]) {
    const response = await fetch(base + url);
    assert.equal(response.status, 200, url);
    assert.match(response.headers.get('content-type') ?? '', new RegExp(`^${type}`));
    assert.match(await response.text(), new RegExp(marker));
  }
  const direct = await fetch(base + '/timeline/demo/index.html');
  assert.equal(direct.status, 200);
  assert.match(await direct.text(), /PREVIEW_ENTRY/);
});

test('目录地址缺少结尾斜杠时 301 到带斜杠地址（保留查询串）', async () => {
  const a = await fetch(base + '/timeline', { redirect: 'manual' });
  assert.equal(a.status, 301);
  assert.equal(a.headers.get('location'), '/timeline/');
  const b = await fetch(base + '/timeline/demo?from=test', { redirect: 'manual' });
  assert.equal(b.status, 301);
  assert.equal(b.headers.get('location'), '/timeline/demo/?from=test');
});

test('静态资源按扩展名返回 Content-Type；HEAD 无正文；不支持的方法返回 405', async () => {
  const css = await fetch(base + '/assets/site.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') ?? '', /^text\/css/);
  assert.equal(await css.text(), 'body { color: #111; }');

  const image = await fetch(base + '/media/photo.jpg');
  assert.equal(image.status, 200);
  assert.match(image.headers.get('content-type') ?? '', /^image\/jpeg/);

  const js = await fetch(base + '/assets/site.js');
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') ?? '', /^text\/javascript/);

  const head = await fetch(base + '/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const post = await fetch(base + '/', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});

test('不存在的路径/没有 index.html 的目录返回 404；不提供目录列表', async () => {
  for (const url of ['/nope/', '/timeline/missing/', '/chapters/missing/', '/media/', '/assets/nope.css', '/timeline/demo/extra/']) {
    const response = await fetch(base + url);
    assert.equal(response.status, 404, url);
    assert.match(response.headers.get('content-type') ?? '', /^text\/plain/);
    assert.match(await response.text(), /404 Not Found/);
  }
});

test('拒绝路径穿越、反斜杠、空字节与畸形编码，不泄露预览根目录之外的文件', async () => {
  for (const url of [
    '/%2e%2e/package.json',
    '/..%2fpackage.json',
    '/timeline/%2e%2e/%2e%2e/package.json',
    '/%5c..%5cpackage.json',
    '/media/photo.jpg%00.css',
  ]) {
    const response = await fetch(base + url);
    assert.ok([400, 404].includes(response.status), `${url} 应被拒绝，实际 ${response.status}`);
    const body = await response.text();
    assert.equal(body.includes('"dependencies"'), false, `${url} 不应返回仓库文件`);
    assert.equal(body.includes('PREVIEW_HOME'), false);
  }
});

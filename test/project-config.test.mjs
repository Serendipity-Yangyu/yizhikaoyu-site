// 工程配置（package / 锁文件 / Node 版本 / Netlify / gitignore）的静态检查。

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('package.json：ESM、engines、scripts 与两个精确生产依赖；package-lock 与之一致且只有 npm 这一种锁文件', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.engines.node, '>=24.22.3 <25');
  assert.equal(pkg.scripts.build, 'node scripts/build.mjs');
  assert.equal(pkg.scripts.test, 'node --test test/*.test.mjs');
  assert.equal(pkg.scripts.preview, 'node scripts/preview.mjs');
  assert.deepEqual(pkg.dependencies, { 'markdown-it': '15.1.1', yaml: '2.9.1' });
  assert.equal(pkg.devDependencies, undefined, '不引入额外开发/测试依赖');
  assert.equal(Object.keys(pkg.dependencies).length, 2, '只允许 markdown-it 与 yaml 两个生产依赖');

  // 锁文件必须是 npm 真实生成、与 package.json 一致
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.name, pkg.name);
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
  assert.equal(lock.packages[''].engines.node, pkg.engines.node);
  assert.equal(lock.packages['node_modules/markdown-it'].version, '15.1.1');
  assert.equal(lock.packages['node_modules/yaml'].version, '2.9.1');
  assert.equal(typeof lock.packages['node_modules/markdown-it'].integrity, 'string');
  assert.equal(typeof lock.packages['node_modules/yaml'].integrity, 'string');
  for (const otherLock of ['yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb']) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, otherLock)), false, `不应存在第二种锁文件 ${otherLock}`);
  }
});

test('.nvmrc 与 netlify.toml：Node 24.22.3、npm run build、publish = dist', () => {
  assert.equal(read('.nvmrc').trim(), '24.22.3');
  const netlify = read('netlify.toml');
  assert.match(netlify, /^\[build\]\s*$/m);
  assert.match(netlify, /^\s*command\s*=\s*"npm run build"\s*$/m);
  assert.match(netlify, /^\s*publish\s*=\s*"dist"\s*$/m);
  assert.match(netlify, /^\[build\.environment\]\s*$/m);
  assert.match(netlify, /^\s*NODE_VERSION\s*=\s*"24\.22\.3"\s*$/m);
  // 只是配置，注释里已注明未在 Netlify 实测；不含任何部署/后台凭据
  assert.equal(/NETLIFY_AUTH_TOKEN|NETLIFY_SITE_ID=[A-Za-z0-9]/.test(netlify), false);
});

test('.gitignore：覆盖依赖、产物、私有草稿与临时文件，同时不忽略模板/夹具/.gitkeep', () => {
  const ignore = read('.gitignore').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  for (const expected of [
    'node_modules/',
    'dist/',
    'coverage/',
    '.netlify/',
    'drafts/',
    'private/',
    'local-private/',
    '**/_drafts/',
    '**/_private/',
    '*.private.md',
    '*.draft.md',
    '.env',
    '.env.*',
    '.dist.tmp-*/',
  ]) {
    assert.ok(ignore.includes(expected), `.gitignore 应包含 ${expected}`);
  }
  // 不能有会误忽略发布输入或测试夹具/模板的规则
  for (const pattern of ignore) {
    assert.equal(/^(\*\*\/)?(content|public|test|docs|src)(\/|$)/.test(pattern.replace(/^!/, '')), false, `不应忽略源码/内容目录：${pattern}`);
    assert.equal(/\.gitkeep|_templates|fixtures/.test(pattern), false, `不应忽略 .gitkeep/_templates/fixtures：${pattern}`);
  }
});

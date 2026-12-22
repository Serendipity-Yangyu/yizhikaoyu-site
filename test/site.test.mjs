// 生产静态站点的离线测试：真实 site/ → 构建 dist → 输出白名单 / 页面契约 / 链接 / 隐私元信息 / 失败语义。

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cleanupTemps, hashTree, listAllFiles, tempDir, writeFixtureFiles } from './helpers/env.mjs';
import { buildStaticSite, StaticSiteBuildError } from '../scripts/lib/static-site.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIR = path.join(REPO_ROOT, 'site');
const BUILD_CLI = path.join(REPO_ROOT, 'scripts', 'build.mjs');
const PAGES = ['index.html', 'answer.html', 'timeline.html', 'gift.html'];

after(cleanupTemps);

function runBuild(args, timeoutMs = 60000) {
  const result = spawnSync(process.execPath, [BUILD_CLI, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function read(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
}

function buildOutput() {
  const out = path.join(tempDir(), 'dist');
  const result = runBuild(['--out', out]);
  assert.equal(result.status, 0, `构建应成功：\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`);
  assert.equal(result.stderr, '');
  return { out, result };
}

/** 解析站内相对 href/src，确认每个目标都在产物内；带查询串的受保护页面必须带 passed=1。 */
function assertLocalReferences(root, files, context) {
  const fileSet = new Set(files);
  for (const rel of files.filter((file) => file.endsWith('.html'))) {
    const html = read(root, rel);
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const match of html.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      const ref = match[1];
      assert.ok(ref.length > 0, `${context} ${rel} 存在空引用`);
      if (ref.startsWith('#')) {
        assert.ok(ids.has(ref.slice(1)), `${context} ${rel} 的锚点 ${ref} 没有对应 id`);
        continue;
      }
      assert.equal(/^(?:https?:)?\/\//i.test(ref), false, `${context} ${rel} 出现外部引用 ${ref}`);
      const [withoutHash, hash] = ref.split('#');
      const [file, query] = withoutHash.split('?');
      assert.ok(fileSet.has(file), `${context} ${rel} 引用了产物中不存在的文件 ${ref}`);
      if (hash) assert.ok(ids.has(hash), `${context} ${rel} 的锚点 ${hash} 不存在`);
      if (file === 'timeline.html' || file === 'gift.html') {
        assert.ok((query ?? '').split('&').includes('passed=1'), `${context} ${rel} 的受保护页面链接缺少 passed=1：${ref}`);
      }
    }
    for (const match of html.matchAll(/\bsrcset="([^"]*)"/g)) {
      for (const candidate of match[1].split(',')) {
        const ref = candidate.trim().split(/\s+/)[0];
        assert.ok(fileSet.has(ref), `${context} ${rel} 的 srcset 引用了不存在的文件 ${ref}`);
      }
    }
  }
}

const built = buildOutput();
const sourceFiles = listAllFiles(SITE_DIR);
const builtFiles = listAllFiles(built.out);

test('默认构建成功：4 个页面、可重复，产物与 site/ 白名单一一对应，不含内部文档/脚本/Markdown', () => {
  assert.match(built.result.stdout, /构建完成：4 个页面、\d+ 个文件/);
  for (const page of PAGES) assert.ok(built.result.stdout.includes(page), `摘要应列出 ${page}`);
  assert.deepEqual(builtFiles, sourceFiles);
  for (const file of builtFiles) {
    assert.equal(file.endsWith('.md'), false, `不应发布 Markdown：${file}`);
    assert.equal(/^(?:test|scripts|src|docs|node_modules)\//.test(file), false, `不应发布源码/测试/文档：${file}`);
    assert.equal(/^\./.test(file.split('/').pop()), false, `不应发布点文件：${file}`);
  }
  const againOut = path.join(tempDir(), 'dist');
  const second = runBuild(['--out', againOut, '--quiet']);
  assert.equal(second.status, 0);
  assert.equal(second.stdout, '');
  assert.deepEqual(hashTree(againOut), hashTree(built.out), '两次构建产物应逐字节一致');
  for (const rel of sourceFiles) {
    assert.deepEqual(
      fs.readFileSync(path.join(built.out, ...rel.split('/'))),
      fs.readFileSync(path.join(SITE_DIR, ...rel.split('/'))),
      `${rel} 应逐字节复制`,
    );
  }
});

test('四页元信息：中文 lang、doctype、恰好一条 noindex, nofollow；无外部 URL、无外链样式/脚本', () => {
  assert.deepEqual(builtFiles.filter((file) => file.endsWith('.html')), [...PAGES].sort());
  for (const page of PAGES) {
    const html = read(built.out, page);
    assert.match(html, /^\s*<!doctype html>/i, `${page} 应以 doctype 开头`);
    assert.match(html, /<html\b[^>]*\blang="zh-CN"/, `${page} 缺少 zh-CN`);
    const robots = [...html.matchAll(/<meta\b[^>]*name="robots"[^>]*>/gi)].map((m) => m[0]);
    assert.equal(robots.length, 1, `${page} 应恰好有一条 robots 元信息`);
    assert.match(robots[0], /content="noindex, nofollow"/);
    assert.equal(/https?:\/\//i.test(html), false, `${page} 不应包含外部 URL`);
    assert.equal(/<script\b[^>]*\bsrc="(?:https?:)?\/\//i.test(html), false, `${page} 不应外链脚本`);
    assert.equal(/<link\b[^>]*\bhref="(?:https?:)?\/\//i.test(html), false, `${page} 不应外链样式或图标`);
  }
  const robotsTxt = read(built.out, 'robots.txt');
  assert.match(robotsTxt, /User-agent:\s*\*/);
  assert.match(robotsTxt, /Disallow:\s*\//);
  const headers = read(built.out, '_headers');
  assert.match(headers, /X-Robots-Tag:\s*noindex, nofollow/);
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
});

test('页面内容契约：新标题/按钮/问题/答案、数据驱动的交错卡片、礼物入口与落款；旧副标语和导航不存在', () => {
  const home = read(built.out, 'index.html');
  assert.match(home, /<title>天色渐晚，故事伊始｜Serendipity<\/title>/);
  assert.ok(home.includes('天色渐晚，故事伊始'));
  assert.equal(home.includes('把值得记住的时刻'), false);
  assert.equal(home.includes('故事未完'), false);
  assert.equal(home.includes('翻开时间线'), false);
  assert.ok(home.includes('href="answer.html"'));
  assert.ok(home.includes('你要的原创'));
  assert.equal(/class="site-nav"/.test(home), false);
  assert.equal(/向下读/.test(home), false);

  const answer = read(built.out, 'answer.html');
  assert.ok(answer.includes('我说过，<br>什么才是最重要的？'));
  assert.ok(answer.includes('placeholder="写下你的答案"'));
  assert.match(answer, /id="answerResponse" hidden/);
  assert.match(answer, /id="continueLink" href="timeline\.html\?passed=1"/);
  assert.equal(/<article\b|<ol\b|从初识|十二月初/.test(answer), false, '回答页初始结构不应含正文/时间线');
  const answerJs = read(built.out, 'answer.js');
  assert.match(answerJs, /new Set\(\['自己', '我自己'\]\)/);
  assert.match(answerJs, /panel\.hidden = true/);
  assert.match(answerJs, /input\.select\(\)/);
  assert.equal(/\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\b/.test(answerJs), false);

  const timeline = read(built.out, 'timeline.html');
  assert.ok(timeline.includes('id="timeline-track"'));
  assert.ok(timeline.includes('src="timeline.js"'));
  assert.equal((timeline.match(/<article class="tl-card/g) ?? []).length, 0, '时间线 HTML 不应再硬编码卡片');
  assert.equal(timeline.includes('<h2>初识</h2>'), false, '卡片文案应在时间线数据文件里，而不是 HTML 里');
  assert.ok(timeline.includes('id="timeline-heading"'));
  assert.ok(timeline.includes('从初识，到一份心意'));
  assert.ok(timeline.includes('href="gift.html?passed=1"'), '页脚礼物入口应带 passed=1');
  assert.equal(timeline.includes('把值得记住的时刻'), false);
  assert.equal(/class="gift-branch"/.test(timeline), false);
  assert.equal(/class="cover cover--timeline"/.test(timeline), false, '时间线页不应再有整屏湖景页首');

  const dataSource = read(built.out, 'timeline-data.js');
  const sandbox = { window: {} };
  vm.runInNewContext(dataSource, sandbox, { filename: 'timeline-data.js' });
  const cards = sandbox.window.TIMELINE_CARDS;
  assert.ok(Array.isArray(cards), '数据文件应定义 TIMELINE_CARDS 数组');
  assert.ok(cards.length >= 1, '数据文件应至少有一张时间线卡片');
  assert.ok(cards.every((card) => card && typeof card === 'object' && typeof card.title === 'string' && card.title.trim().length > 0));
  const giftEntries = cards.filter((card) => card.featured === true && card.link);
  assert.ok(giftEntries.length >= 1, '应至少有一张带入口的高亮卡片');
  assert.ok(giftEntries.some((card) => card.link.href === 'gift.html?passed=1' && typeof card.link.text === 'string' && card.link.text.trim().length > 0));
  const timelineJs = read(built.out, 'timeline.js');
  assert.match(timelineJs, /getElementById\('timeline-track'\)/);
  assert.match(timelineJs, /script\.src = 'timeline-data\.js'/);
  assert.match(timelineJs, /document\.createTextNode/);
  assert.match(timelineJs, /safeHref/);

  const gift = read(built.out, 'gift.html');
  assert.ok(gift.includes('从一个问题，'));
  assert.ok(gift.includes('有些心意，改过四遍'));
  assert.ok(gift.includes('closing-letter__sign'));
  assert.equal(gift.includes('把值得记住的时刻'), false);
  assert.equal((gift.match(/href="timeline\.html\?passed=1"/g) ?? []).length >= 2, true);
  assert.equal(/class="site-nav"/.test(gift), false);
  assert.equal(/向下读/.test(gift), false);

  const gate = read(built.out, 'gate.js');
  assert.match(gate, /get\('passed'\) === '1'/);
  assert.match(gate, /location\.replace\('answer\.html'\)/);
  assert.match(gate, /classList\.remove\('is-gated'\)/);
});

test('全部站内引用可解析、仅相对路径、受保护页面链接全带 passed=1；页面脚本与本地预览兼容', () => {
  assertLocalReferences(built.out, builtFiles, '生产产物');
  for (const page of PAGES) {
    const html = read(built.out, page);
    assert.equal(/<script[^>]*\btype="module"/.test(html), false, `${page} 不应依赖 ESM 模块加载，file:// 可直接双击`);
    assert.equal(/@import\s+url/i.test(html), false);
  }
  const css = read(built.out, 'styles.css');
  assert.equal(/@import\b/i.test(css), false, '样式不应 @import');
  assert.equal(/url\(\s*["']?(?:https?:)?\/\//i.test(css), false, '样式不应引用外部资源');
  assert.match(css, /url\("assets\/lake\.jpg"\)/);
  assert.equal(fs.statSync(path.join(built.out, 'assets', 'lake.jpg')).size > 100_000, true);
  assert.equal(fs.statSync(path.join(built.out, 'assets', 'lake-960.jpg')).size > 30_000, true);
});

test('构建配置：Netlify 保持 npm run build/publish dist，Pretty URLs 关闭；package 脚本与 Node 版本一致', () => {
  const pkg = JSON.parse(read(REPO_ROOT, 'package.json'));
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.engines.node, '>=24.22.3 <25');
  assert.equal(pkg.scripts.build, 'node scripts/build.mjs');
  assert.equal(pkg.scripts.test, 'node --test test/*.test.mjs');
  assert.equal(pkg.scripts.preview, 'node scripts/preview.mjs');
  assert.equal(read(REPO_ROOT, '.nvmrc').trim(), '24.22.3');
  const netlify = read(REPO_ROOT, 'netlify.toml');
  assert.match(netlify, /\[build\]/);
  assert.match(netlify, /command\s*=\s*"npm run build"/);
  assert.match(netlify, /publish\s*=\s*"dist"/);
  assert.match(netlify, /\[build\.processing\.html\]/);
  assert.match(netlify, /pretty_urls\s*=\s*false/);
  assert.match(netlify, /\[build\.environment\]/);
  assert.match(netlify, /NODE_VERSION\s*=\s*"24\.22\.3"/);
  assert.equal(/NETLIFY_AUTH_TOKEN|NETLIFY_SITE_ID=[A-Za-z0-9]/.test(netlify), false);
});

test('安全失败：危险 --out 被拒绝；site 校验失败时保留旧产物且不产生半成品', async () => {
  const refusal = runBuild(['--out', REPO_ROOT]);
  assert.equal(refusal.status, 1);
  assert.match(refusal.stderr, /输出目录不安全/);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'index.html')), false, '仓库根不应出现 index.html');

  const fakeRepo = tempDir();
  fs.mkdirSync(path.join(fakeRepo, 'site'), { recursive: true });
  fs.cpSync(SITE_DIR, path.join(fakeRepo, 'site'), { recursive: true });
  const fakeOut = path.join(fakeRepo, 'dist');
  fs.mkdirSync(fakeOut, { recursive: true });
  writeFixtureFiles(fakeOut, { 'old-marker.txt': 'existing output must survive a failed build' });
  // 故意移除 noindex 元信息，构建应拒绝且保留旧的 dist 文件。
  const badIndex = path.join(fakeRepo, 'site', 'index.html');
  fs.writeFileSync(badIndex, fs.readFileSync(badIndex, 'utf8').replace(/^.*name="robots".*\r?\n/m, ''), 'utf8');
  await assert.rejects(
    () => buildStaticSite({ repoRoot: fakeRepo, sourceDir: 'site', outDir: 'dist' }),
    (error) => error instanceof StaticSiteBuildError && /noindex/.test(error.message),
  );
  assert.equal(fs.existsSync(path.join(fakeOut, 'old-marker.txt')), true, '失败的构建不应清空旧产物');
  assert.equal(fs.existsSync(path.join(fakeOut, 'index.html')), false, '失败的构建不应留下半成品');
  assert.equal(fs.readdirSync(fakeRepo).some((name) => name.startsWith('.dist.tmp-')), false, '失败后应清理暂存目录');
});

test('时间线数据文件是可选的：删除或清空 timeline-data.js 后仍可构建，构建本身不要求它存在', async () => {
  const fakeRepo = tempDir();
  fs.mkdirSync(path.join(fakeRepo, 'site'), { recursive: true });
  fs.cpSync(SITE_DIR, path.join(fakeRepo, 'site'), { recursive: true });
  const dataFile = path.join(fakeRepo, 'site', 'timeline-data.js');
  fs.rmSync(dataFile);

  const withoutData = await buildStaticSite({ repoRoot: fakeRepo, sourceDir: 'site', outDir: 'dist' });
  assert.ok(withoutData.pages.includes('timeline.html'));
  assert.equal(withoutData.files.includes('timeline-data.js'), false);
  assert.equal(fs.existsSync(path.join(fakeRepo, 'dist', 'timeline-data.js')), false);
  assert.equal(fs.existsSync(path.join(fakeRepo, 'dist', 'timeline.js')), true, '渲染器仍应发布');

  fs.writeFileSync(dataFile, '', 'utf8');
  const withEmpty = await buildStaticSite({ repoRoot: fakeRepo, sourceDir: 'site', outDir: 'dist' });
  assert.equal(withEmpty.files.includes('timeline-data.js'), true);
  assert.equal(fs.statSync(path.join(fakeRepo, 'dist', 'timeline-data.js')).size, 0, '空数据文件应原样发布，页面在浏览器里留白');
});

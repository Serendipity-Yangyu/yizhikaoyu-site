// 构建集成测试：通过真实 CLI 子进程（node scripts/build.mjs）与合成夹具验证产物、路由、失败语义与可重复性。
// 不访问网络，不使用生产模板/生产样式；模板与资源全部来自 test/fixtures。

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanupTemps, hashTree, listAllFiles, tempDir, writeFixtureFiles } from './helpers/env.mjs';
import { FIXTURE_SITE, FIXTURES, REPO_ROOT, fixtureArgs, runBuild } from './helpers/build.mjs';

after(cleanupTemps);

const FIXTURE_ASSETS = path.join(FIXTURES, 'assets');
const FIXTURE_TEMPLATES = path.join(FIXTURES, 'templates');
const REAL_CLIENT = path.join(REPO_ROOT, 'src', 'client');

const TIMELINE_SLUGS = ['dawn', 'first-chapter-node', 'second-chapter-node', 'later', 'undated-b', 'undated-a'];
const CHAPTER_SLUGS = ['first-chapter', 'second-chapter'];

function argsFor({ content, publicDir, templates, assets, client, out }) {
  return [
    '--content',
    content,
    '--public',
    publicDir,
    '--templates',
    templates,
    '--assets',
    assets,
    '--client',
    client,
    '--out',
    out,
  ];
}

function read(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
}

function decodeHtml(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** 收集 HTML 中所有 href/src 引用，并确认都能在当前产物里解析（路由、资源、锚点）。 */
function assertInternalReferencesResolve(distRoot, files) {
  const fileSet = new Set(files);
  for (const rel of files.filter((file) => file.endsWith('.html'))) {
    const html = read(distRoot, rel);
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
    for (const match of html.matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      const ref = decodeHtml(match[1]);
      assert.ok(ref.length > 0, `${rel} 存在空的 href/src`);
      if (ref.startsWith('#')) {
        assert.ok(ids.has(ref.slice(1)), `${rel} 的锚点 ${ref} 没有对应 id`);
      } else if (ref.startsWith('/')) {
        const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
        let target = clean.slice(1);
        if (clean.endsWith('/')) target += 'index.html';
        assert.ok(fileSet.has(target), `${rel} 引用了不存在的站内目标 ${ref}（期望文件 ${target}）`);
      } else {
        assert.fail(`${rel} 出现了非站内绝对路径的引用：${ref}`);
      }
    }
  }
}

/** 扫描产物文本：不得有外链 URL、第三方资源、分析/埋点或旧旅行模板假内容。 */
function assertCleanOutput(distRoot, files) {
  const forbidden = [
    [/https?:\/\//i, '外链 URL'],
    [/\/\/(?:fonts|images|cdn|www)\./i, '协议相对外部资源'],
    [/fonts\.googleapis|fonts\.gstatic|images\.unsplash|unsplash\.com/i, '第三方字体/图片'],
    [/google-analytics|googletagmanager|gtag\s*\(|plausible|mixpanel|segment\.io|hotjar|clarity\.ms/i, '分析/埋点'],
    [/@import\s+(?:url\()?\s*["']?https?:/i, '远程 @import'],
    [/旅途拾光|旅行日记|四季行记|旅行影像|光影图集|Travel Journal|南岛公路旅行|旅行视频|巴厘岛|马尔代夫|圣托里尼|目的地/i, '旧旅行模板假内容'],
  ];
  for (const rel of files) {
    const text = read(distRoot, rel);
    for (const [pattern, label] of forbidden) {
      assert.equal(pattern.test(text), false, `${rel} 命中禁止内容（${label}）：${pattern}`);
    }
  }
}

// ───────────────────────────── 先完整构建一次合成夹具站点 ─────────────────────────────

const builtRoot = tempDir();
const builtOut = path.join(builtRoot, 'dist');
const first = runBuild(fixtureArgs(builtOut));
assert.equal(first.status, 0, `首次夹具构建应成功：\nSTDOUT:\n${first.stdout}\nSTDERR:\n${first.stderr}`);
assert.equal(first.stderr, '');
const builtFiles = listAllFiles(builtOut);

test('合成夹具构建成功并生成四类固定路由', () => {
  const expectedPages = [
    'index.html',
    'timeline/index.html',
    ...TIMELINE_SLUGS.map((slug) => `timeline/${slug}/index.html`),
    ...CHAPTER_SLUGS.map((slug) => `chapters/${slug}/index.html`),
  ];
  for (const rel of expectedPages) {
    assert.ok(builtFiles.includes(rel), `缺少页面 ${rel}`);
    const html = read(builtOut, rel);
    assert.match(html, /^<!DOCTYPE html>/i);
    assert.match(html, /<\/html>\s*$/);
  }
  assert.equal(builtFiles.filter((file) => file.endsWith('.html')).length, expectedPages.length);
  assert.match(first.stdout, /构建完成：10 个页面/);
});

test('产物白名单：只含页面 HTML、assets/**、client/**、media/**；不含模板/源码/测试/文档/Markdown/夹具', () => {
  const expected = new Set([
    'index.html',
    'timeline/index.html',
    ...TIMELINE_SLUGS.map((slug) => `timeline/${slug}/index.html`),
    ...CHAPTER_SLUGS.map((slug) => `chapters/${slug}/index.html`),
  ]);
  const fixtureAssetFiles = listAllFiles(FIXTURE_ASSETS).filter((rel) => !rel.split('/').some((segment) => segment.startsWith('.')));
  for (const rel of fixtureAssetFiles) expected.add(`assets/${rel}`);
  for (const rel of listAllFiles(REAL_CLIENT)) expected.add(`client/${rel}`);
  const mediaFiles = listAllFiles(path.join(FIXTURE_SITE, 'public', 'media')).filter(
    (rel) => !rel.split('/').some((segment) => segment.startsWith('.')),
  );
  for (const rel of mediaFiles) expected.add(`media/${rel}`);

  assert.deepEqual([...builtFiles].sort(), [...expected].sort());

  // 显式检查敏感/非发布文件类型没有混入
  for (const rel of builtFiles) {
    assert.equal(rel.endsWith('.md'), false, `不应复制 Markdown 源：${rel}`);
    assert.equal(/^(test|templates|scripts|docs|content|node_modules|src)\//.test(rel), false, `不应复制源码/测试/文档：${rel}`);
    assert.equal(['spec.md', 'DESIGN.md', 'README.md', 'package.json', 'package-lock.json', 'netlify.toml'].includes(rel), false);
  }
  // 点文件（.gitkeep、.hidden-secret.txt 等）不复制
  assert.equal(builtFiles.some((rel) => rel.split('/').some((segment) => segment.startsWith('.'))), false);
  assert.equal(builtFiles.includes('media/.hidden-secret.txt'), false);
  assert.equal(builtFiles.includes('assets/.gitkeep'), false);

  // 被复制的文件内容与源文件一致（逐字节相同）
  for (const rel of fixtureAssetFiles) {
    assert.deepEqual(fs.readFileSync(path.join(builtOut, 'assets', ...rel.split('/'))), fs.readFileSync(path.join(FIXTURE_ASSETS, ...rel.split('/'))));
  }
  for (const rel of mediaFiles) {
    assert.deepEqual(fs.readFileSync(path.join(builtOut, 'media', ...rel.split('/'))), fs.readFileSync(path.join(FIXTURE_SITE, 'public', 'media', ...rel.split('/'))));
  }
  // 模板源码不含在 dist 中
  assert.equal(builtFiles.some((rel) => rel.startsWith('templates') || rel === 'render.mjs' || rel.endsWith('render.mjs')), false);
});

test('所有页面都含 noindex, nofollow（模板遗漏时生成器自动注入），唯一 h1，引用的站内目标全部存在', () => {
  const htmlFiles = builtFiles.filter((file) => file.endsWith('.html'));
  for (const rel of htmlFiles) {
    const html = read(builtOut, rel);
    const robots = [...html.matchAll(/<meta\b[^>]*name="robots"[^>]*>/gi)].map((match) => match[0]);
    assert.equal(robots.length, 1, `${rel} 应恰好有一条 robots meta（合成模板故意没写，由生成器注入）`);
    assert.match(robots[0], /content="noindex, nofollow"/);
    assert.equal((html.match(/<h1\b/gi) ?? []).length, 1, `${rel} 应有且只有一个 h1`);
    assert.equal((html.match(/<head\b/gi) ?? []).length, 1, `${rel} 应只有一个 head`);
  }
  assertInternalReferencesResolve(builtOut, builtFiles);
});

test('产物全量扫描：无外链 URL/外部资源/分析埋点/旅行模板假词', () => {
  assertCleanOutput(builtOut, builtFiles);
});

// ───────────────────────────── 首页 / 时间线 ─────────────────────────────

test('首页：站点文案、进入时间线、最近 4 条预览（含待补），不出现任何长正文', () => {
  const home = read(builtOut, 'index.html');
  assert.match(home, /data-page-type="home" data-page-path="\/"/);
  assert.match(home, /<title>我的故事<\/title>/);
  assert.match(home, /<h1 tabindex="-1">我的故事<\/h1>/);
  assert.match(home, /data-site="intro">这是我的故事。它还在慢慢写下去。</);
  assert.match(home, /data-site="description">一个持续写下去的个人故事档案。</);
  assert.match(home, /data-link="enter-timeline" href="\/timeline\/">进入时间线<\/a>/);
  assert.match(home, /href="\/assets\/site\.css"/);
  assert.match(home, /type="module" src="\/assets\/site\.js"/);
  assert.equal(home.includes('公开内容筹备中。'), false, '有内容时首页不应显示空态文案');

  // 预览取时间线顺序（dated 簇展平 + undated）中的最后 4 条
  const previewBlock = /<section data-block="home-preview">([\s\S]*?)<\/section>/.exec(home);
  assert.ok(previewBlock, '有内容时应渲染 home-preview 区域');
  const previewSlugs = [...previewBlock[1].matchAll(/data-entry-slug="([a-z0-9-]+)"/g)].map((match) => match[1]);
  assert.deepEqual(previewSlugs, ['first-chapter-node', 'later', 'undated-b', 'undated-a']);

  for (const sentinel of [
    'LONG_BODY_FIRST_CHAPTER_SENTINEL',
    'LONG_BODY_SECOND_CHAPTER_SENTINEL',
    'DAWN_NODE_BODY_SENTINEL',
    'FIRST_NODE_BODY_SENTINEL',
  ]) {
    assert.equal(home.includes(sentinel), false, `首页不应出现正文 ${sentinel}`);
  }
  assert.equal(/data-entry-slug="dawn"/.test(home), false, 'dawn 不在最后 4 条预览里');
  assert.equal(/data-entry-slug="second-chapter-node"/.test(home), false);
});

test('时间线索引：分簇顺序、簇内只按 order、待补组独立、年份/主题入口只对应已发布条目', () => {
  const html = read(builtOut, 'timeline/index.html');
  assert.match(html, /data-page-type="timeline" data-page-path="\/timeline\/"/);
  assert.match(html, /<title>时间线｜我的故事<\/title>/);

  // 全局展示顺序（data-entry-slug 只出现在条目项上，主题链接用 data-theme-entry）
  const order = [...html.matchAll(/data-entry-slug="([a-z0-9-]+)"/g)].map((match) => match[1]);
  assert.deepEqual(order, ['dawn', 'second-chapter-node', 'first-chapter-node', 'later', 'undated-b', 'undated-a']);

  // 分簇结构：三簇 dated；2024-04～05 簇内 order 10 的 second 排在 order 20 的 first 前面
  const clusterSlugs = (index) => {
    const block = new RegExp(`<li data-cluster="${index}"><ol>([\\s\\S]*?)</ol></li>`).exec(html);
    assert.ok(block, `应存在 data-cluster="${index}"`);
    return [...block[1].matchAll(/data-entry-slug="([a-z0-9-]+)"/g)].map((match) => match[1]);
  };
  assert.deepEqual(clusterSlugs(0), ['dawn']);
  assert.deepEqual(clusterSlugs(1), ['second-chapter-node', 'first-chapter-node']);
  assert.deepEqual(clusterSlugs(2), ['later']);
  assert.equal(html.includes('data-cluster="3"'), false);

  // 「时间待补」组独立：按 order 1（undated-b）→ 2（undated-a）
  const undatedBlock = /<ol data-group="undated">([\s\S]*?)<\/ol>/.exec(html);
  assert.ok(undatedBlock);
  assert.deepEqual([...undatedBlock[1].matchAll(/data-entry-slug="([a-z0-9-]+)"/g)].map((match) => match[1]), ['undated-b', 'undated-a']);
  const undatedSection = /<section data-block="undated">([\s\S]*?)<\/section>/.exec(html);
  assert.match(undatedSection[1], /时间待补·合成标签乙[\s\S]*时间待补·合成标签甲/);

  // 日期按原精度显示，不显示排序用的展开边界
  assert.match(html, /data-field="date-display">2024-01-01</);
  assert.match(html, /data-field="date-display">2024-04 – 2024-05</);
  assert.match(html, /data-field="date-display">2024-02 – 2024-04</);
  assert.match(html, /data-field="date-display">2025</);
  for (const boundary of ['2024-02-01', '2024-04-30', '2024-05-31', '2025-12-31', '2024-02-29']) {
    assert.equal(html.includes(boundary), false, `时间线索引不应显示展开边界 ${boundary}`);
  }

  // 年份导航：只有条目实际出现的年份（2024、2025），去重升序；没有 2023/2026
  const yearsNav = /<nav data-block="years">([\s\S]*?)<\/nav>/.exec(html);
  assert.ok(yearsNav);
  assert.deepEqual([...yearsNav[1].matchAll(/data-year-link href="#([^"]+)">([^<]+)</g)].map((m) => [m[1], m[2]]), [
    ['year-2024', '2024'],
    ['year-2025', '2025'],
  ]);
  assert.match(html, /<span id="year-2024"><\/span><span id="year-2025"><\/span>/);
  assert.equal(/year-202[0-36-9]/.test(html), false);

  // 主题导航与列表：只含有条目的主题；顺序为展示顺序中首次出现：主题甲（theme-1）、主题乙（theme-2）
  const themesNav = /<nav data-block="themes">([\s\S]*?)<\/nav>/.exec(html);
  assert.ok(themesNav);
  assert.deepEqual([...themesNav[1].matchAll(/data-theme-link href="#([^"]+)">([^<]+)</g)].map((m) => [m[1], m[2]]), [
    ['theme-1', '主题甲'],
    ['theme-2', '主题乙'],
  ]);
  const theme1 = /<section id="theme-1" data-theme-list="主题甲">([\s\S]*?)<\/section>/.exec(html);
  const theme2 = /<section id="theme-2" data-theme-list="主题乙">([\s\S]*?)<\/section>/.exec(html);
  assert.ok(theme1 && theme2);
  assert.deepEqual([...theme1[1].matchAll(/href="\/timeline\/([a-z0-9-]+)\/"/g)].map((m) => m[1]), ['dawn', 'first-chapter-node']);
  assert.deepEqual([...theme2[1].matchAll(/href="\/timeline\/([a-z0-9-]+)\/"/g)].map((m) => m[1]), ['second-chapter-node']);
  assert.equal(html.includes('theme-3'), false);
  assert.equal(html.includes('data-theme-list="undefined"'), false);

  // 章节引用：时间线只给标题/链接/摘要，不复制长正文或节点正文
  assert.match(html, /href="\/chapters\/first-chapter\/">合成章节·其一（夹具）<\/a>/);
  assert.match(html, /href="\/chapters\/second-chapter\/">合成章节·其二（夹具）<\/a>/);
  // 没有摘要的 second-chapter-node 仍然有可进入的详情链接，且不出现空摘要元素
  assert.match(html, /href="\/timeline\/second-chapter-node\/">章节入口·其二（夹具）<\/a>/);
  const secondItem = /<li data-entry-slug="second-chapter-node"[\s\S]*?<\/li>/.exec(html)[0];
  assert.equal(secondItem.includes('data-field="summary"'), false, '无摘要的条目不应输出空摘要元素');
  for (const sentinel of [
    'LONG_BODY_FIRST_CHAPTER_SENTINEL',
    'LONG_BODY_SECOND_CHAPTER_SENTINEL',
    'DAWN_NODE_BODY_SENTINEL',
    'FIRST_NODE_BODY_SENTINEL',
  ]) {
    assert.equal(html.includes(sentinel), false, `时间线索引不应出现正文 ${sentinel}`);
  }
});

// ───────────────────────────── 节点详情页 ─────────────────────────────

test('时间线节点详情：标题/日期/摘要/正文/封面/章节引用与返回链接都在正确位置；缺省字段不渲染空区', () => {
  const firstNode = read(builtOut, 'timeline/first-chapter-node/index.html');
  assert.match(firstNode, /data-page-type="entry" data-page-path="\/timeline\/first-chapter-node\/"/);
  assert.match(firstNode, /<title>章节入口·其一（夹具）｜我的故事<\/title>/);
  assert.match(firstNode, /<h1 tabindex="-1">章节入口·其一（夹具）<\/h1>/);
  assert.match(firstNode, /data-link="back-timeline" href="\/timeline\/">返回时间线<\/a>/);
  assert.match(firstNode, /data-field="date-display">2024-02 – 2024-04</);
  assert.equal(firstNode.includes('2024-02-01'), false);
  assert.equal(firstNode.includes('2024-04-30'), false);
  assert.match(firstNode, /data-field="summary">合成摘要｜章节入口一</);
  assert.match(firstNode, /FIRST_NODE_BODY_SENTINEL/);
  assert.match(firstNode, /<figure data-block="cover"><img src="\/media\/cover\.webp" alt="合成封面描述（非真实照片）"><\/figure>/);
  assert.match(firstNode, /<p data-block="chapter-ref"><a data-link="chapter" href="\/chapters\/first-chapter\/">合成章节·其一（夹具）<\/a><\/p>/);
  assert.match(firstNode, /data-field="theme">主题甲</);
  // 该节点没有 images/audio/question 的模型数据 → 不渲染对应区域
  assert.equal(firstNode.includes('data-block="images"'), false);
  assert.equal(firstNode.includes('data-block="audio"'), false);
  assert.equal(firstNode.includes('data-block="question"'), false);
  // 其他节点的正文/章节长正文不得混入
  for (const foreign of ['DAWN_NODE_BODY_SENTINEL', 'LONG_BODY_FIRST_CHAPTER_SENTINEL', 'LONG_BODY_SECOND_CHAPTER_SENTINEL']) {
    assert.equal(firstNode.includes(foreign), false, `节点页不应出现 ${foreign}`);
  }

  const secondNode = read(builtOut, 'timeline/second-chapter-node/index.html');
  assert.match(secondNode, /<title>章节入口·其二（夹具）｜我的故事<\/title>/);
  assert.match(secondNode, /data-field="date-display">2024-04 – 2024-05</);
  assert.match(secondNode, /<a data-link="chapter" href="\/chapters\/second-chapter\/">合成章节·其二（夹具）<\/a>/);
  assert.equal(secondNode.includes('data-field="summary"'), false, '无摘要不渲染摘要区域');
  assert.equal(secondNode.includes('data-field="entry-body"'), false, '无正文不渲染正文区域');
  assert.equal(secondNode.includes('data-block="cover"'), false);
  assert.equal(secondNode.includes('data-block="images"'), false);
  assert.equal(secondNode.includes('data-block="audio"'), false);
  assert.equal(secondNode.includes('data-block="question"'), false);

  const dawn = read(builtOut, 'timeline/dawn/index.html');
  assert.match(dawn, /data-field="date-display">2024-01-01</);
  assert.match(dawn, /DAWN_NODE_BODY_SENTINEL/);
  assert.match(dawn, /data-link="back-timeline" href="\/timeline\/"/);
  assert.equal(dawn.includes('data-block="chapter-ref"'), false, '没有 chapter 引用的节点不渲染章节引用区块');
  assert.equal(dawn.includes('data-field="theme">主题甲</'), true);

  const later = read(builtOut, 'timeline/later/index.html');
  assert.match(later, /data-field="date-display">2025</);
  assert.equal(later.includes('2025-12-31'), false, '年精度节点页也不显示展开边界');

  const undatedB = read(builtOut, 'timeline/undated-b/index.html');
  assert.match(undatedB, /data-field="date-display">时间待补·合成标签乙</);
  assert.match(undatedB, /data-field="summary">合成摘要｜待补一</);
});

// ───────────────────────────── 章节页 ─────────────────────────────

test('章节页其一：长正文只在章节页、标题降级唯一 h1、图集/题注/BGM/问题/关联节点/季节效果', () => {
  const html = read(builtOut, 'chapters/first-chapter/index.html');
  assert.match(html, /data-page-type="chapter" data-page-path="\/chapters\/first-chapter\/"/);
  assert.match(html, /<title>合成章节·其一（夹具）｜我的故事<\/title>/);
  assert.match(html, /<h1 tabindex="-1">合成章节·其一（夹具）<\/h1>/);
  assert.match(html, /data-link="back-timeline" href="\/timeline\/">返回时间线<\/a>/);
  assert.match(html, /data-field="date-display">2024-02 – 2024-04</);
  assert.equal(html.includes('2024-02-01'), false);
  assert.equal(html.includes('2024-04-30'), false);
  assert.match(html, /data-field="summary">合成章节摘要｜其一</);

  // 正文：内容齐全；正文中的 # / ## 标题被降级为 h2 / h3（页面唯一 h1 留给章节标题）
  assert.match(html, /LONG_BODY_FIRST_CHAPTER_SENTINEL 这是纯合成的章节正文第一段，不属于任何真实故事。/);
  assert.match(html, /<h2>合成章节标题（夹具）<\/h2>/);
  assert.match(html, /<h3>合成小节<\/h3>/);
  assert.equal(/<h1\b/.test(html.match(/<article[\s\S]*?<\/article>/)[0]), false);
  assert.match(html, /<a href="\/timeline\/first-chapter-node\/">对应时间线节点<\/a>/);
  assert.match(html, /<a href="\/timeline\/">时间线索引<\/a>/);
  assert.equal(/<li>列表项一（合成）<\/li>/.test(html), true);

  // 封面（有描述）与图集：alt 必填；有题注只渲染一次；装饰图 alt="" 且无空 figcaption
  assert.match(html, /<figure data-block="cover"><img src="\/media\/cover\.webp" alt="合成章节封面描述（非真实照片）"><\/figure>/);
  const images = /<div data-block="images">([\s\S]*?)<\/div>/.exec(html);
  assert.ok(images);
  assert.equal((images[1].match(/<figure>/g) ?? []).length, 2);
  assert.match(images[1], /<img src="\/media\/photo\.jpg" alt="合成图片替代文本甲">\s*<figcaption>合成题注甲<\/figcaption>/);
  assert.match(images[1], /<img src="\/media\/photo-2\.png" alt="">/);
  assert.equal((html.match(/合成题注甲/g) ?? []).length, 1, '题注只输出一次');
  assert.equal(images[1].includes('<figcaption></figcaption>'), false, '缺省题注不输出空 figcaption');
  assert.equal((images[1].match(/<figcaption>/g) ?? []).length, 1);

  // 问题：只有该章节有；reader 在前、author 在后；只渲染问题与槽位标签，不输出 acceptedAnswers
  const question = /<form data-block="question">([\s\S]*?)<\/form>/.exec(html);
  assert.ok(question);
  assert.match(question[1], /data-field="question-prompt">合成问题提示（非真实问题）</);
  assert.deepEqual([...question[1].matchAll(/data-slot-id="([a-z]+)"/g)].map((match) => match[1]), ['reader', 'author']);
  assert.match(question[1], /合成槽位：读者（夹具）/);
  assert.match(question[1], /合成槽位：作者（夹具）/);
  for (const secret of ['fixture-reader-alias', 'fixture-reader-alt', 'fixture-author-alias']) {
    assert.equal(html.includes(secret), false, `合成答案别名不应出现在产物中：${secret}`);
  }

  // 纯 BGM：标签可见、不自动播放、无文字替代区块
  const audio = /<div data-block="audio" data-audio-kind="bgm">([\s\S]*?)<\/div>/.exec(html);
  assert.ok(audio);
  assert.match(audio[1], /<audio controls preload="none" src="\/media\/track\.mp3"><\/audio>/);
  assert.equal(/\bautoplay\b/i.test(html), false, '不应自动播放');
  assert.match(audio[1], /data-field="audio-label">合成曲目标签（夹具）</);
  assert.equal(audio[1].includes('data-field="audio-text-alt"'), false);

  // 关联时间线节点（由 timelineRef 解析）与季节效果
  assert.match(html, /<p data-block="related-entry"><a data-link="related-entry" href="\/timeline\/first-chapter-node\/">章节入口·其一（夹具）<\/a><\/p>/);
  assert.match(html, /data-field="timeline-ref">first-chapter-node</);
  assert.match(html, /data-field="season-effect">snow</);
  assert.match(html, /data-field="theme">主题甲</);
  assert.equal(html.includes('LONG_BODY_SECOND_CHAPTER_SENTINEL'), false);
});

test('章节页其二：无摘要/图集/问题/主题时不渲染空区；voice 展示文字替代；装饰封面 alt=""；默认 none', () => {
  const html = read(builtOut, 'chapters/second-chapter/index.html');
  assert.match(html, /data-page-type="chapter" data-page-path="\/chapters\/second-chapter\/"/);
  assert.match(html, /<title>合成章节·其二（夹具）｜我的故事<\/title>/);
  assert.match(html, /<h1 tabindex="-1">合成章节·其二（夹具）<\/h1>/);
  assert.match(html, /data-field="date-display">2024-04-15</);
  assert.match(html, /LONG_BODY_SECOND_CHAPTER_SENTINEL 纯合成的第二章正文/);
  // 装饰封面：显式空 alt
  assert.match(html, /<figure data-block="cover"><img src="\/media\/cover\.webp" alt=""><\/figure>/);
  // 缺省的可选区域不渲染
  for (const absent of ['data-field="summary"', 'data-block="images"', 'data-block="question"', 'data-field="theme"']) {
    assert.equal(html.includes(absent), false, `第二章节没有 ${absent}，不应渲染空区`);
  }
  // voice：audioKind=voice、版权确认通过校验、文字替代紧邻播放器
  const audio = /<div data-block="audio" data-audio-kind="voice">([\s\S]*?)<\/div>/.exec(html);
  assert.ok(audio);
  assert.match(audio[1], /<audio controls preload="none" src="\/media\/voice\.ogg"><\/audio>/);
  assert.match(audio[1], /data-field="audio-label">合成语音标签（夹具）</);
  assert.match(audio[1], /data-field="audio-text-alt">合成语音的文字替代（夹具，不是真实歌词或语音内容）</);
  // 关联节点与默认季节效果
  assert.match(html, /<p data-block="related-entry"><a data-link="related-entry" href="\/timeline\/second-chapter-node\/">章节入口·其二（夹具）<\/a><\/p>/);
  assert.match(html, /data-field="timeline-ref">second-chapter-node</);
  assert.match(html, /data-field="season-effect">none</);
  assert.equal(html.includes('LONG_BODY_FIRST_CHAPTER_SENTINEL'), false);
  assert.equal(html.includes('data-block="chapter-ref"'), false);
});

test('长正文与节点正文的归属：每个正文哨兵只出现在它自己的页面', () => {
  const htmlFiles = builtFiles.filter((file) => file.endsWith('.html'));
  const ownership = {
    LONG_BODY_FIRST_CHAPTER_SENTINEL: 'chapters/first-chapter/index.html',
    LONG_BODY_SECOND_CHAPTER_SENTINEL: 'chapters/second-chapter/index.html',
    DAWN_NODE_BODY_SENTINEL: 'timeline/dawn/index.html',
    FIRST_NODE_BODY_SENTINEL: 'timeline/first-chapter-node/index.html',
  };
  for (const [sentinel, owner] of Object.entries(ownership)) {
    const appearsIn = htmlFiles.filter((rel) => read(builtOut, rel).includes(sentinel));
    assert.deepEqual(appearsIn, [owner], `${sentinel} 只应出现在 ${owner}`);
  }
});

// ───────────────────────────── 空内容构建 ─────────────────────────────

test('空内容构建成功：首页封面正常、时间线显示空态；不输出虚构节点/年份/主题/空区块', async () => {
  const { siteConfig } = await import('../src/site.config.mjs');
  // 契约第 1 节规定的暂定占位（所有者后续替换）
  assert.deepEqual(
    { name: siteConfig.name, title: siteConfig.title, description: siteConfig.description, intro: siteConfig.intro, emptyMessage: siteConfig.emptyMessage },
    {
      name: '我的故事',
      title: '我的故事',
      description: '一个持续写下去的个人故事档案。',
      intro: '这是我的故事。它还在慢慢写下去。',
      emptyMessage: '公开内容筹备中。',
    },
  );

  const root = tempDir();
  writeFixtureFiles(path.join(root, 'content'), {
    'timeline/.gitkeep': '',
    'chapters/.gitkeep': '',
    '_templates/timeline.md': '---\ntitle: "模板不能被构建读取"\n---\n',
    '_templates/chapter.md': '---\ntitle: "模板不能被构建读取"\n---\n模板占位正文。\n',
  });
  writeFixtureFiles(path.join(root, 'public'), { 'media/.gitkeep': '' });
  const out = path.join(root, 'dist');
  const result = runBuild(
    argsFor({
      content: path.join(root, 'content'),
      publicDir: path.join(root, 'public'),
      templates: FIXTURE_TEMPLATES,
      assets: FIXTURE_ASSETS,
      client: REAL_CLIENT,
      out,
    }),
  );
  assert.equal(result.status, 0, `空内容构建应成功：\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /构建完成：2 个页面/);

  const files = listAllFiles(out);
  const expected = new Set(['index.html', 'timeline/index.html', 'client/question-match.js']);
  for (const rel of listAllFiles(FIXTURE_ASSETS)) {
    if (!rel.split('/').some((segment) => segment.startsWith('.'))) expected.add(`assets/${rel}`);
  }
  assert.deepEqual(files, [...expected].sort(), '空内容时不应生成任何节点/章节/媒体文件，也不应复制模板或 .gitkeep');
  assert.equal(files.some((rel) => rel.startsWith('timeline/') && rel !== 'timeline/index.html'), false);
  assert.equal(files.some((rel) => rel.startsWith('chapters/')), false);
  assert.equal(files.some((rel) => rel.startsWith('media/')), false);

  const home = read(out, 'index.html');
  assert.match(home, /data-page-type="home" data-page-path="\/"/);
  assert.match(home, /<title>我的故事<\/title>/);
  assert.match(home, /<h1 tabindex="-1">我的故事<\/h1>/);
  assert.match(home, /data-site="intro">这是我的故事。它还在慢慢写下去。</);
  assert.match(home, /data-site="description">一个持续写下去的个人故事档案。</);
  assert.match(home, /<a data-link="enter-timeline" href="\/timeline\/">进入时间线<\/a>/);
  // 空内容的首页：没有预览、年份、主题等空区块，也没有任何节点链接或虚构年份
  for (const absent of ['data-block="home-preview"', 'data-entry-slug', 'data-block="years"', 'data-block="themes"', 'data-theme-entry', 'data-year-link']) {
    assert.equal(home.includes(absent), false, `空内容首页不应出现 ${absent}`);
  }
  assert.equal(/\/timeline\/[a-z0-9-]+\//.test(home), false);
  assert.equal(/\b(?:19|20)\d{2}\b/.test(home), false, '空内容首页不应出现任何年份');
  assert.equal(/data-empty=/.test(home), false);

  const timeline = read(out, 'timeline/index.html');
  assert.match(timeline, /data-page-type="timeline" data-page-path="\/timeline\/"/);
  assert.match(timeline, /data-empty="timeline">公开内容筹备中。</);
  for (const absent of [
    'data-entry-slug',
    'data-block="dated"',
    'data-block="undated"',
    'data-block="years"',
    'data-block="themes"',
    'data-theme-entry',
    'data-cluster',
    'data-year-link',
    '<ol',
  ]) {
    assert.equal(timeline.includes(absent), false, `空时间线不应出现 ${absent}`);
  }
  assert.equal(/\/timeline\/[a-z0-9-]+\//.test(timeline), false, '空时间线不应有任何节点/章节链接');
  assert.equal(/\b(?:19|20)\d{2}\b/.test(timeline), false, '空时间线不应出现任何年份');
  assert.equal(timeline.includes('模板不能被构建读取'), false, '_templates 内容绝不能进入产物');
  assert.equal(timeline.includes('模板占位正文'), false);
  assert.equal(home.includes('模板不能被构建读取'), false);

  for (const rel of ['index.html', 'timeline/index.html']) {
    const html = read(out, rel);
    assert.equal((html.match(/<meta name="robots" content="noindex, nofollow">/g) ?? []).length, 1);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.match(html, /^<!DOCTYPE html>/);
  }
  assertInternalReferencesResolve(out, files);
  assertCleanOutput(out, files);
  assert.equal(home.includes('公开内容筹备中。'), false, '空态文案只属于时间线页；首页保持封面与入口');
});

// ───────────────────────────── 失败语义 ─────────────────────────────

test('校验失败：退出码非零、错误含相对文件与字段、不留下 dist/暂存目录，并清理旧的 dist', () => {
  const root = tempDir();
  const contentDir = path.join(root, 'content');
  writeFixtureFiles(contentDir, {
    'timeline/bad-link.md': '---\ntitle: "坏链接节点"\ndate: 2024-01-01\nsummary: "合成摘要"\n---\n\n[坏链接](/chapters/not-there/)\n',
    'timeline/order-a.md': '---\ntitle: "重叠甲"\ndate: 2024-01\ndateEnd: 2024-03\nsummary: "合成"\n---\n',
    'timeline/order-b.md': '---\ntitle: "重叠乙"\ndate: 2024-02\ndateEnd: 2024-04\nsummary: "合成"\n---\n',
    'timeline/order-a.md.ok': 'ignored',
    'chapters/bad.md': '---\ntitle: ""\nseasonEffect: rain\n---\n\n   \n',
  });
  const out = path.join(root, 'dist');
  // 预先放一个“上次成功”的 dist：失败构建不得保留它
  writeFixtureFiles(out, { 'stale.html': '<!DOCTYPE html><p>旧产物</p>', 'timeline/index.html': '旧' });
  const result = runBuild(
    argsFor({
      content: contentDir,
      publicDir: path.join(FIXTURE_SITE, 'public'),
      templates: FIXTURE_TEMPLATES,
      assets: FIXTURE_ASSETS,
      client: REAL_CLIENT,
      out,
    }),
  );
  assert.equal(result.status, 1, `校验失败应退出 1：\n${result.stdout}\n${result.stderr}`);
  assert.equal(result.stdout.includes('构建完成'), false);
  assert.match(result.stderr, /构建失败（\d+ 个问题）/);
  for (const expected of [
    'content/timeline/bad-link.md [body]',
    '/chapters/not-there/',
    'content/timeline/order-a.md [order]',
    'content/timeline/order-b.md [order]',
    'content/chapters/bad.md [title]',
    'content/chapters/bad.md [body]',
    'content/chapters/bad.md [seasonEffect]',
  ]) {
    assert.ok(result.stderr.includes(expected), `stderr 应包含「${expected}」：\n${result.stderr}`);
  }
  assert.equal(fs.existsSync(out), false, '失败构建后不应留下 dist/');
  // 没有临时/备份目录残留
  const leftovers = fs.readdirSync(root).filter((name) => name.includes('.tmp-') || name.includes('.old-'));
  assert.deepEqual(leftovers, []);
  // 不误删输入文件
  assert.equal(fs.existsSync(path.join(contentDir, 'timeline', 'bad-link.md')), true);
});

test('模板失败（缺导出 / 抛出异常 / 返回不完整 HTML）：非零退出、不留 dist、错误指出模板函数', () => {
  const root = tempDir();
  const out = path.join(root, 'dist');
  const baseArgs = (templates) =>
    argsFor({
      content: path.join(FIXTURE_SITE, 'content'),
      publicDir: path.join(FIXTURE_SITE, 'public'),
      templates,
      assets: FIXTURE_ASSETS,
      client: REAL_CLIENT,
      out,
    });

  // 缺导出：只有 3 个函数
  const missingExportDir = path.join(root, 'tpl-missing');
  writeFixtureFiles(missingExportDir, {
    'render.mjs': [
      "const doc = '<!DOCTYPE html><html><head></head><body></body></html>';",
      'export function renderHome() { return doc; }',
      'export function renderTimeline() { return doc; }',
      'export function renderTimelineEntry() { return doc; }',
    ].join('\n'),
  });
  writeFixtureFiles(out, { 'stale.txt': 'stale' });
  let result = runBuild(baseArgs(missingExportDir));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /renderChapter/);
  assert.equal(fs.existsSync(out), false);

  // 渲染抛出异常
  const throwsDir = path.join(root, 'tpl-throws');
  writeFixtureFiles(throwsDir, {
    'render.mjs': [
      "const doc = '<!DOCTYPE html><html><head></head><body></body></html>';",
      'export function renderHome() { return doc; }',
      "export function renderTimeline() { throw new Error('合成模板故意抛错 TIMELINE_BOOM'); }",
      'export function renderTimelineEntry() { return doc; }',
      'export function renderChapter() { return doc; }',
    ].join('\n'),
  });
  writeFixtureFiles(out, { 'stale.txt': 'stale' });
  result = runBuild(baseArgs(throwsDir));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /renderTimeline/);
  assert.match(result.stderr, /TIMELINE_BOOM/);
  assert.match(result.stderr, /\/timeline\//);
  assert.equal(fs.existsSync(out), false);

  // 返回值不是以 <!DOCTYPE html> 开头的完整文档
  const badReturnDir = path.join(root, 'tpl-bad-return');
  writeFixtureFiles(badReturnDir, {
    'render.mjs': [
      'const doc = "<!DOCTYPE html><html><head></head><body></body></html>";',
      "export function renderHome() { return '<div>没有 doctype、不是完整文档</div>'; }",
      'export function renderTimeline() { return doc; }',
      'export function renderTimelineEntry() { return doc; }',
      'export function renderChapter() { return doc; }',
    ].join('\n'),
  });
  writeFixtureFiles(out, { 'stale.txt': 'stale' });
  result = runBuild(baseArgs(badReturnDir));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /renderHome/);
  assert.match(result.stderr, /<!DOCTYPE html>/);
  assert.equal(fs.existsSync(out), false);
});

test('成功构建可重复：连续两次产物逐字节一致；旧 dist 的残留文件被整体替换；--quiet 无输出', () => {
  const root = tempDir();
  const out = path.join(root, 'site-dist');
  const firstRun = runBuild(fixtureArgs(out));
  assert.equal(firstRun.status, 0, firstRun.stderr);
  assert.match(firstRun.stdout, /构建完成/);
  const firstHashes = hashTree(out);
  assert.deepEqual(Object.keys(firstHashes), [...builtFiles].sort(), '两次独立构建的文件集合应一致');
  assert.deepEqual(firstHashes, hashTree(builtOut), '同一夹具两次独立构建的产物应逐字节一致');

  // 在 dist 里人为放入“残留”文件，再构建：整体替换后残留消失
  writeFixtureFiles(out, { 'stray.html': '<!DOCTYPE html><p>stray</p>', 'assets/stray.css': 'body{}', 'assets/.hidden': 'x' });
  const secondRun = runBuild(fixtureArgs(out, ['--quiet']));
  assert.equal(secondRun.status, 0, secondRun.stderr);
  assert.equal(secondRun.stdout, '', '--quiet 成功时不应有 stdout');
  assert.equal(secondRun.stderr, '');
  assert.deepEqual(hashTree(out), firstHashes, '第二次构建应逐字节还原为第一次的产物');
  assert.equal(fs.existsSync(path.join(out, 'stray.html')), false);
  assert.equal(fs.existsSync(path.join(out, 'assets', 'stray.css')), false);
  // 输出目录同级没有临时/备份目录残留
  assert.deepEqual(fs.readdirSync(root), ['site-dist']);
});

test('成功构建后再失败：旧 dist 被移除；之后修复内容再次构建成功', () => {
  const root = tempDir();
  const out = path.join(root, 'dist');
  const contentDir = path.join(root, 'content');
  const ok = runBuild(
    argsFor({
      content: FIXTURE_SITE + '/content',
      publicDir: FIXTURE_SITE + '/public',
      templates: FIXTURE_TEMPLATES,
      assets: FIXTURE_ASSETS,
      client: REAL_CLIENT,
      out,
    }),
  );
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(fs.existsSync(out), true);

  // 换成有问题的 content 目录再构建：失败且 dist 不存在
  writeFixtureFiles(contentDir, {
    'timeline/x.md': '---\ntitle: "坏日期"\ndate: 2026-02-30\nsummary: "合成"\n---\n',
  });
  const args = argsFor({
    content: contentDir,
    publicDir: FIXTURE_SITE + '/public',
    templates: FIXTURE_TEMPLATES,
    assets: FIXTURE_ASSETS,
    client: REAL_CLIENT,
    out,
  });
  const failed = runBuild(args);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /content\/timeline\/x\.md \[date\]/);
  assert.equal(fs.existsSync(out), false, '失败后旧 dist 也不应保留');

  // 修复后重新构建：成功
  writeFixtureFiles(contentDir, {
    'timeline/x.md': '---\ntitle: "修好的节点"\ndate: "2026-02-28"\nsummary: "合成"\n---\n',
  });
  const fixed = runBuild(args);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.equal(fs.existsSync(path.join(out, 'timeline', 'x', 'index.html')), true);
  assert.equal(fs.existsSync(path.join(out, 'chapters', 'first-chapter', 'index.html')), false);
});

// ───────────────────────────── CLI 与安全护栏 ─────────────────────────────

test('CLI：--help 退出 0；未知参数/位置参数退出 2；不安全的 --out 被拒绝且不删除仓库内容', () => {
  const help = runBuild(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /用法：/);
  assert.match(help.stdout, /--content/);

  const unknown = runBuild(['--not-a-real-option']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /参数错误/);

  const positional = runBuild(['some-positional']);
  assert.equal(positional.status, 2);
  assert.match(positional.stderr, /参数错误/);

  // --out . 会把仓库根目录当成产物目录：必须被拒绝，且不能清理任何东西
  const before = fs.existsSync(path.join(REPO_ROOT, 'package.json'));
  const unsafeRoot = runBuild(fixtureArgs('.'));
  assert.equal(unsafeRoot.status, 1);
  assert.match(unsafeRoot.stderr, /输出目录不安全/);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'package.json')), before);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'README.md')), true);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'scripts')), true);

  // --out content：内容是受保护输入目录，同样拒绝
  const unsafeContent = runBuild(fixtureArgs(path.join(REPO_ROOT, 'content')));
  assert.equal(unsafeContent.status, 1);
  assert.match(unsafeContent.stderr, /输出目录不安全/);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'content', '_templates', 'timeline.md')), true);

  // 即使 --assets 用夹具覆盖，--out 指向仓库默认 src/assets 也会被拒绝
  const unsafeAssets = runBuild(fixtureArgs(path.join(REPO_ROOT, 'src', 'assets')));
  assert.equal(unsafeAssets.status, 1);
  assert.match(unsafeAssets.stderr, /输出目录不安全/);
});

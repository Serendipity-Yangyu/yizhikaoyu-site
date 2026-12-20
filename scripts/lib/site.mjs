// 静态站点生成核心：读取输入 → 校验 → 调用 src/templates/render.mjs 渲染 → 写入暂存目录 → 原子替换输出目录。
//
// 失败语义（docs/build-contract.md 第 5 节）：
// - 任一校验/模板渲染错误都抛出 BuildError（带全部问题）；CLI 非零退出。
// - 失败时不留下输出目录（临时目录清理，旧的 outDir 也会被移除）；成功时才把完整产物一次性换入。
// - 输出只由页面 HTML、assets/**、client/**、media/** 组成，逐文件白名单复制，不整仓拷贝。

import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BuildError, issue } from './errors.mjs';
import { loadContent } from './content.mjs';
import { walkFiles, copyFileList, isDirectory } from './files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根目录（scripts/lib 的上两级）。 */
export const REPO_ROOT = path.resolve(HERE, '..', '..');

export const SITE_FIELDS = Object.freeze(['name', 'title', 'description', 'intro', 'emptyMessage']);

const DOCTYPE_RE = /^\s*<!DOCTYPE html>/i;
const NOINDEX_META_RE =
  /<meta\b(?=[^>]*\bname\s*=\s*["']robots["'])(?=[^>]*\bcontent\s*=\s*["']noindex,\s*nofollow["'])[^>]*>/i;
const HEAD_OPEN_RE = /<head\b[^>]*>/i;

let importCounter = 0;

/** 把 CLI/测试传入的选项解析成绝对路径；相对路径以仓库根目录为基准。 */
export function resolveBuildOptions(overrides = {}) {
  const repoRoot = path.resolve(overrides.repoRoot ?? REPO_ROOT);
  const resolve = (value, fallback) => path.resolve(repoRoot, value ?? fallback);
  return {
    repoRoot,
    contentDir: resolve(overrides.contentDir, 'content'),
    publicDir: resolve(overrides.publicDir, 'public'),
    templatesDir: resolve(overrides.templatesDir, 'src/templates'),
    assetsDir: resolve(overrides.assetsDir, 'src/assets'),
    clientDir: resolve(overrides.clientDir, 'src/client'),
    outDir: resolve(overrides.outDir, 'dist'),
    siteConfigPath: resolve(overrides.siteConfigPath, 'src/site.config.mjs'),
  };
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function displayPath(absolute, repoRoot) {
  const rel = toPosix(path.relative(repoRoot, absolute));
  return rel === '' ? '.' : rel;
}

function comparable(target) {
  const resolved = path.resolve(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** candidate 是否等于 target 或位于 target 之内（即 candidate 是 target 的祖先或本身）。 */
function isSameOrAncestor(candidate, target) {
  const rel = path.relative(comparable(candidate), comparable(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * 拒绝危险的 --out：输出目录不能是磁盘根、仓库根、当前目录、用户主目录，
 * 也不能与内容/配置/模板/资源/依赖/文档/脚本/测试等受保护路径有任何重叠
 * （因为失败时会清理 outDir；即便成功，把产物写进输入目录也会污染下一次构建）。
 * 无论 CLI 覆盖了哪些输入目录，仓库默认的关键路径始终受保护。
 */
export function assertSafeOutDir(outDir, options) {
  const out = path.resolve(outDir);
  if (out === path.parse(out).root) {
    throw new BuildError([issue(null, '--out', `输出目录不能是磁盘根目录：${out}`)]);
  }
  const overlap = (a, b) => isSameOrAncestor(a, b) || isSameOrAncestor(b, a);
  const refuse = (target) => {
    throw new BuildError([
      issue(null, '--out', `输出目录不安全：${out} 与受保护路径 ${target} 重叠（输出目录不能是受保护路径本身、其上级目录或其中的子目录）。请使用仓库根下独立的 dist/（或测试临时目录）`),
    ]);
  };

  // 仓库默认关键路径始终受保护（不因 --content/--assets 等指向测试夹具而失效）。
  const criticalNames = [
    'content',
    'public',
    'src',
    'scripts',
    'test',
    'docs',
    'node_modules',
    '.git',
    'package.json',
    'package-lock.json',
    'README.md',
    'netlify.toml',
    '.gitignore',
    '.nvmrc',
    'spec.md',
    'DESIGN.md',
  ];
  const overlapTargets = [
    options.repoRoot,
    options.contentDir,
    options.publicDir,
    options.templatesDir,
    options.assetsDir,
    options.clientDir,
    path.dirname(options.siteConfigPath),
    ...criticalNames.map((name) => path.join(options.repoRoot, name)),
  ].filter(Boolean);
  for (const target of overlapTargets) {
    // repoRoot 本身单独按“祖先或相等”判断（输出目录可以位于仓库内，如 dist/）。
    if (target === options.repoRoot) {
      if (isSameOrAncestor(out, target)) refuse(target);
      continue;
    }
    if (overlap(out, target)) refuse(target);
  }
  for (const target of [os.homedir(), process.cwd()].filter(Boolean)) {
    if (isSameOrAncestor(out, target)) {
      refuse(target);
    }
  }
  if (out === path.dirname(out)) {
    throw new BuildError([issue(null, '--out', `输出目录无效：${out}`)]);
  }
}

/**
 * 确保页面含 `<meta name="robots" content="noindex, nofollow">`。
 * 模板已经写了就不重复；缺了就在 <head> 开始标签后注入（作为模板遗漏时的兜底，所有页面都必须 noindex）。
 */
export function ensureNoindex(html) {
  if (typeof html !== 'string') throw new TypeError('HTML 必须是字符串');
  if (NOINDEX_META_RE.test(html)) return html;
  const head = HEAD_OPEN_RE.exec(html);
  if (!head) throw new Error('缺少 <head> 开始标签，无法确保 noindex 元信息');
  const at = head.index + head[0].length;
  return `${html.slice(0, at)}\n<meta name="robots" content="noindex, nofollow">${html.slice(at)}`;
}

async function loadSiteConfig(file, display) {
  let mod;
  try {
    mod = await import(`${pathToFileURL(file).href}?v=${++importCounter}`);
  } catch (error) {
    throw new BuildError([issue(display, null, `无法加载站点配置模块：${error?.message ?? error}`)]);
  }
  const config = mod?.siteConfig;
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new BuildError([issue(display, 'siteConfig', '站点配置模块必须导出 siteConfig 对象（export const siteConfig = { ... }）')]);
  }
  const site = {};
  const problems = [];
  for (const key of SITE_FIELDS) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim() === '') {
      problems.push(issue(display, `siteConfig.${key}`, `${key} 必须是非空字符串（暂定占位也请保留非空文本；不需要的内容请改成占位说明，而不是留空）`));
    } else {
      site[key] = value;
    }
  }
  if (problems.length > 0) throw new BuildError(problems);
  return site;
}

async function importRenderModule(templatesDir, displayRender) {
  const renderFile = path.join(templatesDir, 'render.mjs');
  if (!(await isDirectory(templatesDir)) || !(await fs.stat(renderFile).then((s) => s.isFile()).catch(() => false))) {
    throw new BuildError([issue(displayRender, null, `缺少模板渲染模块 ${displayRender}（约定导出 renderHome / renderTimeline / renderTimelineEntry / renderChapter）`)]);
  }
  let mod;
  try {
    mod = await import(`${pathToFileURL(renderFile).href}?v=${++importCounter}`);
  } catch (error) {
    throw new BuildError([issue(displayRender, null, `无法加载模板渲染模块：${error?.message ?? error}`)]);
  }
  const missing = ['renderHome', 'renderTimeline', 'renderTimelineEntry', 'renderChapter'].filter((name) => typeof mod[name] !== 'function');
  if (missing.length > 0) {
    throw new BuildError([issue(displayRender, missing.join(','), `模板渲染模块必须导出同步函数：${missing.join('、')}（见 docs/build-contract.md 第 3 节）`)]);
  }
  return mod;
}

function renderAllPages(render, site, content, displayRender) {
  const timeline = content.timeline;
  const pages = [];

  const call = (fnName, rel, page, extra = {}) => {
    // 每次渲染都传一份独立克隆，避免某个模板改动 model 影响后续页面。
    const model = structuredClone({ site, page, timeline, entry: null, chapter: null, relatedEntry: null, ...extra });
    let html;
    try {
      html = render[fnName](model);
    } catch (error) {
      throw new BuildError([issue(displayRender, fnName, `渲染页面 ${page.path} 时抛出错误：${error?.message ?? error}`)]);
    }
    if (typeof html !== 'string' || !DOCTYPE_RE.test(html)) {
      throw new BuildError([issue(displayRender, fnName, `必须返回以 <!DOCTYPE html> 开头的完整 HTML 文档字符串（页面 ${page.path}）`)]);
    }
    try {
      html = ensureNoindex(html);
    } catch (error) {
      throw new BuildError([issue(displayRender, fnName, `返回的 HTML 无效（页面 ${page.path}）：${error.message}`)]);
    }
    pages.push({ rel, html });
  };

  call('renderHome', 'index.html', { type: 'home', path: '/', title: site.title });
  call('renderTimeline', 'timeline/index.html', { type: 'timeline', path: '/timeline/', title: `时间线｜${site.name}` });

  for (const entry of content.timelineEntries) {
    call(
      'renderTimelineEntry',
      `timeline/${entry.slug}/index.html`,
      { type: 'entry', path: `/timeline/${entry.slug}/`, title: `${entry.title}｜${site.name}` },
      { entry },
    );
  }

  for (const chapter of content.chapters) {
    const relatedEntry = chapter.timelineRef ? (content.entriesBySlug.get(chapter.timelineRef) ?? null) : null;
    call(
      'renderChapter',
      `chapters/${chapter.slug}/index.html`,
      { type: 'chapter', path: `/chapters/${chapter.slug}/`, title: `${chapter.title}｜${site.name}` },
      { chapter, relatedEntry },
    );
  }
  return pages;
}

async function renameWithRetry(from, to) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      lastError = error;
      const transient = error && ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
      if (!transient || attempt === 3) break;
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
  throw lastError;
}

/** 用已完整写好的 stagingDir 替换 outDir：旧目录先改名为备份，换入新目录后删除备份。 */
async function replaceDirectory(stagingDir, outDir) {
  const parent = path.dirname(outDir);
  const base = path.basename(outDir);
  const backup = path.join(parent, `.${base}.old-${process.pid}-${randomBytes(6).toString('hex')}`);
  let hadExisting = false;
  try {
    await fs.lstat(outDir);
    hadExisting = true;
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  if (hadExisting) await renameWithRetry(outDir, backup);
  try {
    await renameWithRetry(stagingDir, outDir);
  } catch (error) {
    if (hadExisting) {
      try {
        await renameWithRetry(backup, outDir);
      } catch {
        // 还原失败时保留备份目录，交给人工处理；下面继续抛出原始错误。
      }
    }
    throw error;
  }
  if (hadExisting) {
    try {
      await fs.rm(backup, { recursive: true, force: true });
    } catch {
      // 新产物已经就位；旧备份清理失败不影响本次构建成功。
    }
  }
}

/**
 * 执行一次完整构建。
 *
 * @param {{repoRoot?: string, contentDir?: string, publicDir?: string, templatesDir?: string, assetsDir?: string, clientDir?: string, outDir?: string, siteConfigPath?: string}} [overrides]
 */
export async function buildSite(overrides = {}) {
  const opts = resolveBuildOptions(overrides);
  const display = (target) => displayPath(target, opts.repoRoot);
  let outSafe = false;
  let stagingDir = null;

  try {
    assertSafeOutDir(opts.outDir, opts);
    outSafe = true;

    const site = await loadSiteConfig(opts.siteConfigPath, display(opts.siteConfigPath));

    // 输入目录检查
    const dirProblems = [];
    if (!(await isDirectory(opts.contentDir))) {
      dirProblems.push(issue(display(opts.contentDir), null, `内容目录不存在：${display(opts.contentDir)}`));
    }
    if (!(await isDirectory(opts.assetsDir))) {
      dirProblems.push(issue(display(opts.assetsDir), null, `静态资源目录不存在：${display(opts.assetsDir)}（模板要用的 CSS/JS 放在 src/assets/ 或通过 --assets 指定）`));
    }
    if (!(await isDirectory(opts.clientDir))) {
      dirProblems.push(issue(display(opts.clientDir), null, `客户端模块目录不存在：${display(opts.clientDir)}（至少需要 question-match.js，可通过 --client 指定）`));
    }
    if (dirProblems.length > 0) throw new BuildError(dirProblems);

    const render = await importRenderModule(opts.templatesDir, display(path.join(opts.templatesDir, 'render.mjs')));

    const assetFiles = await walkFiles(opts.assetsDir);
    const clientFiles = await walkFiles(opts.clientDir);
    const mediaRoot = path.join(opts.publicDir, 'media');
    const mediaFilesList = await walkFiles(mediaRoot);

    const assetProblems = [];
    if (assetFiles.length === 0) {
      assetProblems.push(issue(display(opts.assetsDir), null, '静态资源目录为空：至少需要页面模板引用的样式与脚本（src/assets/ 由模板开发者提供；普通文件才会复制，以点开头的文件会被忽略）'));
    }
    if (clientFiles.length === 0) {
      assetProblems.push(issue(display(opts.clientDir), null, '客户端模块目录为空：缺少 question-match.js'));
    }
    if (assetProblems.length > 0) throw new BuildError(assetProblems);

    // 安全扫描（只读）
    const content = await loadContent({
      contentDir: opts.contentDir,
      publicDir: opts.publicDir,
      mediaFiles: new Set(mediaFilesList),
      assetFiles: new Set(assetFiles),
      clientFiles: new Set(clientFiles),
    });
    if (!content.ok) throw new BuildError(content.errors);

    // 先在内存中渲染全部页面：任一失败都不会触碰 outDir 以外的任何产物。
    const pages = renderAllPages(render, site, content, display(path.join(opts.templatesDir, 'render.mjs')));

    // 写入输出目录同级的暂存目录（成功后原子 rename）。
    await fs.mkdir(path.dirname(opts.outDir), { recursive: true });
    stagingDir = await fs.mkdtemp(path.join(path.dirname(opts.outDir), `.${path.basename(opts.outDir)}.tmp-`));

    for (const page of pages) {
      const target = path.join(stagingDir, ...page.rel.split('/'));
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, page.html, { encoding: 'utf8' });
    }
    await copyFileList(opts.assetsDir, path.join(stagingDir, 'assets'), assetFiles);
    await copyFileList(opts.clientDir, path.join(stagingDir, 'client'), clientFiles);
    await copyFileList(mediaRoot, path.join(stagingDir, 'media'), mediaFilesList);

    await replaceDirectory(stagingDir, opts.outDir);
    stagingDir = null;

    return {
      outDir: opts.outDir,
      outDisplay: display(opts.outDir),
      pages: pages.map((page) => page.rel),
      assets: assetFiles,
      client: clientFiles,
      media: mediaFilesList,
    };
  } catch (error) {
    // 失败清理：暂存目录与输出目录都不保留（契约要求失败时不留 dist）。
    if (stagingDir) {
      try {
        await fs.rm(stagingDir, { recursive: true, force: true });
      } catch {
        // 清理失败不覆盖原始错误
      }
    }
    if (outSafe) {
      try {
        await fs.rm(opts.outDir, { recursive: true, force: true });
      } catch {
        // 同上
      }
    }
    throw error;
  }
}

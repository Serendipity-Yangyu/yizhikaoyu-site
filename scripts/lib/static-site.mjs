// 静态站点构建：校验 site/ 中的公开文件，原子复制到 dist/。
// 生产输入只有 site/；测试夹具、脚本、README 等不会被复制。

import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..');
export const SOURCE_DIR = 'site';
export const OUT_DIR = 'dist';

const REQUIRED_FILES = [
  'index.html',
  'answer.html',
  'timeline.html',
  'gift.html',
  'styles.css',
  'answer.js',
  'gate.js',
  'timeline.js',
  'robots.txt',
  '_headers',
  'assets/favicon.svg',
  'assets/lake.jpg',
  'assets/lake-960.jpg',
];

const ALLOWED_EXTENSIONS = new Set([
  '.html', '.css', '.js', '.svg', '.jpg', '.jpeg', '.png', '.webp', '.ico', '.woff2',
  '.mp3', '.ogg', '.m4a', '.wav', '.txt',
]);

const NOINDEX_RE =
  /<meta\b(?=[^>]*\bname\s*=\s*["']robots["'])(?=[^>]*\bcontent\s*=\s*["']noindex,\s*nofollow["'])[^>]*>/gi;

export class StaticSiteBuildError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StaticSiteBuildError';
  }
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function comparable(target) {
  const resolved = path.resolve(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** candidate 是否等于 target，或位于 target 之内。 */
function isSameOrAncestor(candidate, target) {
  const rel = path.relative(comparable(candidate), comparable(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * 输出目录不能是磁盘根、仓库根、sourceDir、源码/配置/测试目录、HOME 或当前目录本身；
 * 也不能是它们的上级目录（因为构建成功时会整目录替换 outDir）。
 * 允许常见的 dist/ 与测试临时目录。
 */
export function assertSafeOutDir(outDir, repoRoot = REPO_ROOT) {
  const root = path.resolve(repoRoot);
  const out = path.resolve(root, outDir);
  if (out === path.parse(out).root || out === path.dirname(out)) {
    throw new StaticSiteBuildError(`输出目录不安全：${out}`);
  }
  const protectedPaths = [
    'site', 'scripts', 'test', 'src', 'content', 'public', 'docs', 'node_modules', '.git',
    'package.json', 'package-lock.json', 'README.md', 'netlify.toml', '.gitignore', '.nvmrc',
  ].map((name) => path.join(root, name));
  for (const target of protectedPaths) {
    if (isSameOrAncestor(out, target) || isSameOrAncestor(target, out)) {
      throw new StaticSiteBuildError(`输出目录不安全：${out} 与受保护路径 ${target} 重叠`);
    }
  }
  for (const target of [os.homedir(), process.cwd()].filter(Boolean)) {
    if (isSameOrAncestor(out, target)) {
      throw new StaticSiteBuildError(`输出目录不安全：${out} 与系统/当前路径重叠`);
    }
  }
  return out;
}

async function collectSourceFiles(sourceRoot) {
  const files = [];
  async function visit(absDir, relDir) {
    const entries = await fs.readdir(absDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue; // 点文件不发布
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(absDir, entry.name);
      if (entry.isSymbolicLink()) throw new StaticSiteBuildError(`site 中不允许符号链接：${rel}`);
      if (entry.isDirectory()) {
        await visit(abs, rel);
        continue;
      }
      if (!entry.isFile()) throw new StaticSiteBuildError(`site 中包含不支持的条目：${rel}`);
      const allowed = entry.name === '_headers' || ALLOWED_EXTENSIONS.has(path.extname(entry.name).toLowerCase());
      if (!allowed) throw new StaticSiteBuildError(`site 中包含不允许发布的文件：${rel}`);
      files.push(rel);
    }
  }
  await visit(sourceRoot, '');
  return files.sort();
}

async function validateSource(sourceRoot) {
  try {
    const stat = await fs.stat(sourceRoot);
    if (!stat.isDirectory()) throw new Error('not a directory');
  } catch {
    throw new StaticSiteBuildError(`公开站点源目录不存在：${sourceRoot}`);
  }
  const files = await collectSourceFiles(sourceRoot);
  const present = new Set(files);
  const missing = REQUIRED_FILES.filter((rel) => !present.has(rel));
  if (missing.length) throw new StaticSiteBuildError(`site 缺少必要文件：${missing.join('、')}`);

  for (const rel of files) {
    const abs = path.join(sourceRoot, ...rel.split('/'));
    const ext = path.extname(rel).toLowerCase();
    if (ext === '.html') {
      const html = await fs.readFile(abs, 'utf8');
      if (!/^\s*<!doctype html>/i.test(html)) throw new StaticSiteBuildError(`${rel} 应以 <!DOCTYPE html> 开头`);
      if (!/<html\b[^>]*\blang="zh-CN"/.test(html)) throw new StaticSiteBuildError(`${rel} 缺少 lang="zh-CN"`);
      const robots = html.match(NOINDEX_RE) ?? [];
      if (robots.length !== 1) throw new StaticSiteBuildError(`${rel} 应恰好包含一条 noindex, nofollow 元信息`);
      if (/https?:\/\//i.test(html)) throw new StaticSiteBuildError(`${rel} 不应包含外部 URL`);
    } else if (ext === '.css') {
      const css = await fs.readFile(abs, 'utf8');
      if (/https?:\/\//i.test(css) || /@import\b/i.test(css)) throw new StaticSiteBuildError(`${rel} 不应引用外部样式或使用 @import`);
    } else if (ext === '.js') {
      const js = await fs.readFile(abs, 'utf8');
      if (/\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB)\b|document\.cookie/.test(js)) {
        throw new StaticSiteBuildError(`${rel} 不应发起网络请求或使用浏览器存储`);
      }
    }
  }
  return files;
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
        // 还原失败时保留备份目录；继续抛出原始错误。
      }
    }
    throw error;
  }
  if (hadExisting) {
    try {
      await fs.rm(backup, { recursive: true, force: true });
    } catch {
      // 新产物已经就位；旧备份清理失败不影响本次成功。
    }
  }
}

/**
 * 构建静态站点。只复制 site/ 下通过校验的非点文件；成功后原子替换 dist/。
 * 失败时不留下新的产物，旧的 dist/ 也不会被清空。
 */
export async function buildStaticSite({ repoRoot = REPO_ROOT, sourceDir = SOURCE_DIR, outDir = OUT_DIR } = {}) {
  const root = path.resolve(repoRoot);
  const source = path.resolve(root, sourceDir);
  const out = assertSafeOutDir(outDir, root);
  const files = await validateSource(source);

  const parent = path.dirname(out);
  await fs.mkdir(parent, { recursive: true });
  const staging = await fs.mkdtemp(path.join(parent, `.${path.basename(out)}.tmp-`));
  try {
    for (const rel of files) {
      const src = path.join(source, ...rel.split('/'));
      const dest = path.join(staging, ...rel.split('/'));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(src, dest);
    }
    await replaceDirectory(staging, out);
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  const outDisplay = toPosix(path.relative(root, out)) || '.';
  return {
    pages: files.filter((rel) => rel.endsWith('.html')),
    files,
    outDisplay,
  };
}

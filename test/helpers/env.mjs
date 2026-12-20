// 测试通用小工具：临时目录、写合成文件、扫描目录。
// 只操作系统临时目录（由 tests 创建并清理），不触碰仓库里的真实内容。

import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDirs = [];

/** 新建一个临时目录（自动登记，测试结束时用 cleanupTemps 清理）。 */
export function tempDir(prefix = 'yizhikaoyu-test-') {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

export function cleanupTemps() {
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // 忽略清理失败
    }
  }
}

/** 按 {相对路径: 内容} 写入文件（自动建父目录）。 */
export function writeFixtureFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
}

/** 递归列出 root 下所有文件（含点文件）的 posix 相对路径，已排序。 */
export function listAllFiles(root) {
  const out = [];
  const visit = (absDir, relDir) => {
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isDirectory()) visit(path.join(absDir, entry.name), rel);
      else if (entry.isFile()) out.push(rel);
    }
  };
  visit(root, '');
  return out.sort();
}

/** 目录内每个文件的 sha256 清单：{相对路径: sha256}。用于比较两次构建是否逐字节一致。 */
export function hashTree(root) {
  const result = {};
  for (const rel of listAllFiles(root)) {
    const bytes = readFileSync(path.join(root, ...rel.split('/')));
    result[rel] = createHash('sha256').update(bytes).digest('hex');
  }
  return result;
}

/** 合成 Markdown 文件：frontmatter 字符串 + 可选正文。 */
export function md(frontmatter, body = '') {
  const trimmedBody = body.trim();
  return `---\n${frontmatter.trim()}\n---\n${trimmedBody === '' ? '' : `\n${trimmedBody}\n`}`;
}

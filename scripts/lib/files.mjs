// 只读扫描与逐文件复制的小工具。
// 规则：只处理普通文件；跳过任何以点开头的文件/目录（如 .gitkeep、.DS_Store）；不跟随符号链接。

import { readdir, mkdir, copyFile, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * 递归列出 root 下的普通文件（posix 相对路径，已排序）。
 * root 不存在时返回 []；由调用方决定是否把缺失当作错误。
 *
 * @param {string} root
 * @returns {Promise<string[]>}
 */
export async function walkFiles(root) {
  /** @type {string[]} */
  const out = [];

  async function visit(absDir, relDir) {
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch (error) {
      if (relDir === '' && error && error.code === 'ENOENT') return;
      throw error;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        await visit(path.join(absDir, entry.name), rel);
      } else if (entry.isFile()) {
        out.push(rel);
      }
      // 符号链接、设备文件等一律忽略，避免把仓库外的东西带进产物。
    }
  }

  await visit(root, '');
  return out.sort();
}

/** 把 rel 列表中的文件从 srcRoot 原样复制到 dstRoot（保留相对目录）。 */
export async function copyFileList(srcRoot, dstRoot, relList) {
  for (const rel of relList) {
    const from = path.join(srcRoot, ...rel.split('/'));
    const to = path.join(dstRoot, ...rel.split('/'));
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
  }
}

/** 检查目录存在且确实是目录；返回 true/false。 */
export async function isDirectory(target) {
  try {
    return (await stat(target)).isDirectory();
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false;
    throw error;
  }
}

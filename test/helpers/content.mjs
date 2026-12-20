// 供 schema/markdown 单元测试使用：用临时合成的 content 目录调用 loadContent。

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { loadContent } from '../../scripts/lib/content.mjs';
import { tempDir, writeFixtureFiles } from './env.mjs';

export const DEFAULT_MEDIA = Object.freeze([
  'photo.jpg',
  'photo-2.png',
  'cover.webp',
  'track.mp3',
  'voice.ogg',
  'nested/deep.webp',
  'photo.svg',
  'track.txt',
]);

/**
 * @param {Record<string, string>} files 相对于 content/ 的路径 → 内容（如 'timeline/a.md'）
 * @param {{media?: Iterable<string>}} [options]
 */
export async function loadFixture(files, options = {}) {
  const root = tempDir();
  const contentDir = path.join(root, 'content');
  mkdirSync(path.join(contentDir, 'timeline'), { recursive: true });
  mkdirSync(path.join(contentDir, 'chapters'), { recursive: true });
  writeFixtureFiles(contentDir, files);
  return loadContent({
    contentDir,
    publicDir: path.join(root, 'public'),
    mediaFiles: new Set(options.media ?? DEFAULT_MEDIA),
    assetFiles: new Set(['site.css', 'site.js']),
    clientFiles: new Set(['question-match.js']),
  });
}

/** 把 errors 转成便于正则断言的一行行文本：`file [field] message`。 */
export function errorLines(result) {
  return result.errors.map((error) => `${error.file} [${error.field}] ${error.message}`);
}

/** 所有错误的 `file::field` 列表。 */
export function errorFields(result) {
  return result.errors.map((error) => `${error.file}::${error.field}`);
}

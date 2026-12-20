// 供集成测试使用：以子进程运行真实 CLI（node scripts/build.mjs），不联网。

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BUILD_SCRIPT = path.join(REPO_ROOT, 'scripts', 'build.mjs');
export const FIXTURES = path.join(REPO_ROOT, 'test', 'fixtures');
export const FIXTURE_SITE = path.join(FIXTURES, 'site');

/** 运行构建 CLI。返回 { status, stdout, stderr }。 */
export function runBuild(args, timeoutMs = 60000) {
  const result = spawnSync(process.execPath, [BUILD_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/**
 * 合成夹具站点的构建参数：内容/媒体来自 test/fixtures/site，模板/资源来自 test/fixtures，
 * 客户端共享函数使用真实的 src/client（由开发1维护，不依赖生产模板/生产样式）。
 */
export function fixtureArgs(outDir, extra = []) {
  return [
    '--content',
    path.join(FIXTURE_SITE, 'content'),
    '--public',
    path.join(FIXTURE_SITE, 'public'),
    '--templates',
    path.join(FIXTURES, 'templates'),
    '--assets',
    path.join(FIXTURES, 'assets'),
    '--client',
    path.join(REPO_ROOT, 'src', 'client'),
    '--out',
    outDir,
    ...extra,
  ];
}

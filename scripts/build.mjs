#!/usr/bin/env node
// 静态站点构建：校验 site/ 的公开文件后原子复制到 dist/。
// 用法：node scripts/build.mjs [--out <dir>] [--quiet]

import { parseArgs } from 'node:util';
import { buildStaticSite, StaticSiteBuildError } from './lib/static-site.mjs';

const USAGE = `用法：npm run build -- [选项]（等价于 node scripts/build.mjs [选项]）

不传选项时：读取 site/，校验公开文件，输出 dist/。

选项：
  --out <dir>    输出目录（默认 dist；成功时原子替换，失败时保留原目录）
  -q, --quiet    成功时不输出摘要
  -h, --help     显示本帮助

退出码：0 成功；1 校验/复制/构建失败；2 参数错误。`;

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: {
        out: { type: 'string' },
        quiet: { type: 'boolean', short: 'q' },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (error) {
    console.error(`参数错误：${error.message}\n`);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  const { values } = parsed;
  if (values.help) {
    console.log(USAGE);
    return;
  }

  try {
    const result = await buildStaticSite({ outDir: values.out ?? 'dist' });
    if (!values.quiet) {
      console.log(`构建完成：${result.pages.length} 个页面、${result.files.length} 个文件 → ${result.outDisplay}/`);
      console.log(`  页面：${result.pages.join('、')}`);
      console.log('  已校验 noindex、中文 lang、公开文件白名单与本地资源，未发送任何网络请求。');
    }
  } catch (error) {
    if (error instanceof StaticSiteBuildError) {
      console.error(`构建失败：${error.message}`);
    } else {
      console.error('构建失败（未预期的错误）：');
      console.error(error && error.stack ? error.stack : String(error));
    }
    process.exitCode = 1;
  }
}

await main();

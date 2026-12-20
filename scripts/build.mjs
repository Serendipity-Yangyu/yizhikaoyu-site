#!/usr/bin/env node
// 构建入口：node scripts/build.mjs [选项]
// 默认读取 content/、public/、src/templates/、src/assets/、src/client/，校验后生成 dist/。

import { parseArgs } from 'node:util';
import { buildSite } from './lib/site.mjs';
import { BuildError, formatIssues } from './lib/errors.mjs';

const USAGE = `用法：npm run build -- [选项]（等价于 node scripts/build.mjs [选项]）

不传任何选项时：读取 content/、public/、src/templates/、src/assets/、src/client/，输出 dist/。

选项：
  --content <dir>    内容根目录（默认 content；只读其下 timeline/ 与 chapters/ 顶层的 .md）
  --public <dir>     公开目录（默认 public；只把 media/** 复制到 dist/media）
  --templates <dir>  模板目录（默认 src/templates；读取其中的 render.mjs）
  --assets <dir>     静态资源目录（默认 src/assets；复制到 dist/assets）
  --client <dir>     客户端共享模块目录（默认 src/client；复制到 dist/client）
  --out <dir>        输出目录（默认 dist；成功时原子替换，失败时不保留）
  -q, --quiet        成功时不输出摘要
  -h, --help         显示本帮助

相对路径以仓库根目录为基准解析。退出码：0 成功；1 校验/渲染/构建失败；2 参数错误。
校验或渲染失败时不留下输出目录，并逐条列出相对文件路径、字段与原因。`;

function main() {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: {
        content: { type: 'string' },
        public: { type: 'string' },
        templates: { type: 'string' },
        assets: { type: 'string' },
        client: { type: 'string' },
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

  const options = {
    contentDir: values.content,
    publicDir: values.public,
    templatesDir: values.templates,
    assetsDir: values.assets,
    clientDir: values.client,
    outDir: values.out,
  };

  buildSite(options).then(
    (result) => {
      if (!values.quiet) {
        console.log(`构建完成：${result.pages.length} 个页面 → ${result.outDisplay}/`);
        console.log(`  页面：${result.pages.join('、') || '（无）'}`);
        console.log(`  复制：assets ${result.assets.length} 个文件、client ${result.client.length} 个文件、media ${result.media.length} 个文件`);
      }
    },
    (error) => {
      if (error instanceof BuildError) {
        console.error(`构建失败（${error.issues.length} 个问题），未生成 ${values.out ?? 'dist'}：`);
        console.error(formatIssues(error.issues));
      } else {
        console.error('构建失败（未预期的错误）：');
        console.error(error && error.stack ? error.stack : String(error));
      }
      process.exitCode = 1;
    },
  );
}

main();

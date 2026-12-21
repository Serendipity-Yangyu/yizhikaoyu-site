# Serendipity｜静态故事网站

这是 `https://yizhikaoyu.com` 的公开仓库与部署源。站点现在是纯静态多页 HTML 加少量本地原生 JavaScript：不需要框架、数据库、第三方字体/图片或运行时外链。

> **公开状态**：仓库是 Public。站点的故事内容在所有者 2026-12-21 明确确认后进入公开仓库并上线。页面带 `noindex, nofollow`、`robots.txt` 全站 Disallow 与 `X-Robots-Tag`，尽量降低被搜索引擎收录的机会；但这些不等于访问控制，公开仓库和站点页面本身仍对任何拿到地址的人可见。

## 页面流程

```text
site/index.html      首页：Serendipity 字标、天色渐晚，故事伊始、「你要的原创」
        │
        ▼
site/answer.html     回答界面：我说过，什么才是最重要的？
        │  答对：自己 / 我自己（忽略空格、标点、全角输入）
        │  答错或空白：留在本页，不显示后续内容或入口
        ▼  回应状态 → 点击「进入时间线」
site/timeline.html   时间线：居中标题、中央竖线、七张左右交错卡片；礼物入口在十二月初卡片
        │
        ▼
site/gift.html       礼物故事：从一个问题，到一份心意
```

### 回答门槛能做到什么

- 答错或空提交不会跳转，回应区保持隐藏；回答页里没有时间线/礼物故事正文或可见的下一入口。
- 答案接受 `自己` 或 `我自己`。`answer.js` 会做 NFKC 归一，并去掉空白、标点和符号；不存储、不上传输入。
- `timeline.html` 和 `gift.html` 在 `<html>` 上带 `is-gated`，`gate.js` 会检查 URL 查询串里的 `passed=1`。缺失时先把正文隐藏，再重定向到 `answer.html`。
- 这是客户端的**仪式门槛**，不是加密或权限系统：查看源码、禁用 JS、改 URL 或直接读取站点文件都能绕过。请不要把它当作真实的隐私保护。
- 正常按钮与页脚链接都带 `?passed=1`；`netlify.toml` 关闭 Pretty URLs，保留 `.html` 地址，避免真实部署上的自动重定向影响查询串。

## 本地命令

环境：Node.js **24.22.3**（见 `.nvmrc`、`netlify.toml`）。

```bash
npm ci            # 只安装 package-lock 中锁定的包（当前构建实际不调用任何第三方依赖）
npm test          # 离线单元/构建测试：site 检查 + 本地 preview 服务器
npm run build     # 校验 site/ 并原子复制到 dist/
npm run preview   # 本地预览 dist/，默认 http://127.0.0.1:4173/
```

如果机器没有全局 npm（当前本机环境即是），可直接用 Node：

```bash
node scripts/build.mjs
node --test test/site.test.mjs test/preview.test.mjs
node scripts/preview.mjs --port 4173
```

- 构建输出：`构建完成：4 个页面、N 个文件 → dist/`。
- 构建不联网；任何页面缺失 `noindex, nofollow`、HTML 含外链 URL、CSS 含外部 `@import`/URL、脚本含网络请求/存储 API、或 `site/` 出现不在白名单的文件类型时，构建会失败。
- `dist/` 不提交到 Git；由 Netlify 在 push 后重新构建，本地 `npm run build` 也生成相同布局。

## 目录

```text
site/
  index.html  answer.html  timeline.html  gift.html
  styles.css  answer.js  gate.js
  robots.txt  _headers
  assets/favicon.svg  assets/lake.jpg  assets/lake-960.jpg
scripts/
  build.mjs               # 静态构建 CLI
  lib/static-site.mjs     # 白名单校验 + 原子替换输出目录
  preview.mjs             # 仅监听 127.0.0.1 的本地静态预览
test/
  site.test.mjs           # 生产源/构建产物/链接/noindex/跨页流程结构检查
  preview.test.mjs        # 本地预览服务器
  helpers/env.mjs         # 临时目录小工具
netlify.toml              # npm run build → publish dist；Pretty URLs 关闭
package.json / package-lock.json
.nvmrc
```

仓库早期版本里的 Markdown 生成器、录制夹具与内部分析文档已在本版移除或不再属于发布流程；需要追溯可从 Git 历史查看。

## 改内容

### 文案与页面

直接编辑 `site/` 中的 HTML/CSS：

- 首页标题、CTA：`site/index.html`。
- 问题、占位文字、回应文字：`site/answer.html`；答案匹配在 `site/answer.js` 的 `ACCEPTED`。
- 时间线节点、礼物入口：`site/timeline.html`。
- 礼物故事正文：`site/gift.html`。
- 样式：`site/styles.css`。

所有 `.html` 必须保留 `<meta name="robots" content="noindex, nofollow">`；所有图片/脚本/样式使用本地相对路径；不要放外部统计、字体、CDN 或网络请求。

### 给某个时间节点增加一篇故事

时间线每一行是 `ol.timeline-track` 里的 `li.timeline-entry > article.tl-card`。桌面端奇数行卡片在左、偶数行在右（CSS 的 `grid-column`）；手机/平板在 `max-width: 900px` 下收成左侧竖线 + 单列。增加故事入口：

```html
<p class="tl-card__action">
  <a class="btn btn--accent tl-card__btn" href="new-story.html?passed=1">
    <span>读这个故事</span><span class="btn__arrow" aria-hidden="true">→</span>
  </a>
</p>
```

1. 把新页面放在 `site/new-story.html`，沿用现有页头、品牌与 `gate.js`（`<html class="is-gated">` + `<head>` 里的 `<script src="gate.js"></script>`），并确保有 `noindex` 元信息。
2. 把上面的入口放进对应卡片；入口链接记得带 `?passed=1`。
3. 如果新增图片，放进 `site/assets/`（允许 `.jpg/.jpeg/.png/.webp/.svg/.ico`），大小控制在合理范围。
4. 跑 `node scripts/build.mjs` 与 `node --test test/site.test.mjs test/preview.test.mjs`；测试会核对页面、本地引用与 `passed=1` 链接。

只增加普通节点：复制一张 `li.timeline-entry > article.tl-card`，改日期、标题和摘要即可，无需改 CSS。

### 媒体

- 全站唯一照片是作者本人拍摄并确认可用的湖景：`site/assets/lake.jpg`（2364×1773）与 `site/assets/lake-960.jpg`（960×720），已去 EXIF/GPS。
- 不提供季节/节庆背景，不使用第三方图片。`favicon.svg` 是同品牌图标。

## 部署

- 远端：`https://github.com/Serendipity-Yangyu/yizhikaoyu-site.git`（Public），默认分支 `main`。
- Netlify 在 push 到 `main` 后自动运行 `npm run build` 并发布 `dist/`；配置在 `netlify.toml`。
- 当前线上域名：`https://yizhikaoyu.com`。
- 每次推送都会更新公开站点和 Git 历史；即使之后删除内容，旧提交与已部署副本仍可能保留，发布前请确认内容范围。
- 页面没有统计、外部请求或后台接口；回答门槛不会向服务器发送答案，也不会记录谁看过。

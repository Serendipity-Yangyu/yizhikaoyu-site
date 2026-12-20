# yizhikaoyu-site｜个人故事档案（静态站点）

这是一个用 Markdown 长期维护的个人故事网站：首页表达“我的故事”，时间线从早到晚索引事件，长篇/专题故事放在独立章节页。构建器会先校验全部内容、解析 Markdown、计算时间线分簇与排序，全部通过后才把静态站点原子写入 `dist/`。

> **当前状态（重要）**
> - 站点在生产内容目录里**没有任何真实故事**：`content/timeline/`、`content/chapters/`、`public/media/` 只有 `.gitkeep`；`content/_templates/` 只有空白模板。
> - 首页与全站文案目前都是**暂定占位**，集中在 `src/site.config.mjs`（“我的故事”等 5 项），所有者确认后可只改这一个文件。
> - 已实现内容管线、校验、测试、`noindex` 兜底与本地预览；2026-12-20 按所有者指示推送到 `main` 后，Netlify 已自动构建并发布成功，线上 `https://yizhikaoyu.com` 已切到这个新骨架（当前为空内容占位）。
> - 本仓库的维护流程不含自动 `git commit/push`、部署或修改 Netlify 后台；每次推送与发布仍须由所有者明确授权。

产品依据与开发协作契约属于所有者本地的内部资料，不随公开仓库发布；公开仓库的日常维护以本 README、`content/_templates/` 与构建器校验为准。

## 1. 环境与常用命令

- Node.js **24.22.3**（`.nvmrc`、`package.json` 的 `engines`、`netlify.toml` 的 `NODE_VERSION` 都固定为它）。
- npm 不是全局必需：只要 `node` 在 `PATH` 中即可运行下方命令。若本机 `node` 不在 `PATH`，先把 Node 的 `bin` 目录前置到 `PATH`。
- 生产依赖只有两项，均为精确版本并由 `package-lock.json` 锁定：`markdown-it` 15.1.1、`yaml` 2.9.1。测试只用 Node 内建 `node:test` / `assert`，没有额外测试框架或浏览器自动化依赖。

```bash
npm ci            # 按 package-lock.json 安装精确依赖
npm test          # node:test 单元 + 集成测试（全部离线；预览测试只连 127.0.0.1 回环地址）
npm run build     # 校验并生成 dist/
npm run preview   # 本地预览 dist/（默认 http://127.0.0.1:4173/）
```

`npm run build` 成功时退出码为 0；校验、模板渲染或文件操作失败时退出码非 0，逐条打印 `相对文件 [字段]: 原因`，并且**不留下输出目录**（失败前已有的 `dist/` 也会被清理；修好后重新构建即可）。成功时输出在临时目录完整写好后才整体替换 `dist/`，`dist/` 永远不要手工编辑，也不提交到 Git（已在 `.gitignore` 中）。

## 2. 目录与职责

```text
content/
  timeline/<slug>.md        # 时间线节点（发布输入）
  chapters/<slug>.md        # 长篇/专题章节（发布输入）
  _templates/
    timeline.md             # 时间线空白模板：复制到 content/timeline/ 后填写
    chapter.md              # 章节空白模板：复制到 content/chapters/ 后填写
public/media/               # 唯一允许的媒体目录（发布输入，按 media/... 引用）
src/
  site.config.mjs           # 站点级暂定文案（name/title/description/intro/emptyMessage）
  templates/                # render.mjs 的 4 个同步渲染函数 + 组件（模板代码）
  assets/site.css|site.js   # 前端样式与渐进增强脚本（复制到 dist/assets/）
  client/question-match.js  # 答案比较纯函数（浏览器 ESM，无依赖，复制到 dist/client/）
scripts/
  build.mjs                 # 构建 CLI（npm run build）
  preview.mjs               # 本地静态预览（npm run preview）
  lib/                      # dates/timeline/media/markdown/content/site/files/errors
test/
  *.test.mjs                # node:test 用例
  helpers/                  # 测试小工具
  fixtures/                 # 纯合成夹具（虚构、明显标为夹具；绝不参与生产构建）
dist/                       # 生成产物（不提交）
```

构建输出白名单只有四类：页面 HTML（固定路由）、`src/assets/**` → `dist/assets/**`、`src/client/**` → `dist/client/**`、`public/media/**` → `dist/media/**`。所有目录复制都跳过以点开头的文件和目录（如 `.gitkeep`、`.DS_Store`）与符号链接。模板源码、脚本、测试、夹具、所有者的本地内部文档、Markdown 源、`content/_templates/` 都不会进入 `dist/`。

## 3. 维护内容：新增 / 修改 / 删除故事

### 3.1 新增

1. 复制空白模板：时间线节点用 `content/_templates/timeline.md` → `content/timeline/<slug>.md`；章节用 `content/_templates/chapter.md` → `content/chapters/<slug>.md`。
2. 文件名（不含 `.md`）就是**稳定 slug**，也是 URL 的一部分：只能使用小写 ASCII 字母、数字与短横线（`a-z0-9-`），不能以下划线/点/短横线开头或结尾，不能有连续短横线、大写字母、中文、空格、点。例：`2031-06-first-snow`。**不要在 frontmatter 里写 `slug` 或 `type`**，它们会被当作未知字段拒绝。
   - 时间线节点固定路由：`/timeline/<slug>/`；章节：`/chapters/<slug>/`。
   - slug 一旦公开分享就尽量保持不变；改名等于换 URL，旧链接会失效。
3. 在 frontmatter 填写已确认可公开的内容（字段见第 4 节），正文写在第二个 `---` 之后。时间线节点至少要满足以下之一：有 `summary`、有非空正文、有有效的 `chapter` 引用；章节必须有非空正文。
4. 把获准使用的本地媒体放进 `public/media/`（可建子目录），在 frontmatter 里用 `media/...` 相对路径引用（见第 6 节）。
5. 运行 `npm run build` 校验并生成；再用 `npm run preview` 打开本地预览逐页检查（首页 → 时间线 → 节点 → 章节 → 返回链接）。
6. 检查 `git status` / `git diff`，确认没有私人草稿或未授权素材；提交、推送、部署由所有者按另行授权的流程做（推送/合并到 Netlify 生产分支才会更新线上）。

### 3.2 修改

- 直接编辑对应 Markdown，保留文件名（slug）。改标题、摘要、正文、媒体、主题、问题或音频后重新构建即可。
- 改 `date`/`dateEnd`/`dateLabel` 可能改变重叠簇与分组：多条目簇或「时间待补」组的 `order` 可能需要同步调整，构建器会指出缺失、重复或类型错误。
- 改 `chapter`/`timelineRef` 或正文里的站内链接后，构建器会检查目标是否存在；断链会让构建失败。
- 媒体替换可以保持文件名不变，或改文件名后同步改 Markdown 引用。`public/media/` 里所有非点文件都会被复制，移除不再使用的媒体请同时从该目录删除。
- 全站暂定文案改 `src/site.config.mjs` 的 5 个字符串后重新构建；不要改 `dist/` 里的生成页面。

### 3.3 删除

- 删除对应 Markdown 文件即可移除该页面。若其它节点/章节还引用它（`chapter`、`timelineRef` 或正文站内链接），请先改掉这些引用，否则构建失败。
- 删除后重新构建：当前产物里不再有该路由（`dist/` 整体替换）。如删除了不再使用的媒体，也请从 `public/media/` 移除。
- 删除文件不会清除 Git 历史、已部署的旧 HTML、访问者缓存或已被下载的副本。若过去提交过敏感内容，不要自行重写/强推历史，先停下来交给所有者决定处理方式。

## 4. Frontmatter 字段

frontmatter 是文件开头由单独一行 `---` 包围的 YAML（结束行写 `---` 或 `...` 均可）。必须是键值映射；**未知字段、重复键、类型不符都会报错**。正文不属于 frontmatter。

| 字段 | 适用 | 必填 | 规则 |
| --- | --- | --- | --- |
| `title` | 两者 | 是 | 非空字符串，节点/章节标题。 |
| `summary` | 两者 | 否 | 字符串；空白字符串或被省略等同没有摘要（`null`）。时间线需要与正文/章节引用至少有一项。 |
| `date` | 两者 | 时间线二选一；章节可选 | `YYYY`、`YYYY-MM`、`YYYY-MM-DD` 字符串，必须是合法公历日期且月份/日期补零（如 `2026-01`，不能写 `2026-1`）。未加引号的四位年份（如 `date: 2026`）会被 YAML 解析成数字，构建器会按 `YYYY` 接受；更推荐统一加引号。其它数字（`20261`、小数）会被拒绝。 |
| `dateEnd` | 两者 | 否 | 只能与 `date` 同时使用；与 `date` 必须同精度（年/月/日一致），结束不得早于开始（可以相等）。 |
| `dateLabel` | 两者 | 时间线无 `date` 时必填 | 非空显示文本，**只能在没有 `date` 时使用**，不可与 `date` 共存。时间线用 `dateLabel` 时还必须给整数 `order`；章节不需要 `order`。 |
| `order` | **仅时间线** | 视分簇而定 | 安全整数（可为 0 或负数；小数、字符串、布尔值拒绝）。多条目重叠簇中每项都必须有且互不重复；「时间待补」组每项都必须有且互不重复；单条目簇无需 `order`（写了整数也不影响顺序）。章节写 `order` 会报错。 |
| `chapter` | 仅时间线 | 否 | 单值：目标章节的 slug（`content/chapters/<slug>.md` 的文件名去 `.md`），目标必须存在。 |
| `timelineRef` | 仅章节 | 否 | 单值：目标时间线节点的 slug，目标必须存在；章节页会给出返回该节点的链接。互链不要求对称，第一版不要求一对多。 |
| `theme` | 两者 | 否 | 非空字符串分类（首尾空白会被去掉）；空白/非字符串拒绝。`null` 等同不分类。只有时间线节点上实际出现的主题才产生 `/timeline/` 的主题入口。 |
| `cover` | 两者 | 否 | 本地媒体路径 `media/<public/media 下的相对路径>`（见第 6 节）。有 `cover` 必须同时有 `coverAlt`。 |
| `coverAlt` | 两者 | 有 `cover` 时必填 | 字符串。`""`（空字符串）明确表示装饰封面；非空表示有意义的封面描述，模板输出为 `alt`。没有 `cover` 却写 `coverAlt` 会报错；`null`/数字都不是合法替代文本。 |
| `images` | 两者 | 否 | 对象数组，每项只允许 `src`、`alt`、`caption` 三个键：`src` 必填（`media/...`，图片扩展名白名单）、`alt` 必填**字符串**（`""` 表示装饰图，缺失/非字符串报错）、`caption` 可选字符串（空白或 `null` 等同无题注，不渲染空题注）。空数组等同没有图集。 |
| `audio` | 两者 | 否 | 单个本地音频路径 `media/...`（音频扩展名白名单）。不提供则以下四个音频伴随字段一个都不能出现。 |
| `audioLabel` | 两者 | 有 `audio` 时必填 | 非空字符串，曲名或曲目说明；显示在播放器旁（纯 BGM 也必须显示）。 |
| `audioKind` | 两者 | 否 | `bgm`（默认，纯音乐）或 `voice`（含语音/歌词）；其它值与 `null` 拒绝。 |
| `audioRightsConfirmed` | 两者 | 仅 `voice` 必填 | 布尔值（不要加引号）。`audioKind: voice` 时必须**显式**为 `true`，表示所有者已确认版权；`bgm` 可省略、可为 `false`。 |
| `audioTextAlt` | 两者 | 仅 `voice` 必填 | 字符串。`voice` 时必须非空，作为语音/歌词的文字替代并显示在播放器旁；`bgm` 可省略或提供非空文字说明（空白等同没有）。 |
| `question` | **仅章节** | 否 | 见 7.1：恰好 `reader` → `author` 两个槽位；时间线写 `question`（哪怕 `null`）都报错。 |
| `seasonEffect` | **仅章节** | 否 | `none`（默认）或 `snow`；时间线写该字段（哪怕 `none`）报错。 |

补充：

- 正文（frontmatter 之后的 Markdown）：时间线可省略；章节必须非空（至少一段非空白内容）。
- 布尔、数字、日期等 YAML 类型要留心：`title: 2026`、`summary: 123`、`audioRightsConfirmed: "true"` 都会被拒绝；含冒号、`#`、引号等的文案请整体加引号。
- frontmatter 内不要出现单独一行 `---`（会被当作结束分隔行）；文件只读 `/content/timeline` 与 `/content/chapters` **顶层**的 `.md` 文件。

## 5. 日期、分簇与排序规则

**日期精度与显示**

- `date` 只有三种精度：年 `YYYY`、月 `YYYY-MM`、日 `YYYY-MM-DD`（公历，月份与日期补零）。`dateEnd` 必须与 `date` 同精度且不早于 `date`。
- 显示始终保留输入的原始字符串与精度：`2031`、`2031-06`、`2031-06-15`；有 `dateEnd` 时显示为 `date – dateEnd`（如 `2031-06 – 2031-12`）。**绝不会**把用于比较的展开边界（如 `2031-06-01`、`2031-12-31`）当作事件日期显示。
- `dateLabel` 条目在节点与索引上显示原始 `dateLabel` 文本，不推断具体日期。

**展开只用于比较**

- 年精度展开为当年 1 月 1 日至 12 月 31 日；月精度展开为当月首日至末日（含闰年 2 月 29 日）；日精度为单日。含 `dateEnd` 时，区间从 `date` 区间的起点到 `dateEnd` 区间的终点（含首尾）。内部用 UTC 日历序号计算，不受运行机器本地时区影响；展开值不进入任何显示文本。

**重叠簇与顺序**

1. 把带结构化日期的**时间线节点**按区间起点升序扫描；下一项的起点 `<=` 当前簇的最大终点（端点相接也算相交）就并入同一簇并更新最大终点。这样能得到重叠的传递闭包：A 与 B 相交、B 与 C 相交时，即使 A 与 C 不相交，三者仍在同一簇。
2. 簇与簇之间按簇内最早的区间起点从早到晚排列。
3. **单条目簇**不需要 `order`，原样显示。
4. **多条目簇**（2 项及以上）中每一项都必须有整数 `order`，且簇内互不重复；显示完全按 `order` 升序，不再按日期、slug 或文件名二次排序。同一 order 数值可以在不同簇中各自使用。
5. 只有 `dateLabel` 的时间线节点不参与已知日期排序，独立进入「时间待补」组（`timeline.undated`），每项必须有唯一整数 `order`，只按 `order` 升序。
6. 缺失、重复或非整数的 `order` 都会让构建失败；错误会带条目文件路径与字段 `order`。缺失/重复的报错一般出现在条目首次进入相应校验时，非整数在读取字段时即报错。

例：A=`2024-01-01` 单日、B=`2024-01` 至 `2024-03`、C=`2024-03-15` 至 `2024-03-20`，三者同簇；若 `order` 分别为 30、10、20，显示顺序是 B → C → A。

**生成给模板的其它派生数据**

- `timeline.years`：所有带结构化日期的时间线节点 `startYear` 去重后升序，`{ label: 'YYYY', id: 'year-YYYY' }`；`dateLabel` 节点不产生年份。没有条目的年份不会出现。
- `timeline.themes`：只从时间线节点收集实际出现的 `theme`；按时间线展示顺序中首次出现排定，`id` 依次为 `theme-1`、`theme-2`…，`entries` 是这些节点的引用（模板据此生成链接列表，不复制正文）。只出现在章节上的主题不会进入 `timeline.themes`。
- 章节不参与时间线分簇与年份/主题索引；章节页的日期字段同样按原精度显示。

## 6. 媒体、授权与 EXIF 隐私

**放置与引用**

- 所有获准使用的图片、音频放在 `public/media/`（可建子目录，如 `public/media/2026/photo.webp`）；构建会把其中所有不以点开头的普通文件复制到 `dist/media/...`。
- frontmatter 的 `cover`、`images[].src`、`audio` 只接受 `media/...` 形式的相对路径，例如 `media/2026/photo.webp` → 产物 `/media/2026/photo.webp`。这些写法全部拒绝：`/media/...`（多写了开头的 `/`）、`./media/...`、`../...`、`media/../x`、反斜杠、盘符、`http(s)://`、`//host/...`、带 `?` 或 `#`、指向隐藏文件。文件必须真实存在，文件名大小写要一致，扩展名要在白名单内。
- 扩展名白名单：图片 `.jpg .jpeg .png .webp .avif .gif`（**不接受 SVG**，避免脚本型媒体）；音频 `.mp3 .m4a .aac .ogg .oga .opus .wav .flac`。扩展名不区分大小写，但文件名其余部分区分大小写。
- Markdown 正文里引用资源要用站点根路径：图片只允许 `![替代文本](/media/实际存在的图片)`（图片扩展名白名单，不接受外链图片、相对路径或音频文件）；站内链接可指向存在的 `/media/...`、`/assets/...`、`/client/...`。`public/media/` 是发布目录：不要把未授权、私人或仅备用的材料放进去——即使没被引用，也会被复制到产物。

**授权与隐私（所有者责任）**

- 只有所有者明确确认可以公开的素材才能放进 `public/media/` 或写进正文。涉及他人的故事、照片、对话或音乐，须先获得对“通过网络页面分享”的明确同意；不要在 Markdown 中写精确住址、单位、日常路线、电话、账号名、可识别第三方身份的信息、聊天截图或未经同意的私人原话。
- 图片发布前请去除不必要的 EXIF/定位元数据并压缩（例如用图像工具“导出为 WebP 并移除元数据”，或 ExifTool 的 `-all=` 清除）；音频也请压缩并确认可公开分发。原始聊天记录、截图、口述材料与未审阅素材不要放进仓库或构建输入。
- `audio` 的授权、曲名/说明文字与版权确认由所有者负责：纯 BGM 用 `audioKind: bgm`（默认），必须写 `audioLabel`；任何作为故事内容的语音/歌词用 `audioKind: voice`，必须显式 `audioRightsConfirmed: true` 并写非空 `audioTextAlt` 文字替代。没有 `audio` 时不要留下任何音频伴随字段（会报错）。音频只会在读者主动操作后播放；没有音频不会渲染播放器。

## 7. 互动、主题与季节效果

### 7.1 章节问题 `question`

- 只在**章节**启用，不是全站门禁，也不锁住首页/时间线/其它章节。它是叙事互动，**不是安全验证或访问控制**：问题与 `acceptedAnswers` 会以静态 JSON 嵌入页面 HTML，任何人查看源代码都能看到；不能公开的内容必须从部署内容中排除。
- 结构：`question.prompt` 非空；`question.slots` 恰好两个，顺序固定为 `reader`（读者/你）→ `author`（作者/我）。顺序错、缺槽、多槽、重复或未知 `id` 都构建失败。只允许 `prompt`、`slots` 两个键。
- 每个槽位只允许 `id`、`label`、`acceptedAnswers`：`label` 非空（可见标签）；`acceptedAnswers` 是非空字符串数组（每项非空，不是多道题，也不可交换槽位）。别名必须由所有者明确列出。
- 比较规则（`src/client/question-match.js`，无依赖的浏览器 ESM，由 `dist/assets/site.js` 导入）：`normalizeAnswer(value) = String(value ?? '').trim().normalize('NFC')`。`slotMatches` 用同一规则比较输入与本槽的每个候选并严格相等；`evaluateAnswer(slots, answers)` 逐槽独立返回 `{ ok, results }`，全部为 `true` 且槽位非空时 `ok` 才为 `true`。**只做首尾空白移除与 Unicode NFC**：不转换大小写、简繁、全半角或 NFKC，不去后缀、标点或内部空白；需要宽容时请在 `acceptedAnswers` 里显式列出别名。答案只存在于当前页面内存，不写 cookie / localStorage / sessionStorage / IndexedDB，不发网络请求。

```yaml
question:
  prompt: "（经所有者确认的问题文案）"
  slots:
    - id: reader
      label: "你（读者）"
      acceptedAnswers: ["（经确认的别名一）", "（经确认的别名二）"]
    - id: author
      label: "我（作者）"
      acceptedAnswers: ["（经确认的别名）"]
```

### 7.2 主题 `theme`

- 可选、非空字符串；仅用于生成有实际条目的索引入口。主题不分大小写归一，`"主题甲"` 与 `"主题甲 "` 首尾空白会去掉；其它写法请自行保持一致。
- 首页/时间线的年份与主题链接只来自模型里的 `years` 与 `themes`，不会出现空入口，也不会为没有条目的年份/主题生成链接。

### 7.3 季节效果 `seasonEffect`

- 仅章节可设置，只接受 `none`（缺省默认）或 `snow`；其它值、`null`、时间线上出现该字段都报错。
- 章节显式写 `snow` 时，模板在 `<body>` 上加 `data-season-effect="snow"` 并提供可随时关闭的按钮钩子；`site.js` 在未启用减少动态效果时短暂呈现（最长 8 秒），不遮挡正文；点击关闭立即停止并移除，键盘可达；`prefers-reduced-motion: reduce` 时不启动。不会根据当前日期全站自动铺满。

### 7.4 正文 Markdown 与链接

- 使用 `markdown-it`（`html: false`）：正文里的原始 HTML 标签与 HTML 注释都会被转义为普通文字显示，不会执行。标题统一降一级（`#` → `<h2>`、`##` → `<h3>` … `h6` 保持 `<h6>`），页面唯一的一级标题由模板的页面主标题负责。正文图片输出与模板图片一致的 `loading="lazy" decoding="async"`（不写死宽高，`alt` 原样保留/转义）。
- 站内链接必须以 `/` 开头：允许固定路由 `/`、`/timeline/`、`/timeline/<slug>/`、`/chapters/<slug>/`（结尾斜杠可省略），或实际存在的 `/media/...`、`/assets/...`、`/client/...` 文件；可用 `?query` 与 `#片段`，纯 `#片段` 也允许。相对路径、裸文件名、协议相对地址（`//host/...`）会被拒绝。
- 每个站内链接/资源目标都会校验存在性：指向不存在的路由、缺失媒体、未复制的资源都会构建失败，错误归到源文件的 `[body]` 字段并包含地址。
- 超链接协议白名单：`http:`、`https:`、`mailto:`、`tel:`。它们只作为读者可点击的普通 `<a>` 超链接，页面不会自动请求这些地址；`javascript:`、`data:`、`vbscript:`、`file:`、`blob:`、未知协议以及用大小写、实体编码、空白/控制字符混淆的写法一律拒绝。正文图片只能是本地 `/media/` 白名单图片，外链图片会被拒绝且不会输出为 `<img>`。
- 页面不加载第三方字体、图片、脚本、埋点或表单；`assets/site.css`、`assets/site.js`、`client/question-match.js` 都是本站本地文件。模板里允许的唯一内嵌 `data:` 是站点图标的 PNG data URI，不产生网络请求。

## 8. 构建、本地预览与部署

### 8.1 构建流程

1. 读取 `src/site.config.mjs`（要求 5 个站点字段为非空字符串）与输入目录；只扫描 `content/timeline/`、`content/chapters/` 顶层非点 `.md`。
2. 解析 frontmatter（`yaml`）与正文（`markdown-it`），执行全部 schema、媒体、关系、链接、分簇与 `order` 校验；一次汇总尽可能多的问题，按 `content/... [字段]: 原因` 输出。
3. 全部内容通过后，才调用 `src/templates/render.mjs` 的 `renderHome` / `renderTimeline` / `renderTimelineEntry` / `renderChapter`；每个函数必须同步返回以 `<!DOCTYPE html>` 开头的完整 HTML 文档。生成器对每次渲染传独立的模型克隆；若模板返回的页面缺少 `<meta name="robots" content="noindex, nofollow">`，会在 `<head>` 开始后自动补一条（已写则保留）。任何模板抛错或返回无效内容都使构建失败。
4. 在输出目录同级的临时目录写出所有页面与复制的资源，再整体替换输出目录；失败时清理临时目录与输出目录。
5. 生成路由：`dist/index.html`、`dist/timeline/index.html`、`dist/timeline/<slug>/index.html`（每条时间线）、`dist/chapters/<slug>/index.html`（每条章节）。都是独立目录索引页，不依赖客户端路由或重写规则，可直接打开/刷新深层链接。

### 8.2 命令行选项（主要用于自动化测试与排查；日常默认即可）

```text
npm run build -- [--content <dir>] [--public <dir>] [--templates <dir>]
                 [--assets <dir>] [--client <dir>] [--out <dir>] [--quiet]
npm run preview -- [--port <0-65535>] [--dir <dir>] [--host 127.0.0.1|localhost]
```

- 相对路径以仓库根目录为基准。默认：`content`、`public`、`src/templates`、`src/assets`、`src/client`、`dist`。
- `--content` 指向的内容根下必须有 `timeline/`、`chapters/` 子目录（没有文件则为空站点）；`--public` 只复制其下 `media/**`；`--client` 默认含 `question-match.js`。
- 为防误删，`--out` 不能是磁盘根、仓库根、当前目录、用户主目录，也不能与仓库的 `content/`、`public/`、`src/`、`scripts/`、`test/`、`docs/`、`node_modules/`、`.git/`、`package.json` 等关键路径有任何重叠（无论其它选项指向哪里）；违反时构建在触碰任何文件前失败。测试全部输出到系统临时目录，绝不向仓库的 `content/` 或 `src/` 写入。
- `--quiet` 只在成功时抑制摘要输出；失败仍打印错误。

### 8.3 本地预览

`npm run preview` 用 Node 内置 `http` 启动只监听 `127.0.0.1` 的静态服务（默认端口 4173，可用 `--port` 或环境变量 `PORT` 改；`--dir` 默认 `dist`）。行为：`/`、`/timeline/`、`/timeline/<slug>/`、`/chapters/<slug>/` 等目录地址返回其 `index.html`；缺结尾斜杠的目录 301 到带斜杠地址（保留查询串）；不存在的路径、没有 `index.html` 的目录、越界路径一律 404（不提供目录列表；路径里有 `..`、反斜杠、空字节或畸形编码会被 400/404 拒绝）；非 GET/HEAD 返回 405。它只用于本地检查，不是生产部署服务。请通过 HTTP 预览，不要用 `file://` 直接打开（站内资源使用根路径 `/assets/...`、`/media/...`）。

### 8.4 测试与夹具

- `npm test` 运行 `node --test test/*.test.mjs`，当前共 **100** 项：日期解析/区间/显示、分簇与 `order`、`question-match.js` 纯函数、Markdown 安全与链接校验、内容 schema/媒体/音频/问题/关系、工程配置（package/锁文件/Netlify/gitignore）、构建器 CLI 集成（固定路由、白名单产物、空内容、失败清理、可重复构建、模板失败、参数错误与 `--out` 安全）、本地预览服务器，以及生产输入（真实空内容）与“真实模板 + 合成夹具内容”的联调。
- 所有测试离线可跑，不依赖 Playwright 或浏览器；`test/fixtures/**` 全部是明显标注为夹具的合成内容、合成占位媒体字节、合成模板与合成样式，**生产构建永远不会读取它们**。真实的 `content/` 只有 `.gitkeep` 与空白模板。
- 测试通过不代表浏览器视觉/读屏/真机验收；上线前仍应另行进行浏览器与设备检查并记录证据。

### 8.5 依赖、锁文件与 Netlify

- `package.json`：`"type": "module"`、`engines.node: ">=24.22.3 <25"`、脚本 `build` / `test` / `preview`；`dependencies` 为精确版本 `markdown-it: 15.1.1`、`yaml: 2.9.1`。`package-lock.json` 由真实 `npm install` 生成，请用 `npm ci` 安装，不要手写或删除锁文件，也不要提交其它包管理器的锁文件。
- `netlify.toml`：`[build] command = "npm run build"`、`publish = "dist"`；`[build.environment] NODE_VERSION = "24.22.3"`。Netlify 应在仓库根执行构建（其默认安装步骤使用 npm 与 `package-lock.json`），成功后发布 `dist/`。
- Node 24.22.3 在 Netlify 构建镜像上的可用性以 Netlify 官方文档为准（<https://docs.netlify.com/configure-builds/manage-dependencies/#node-js-version>；Node 版本信息 <https://nodejs.org/en/about/previous-releases>）。**2026-12-20 首次部署已成功**：推送到 `main` 后 Netlify 按 `netlify.toml` 自动构建并发布，线上首页/时间线与本地空内容构建一致（标题“我的故事”、空态、同源资源可访问）；未逐行查看 Netlify 构建日志。本地 `npm run build` 成功本身不等于线上已验证，后续仍应在每次上线后实际访问检查。
- 部署沿用现有 GitHub → Netlify 链路：推送到 `main` 会自动按 `netlify.toml` 构建并发布 `dist/`，因此推送前须获得所有者明确授权。Deploy Preview、生产部署、修改 Netlify 后台都是独立动作，不在日常内容维护里自动执行。上线前请核对：生产分支与环境变量正确、没有私密/未授权内容进入待推送的提交与历史、GitHub 仓库可见性与 Netlify 访问范围符合预期。
- 直接访问深层链接与刷新依赖各路由的实体 `index.html`（已生成），不依赖 SPA 重写；不存在的路径由 Netlify 返回 404。

## 9. 私人草稿、未发布材料与 noindex 的边界

### 9.1 什么会被发布

- `content/timeline/`、`content/chapters/` 里的每个 `.md`，以及 `public/media/` 里的每个非点文件，都视为“准备公开发布”；放进去并参与构建/推送就等于准备上线，而不仅是本地预览。
- 私人草稿、原始日记/聊天记录/截图/口述材料请留在**仓库外**。若确需在仓库内保留本地私有目录，请使用以下名字（`.gitignore` 已忽略）并确认它们不在 `content/timeline/`、`content/chapters/`、`public/media/` 内：`drafts/`、`private/`、`local-private/`、任意层级的 `_drafts/` 或 `_private/`、`*.private.md`、`*.draft.md`。构建器只读取两个内容目录顶层的非点 `.md` 与 `public/media/`，**完全不读取**这些私有目录，也不读取 `content/_templates/`、`test/fixtures/`、`docs/`。
- 警告：`content/timeline/` 或 `content/chapters/` 里任何顶层 `.md` 都会被读取并参与校验（不会因为文件名以下划线开头或被视为“草稿”而忽略；非法 slug 会报错）。不要把私人草稿放进这两个目录再指望 `.gitignore` 或构建器忽略它。
- `.gitignore` 还忽略 `node_modules/`、`dist/`、`coverage/`、`.netlify/`、日志、临时目录/文件、`.env*` 等。`.gitignore` 不能清除已经提交或推送的历史内容。推送前请检查工作树差异、未跟踪文件与未推送提交历史；发现敏感内容立即停止，交给所有者决定，绝不自行重写/强推远端历史。

### 9.2 `noindex` 与访问控制

- 每个生成的页面都包含 `<meta name="robots" content="noindex, nofollow">`（模板若遗漏由构建器自动补上），用于向遵守规则的搜索引擎表达“不希望索引”。它**不是访问控制**：任何拿到 URL 的人仍可直接访问，静态站点的 HTML、CSS、JS、图片、音频、嵌入的问题数据与答案、站内链接都能被查看或下载。
- 章节问题、隐藏入口、未被索引、只把链接发给特定读者，都不构成保密机制。不能公开的内容不要写进仓库或构建输入，也不要上传到部署产物；若确实需要受限访问，应另行设计服务端/平台级访问控制（如平台访问保护），这不是本静态站点或答题功能能提供的。
- 站点不收集、不上报答题内容、访问者身份或阅读行为；不使用分析、追踪像素、评论、外部表单或第三方字体/图片。发布前仍应由所有者确认 GitHub 仓库是否公开、Netlify 访问权限、是否希望被索引以及每一项内容的分享授权。

## 10. 常见构建错误速查

| 典型报错（字段） | 处理 |
| --- | --- |
| `[title]` 缺少必填字段/必须非空 | 填 `title`。 |
| `[frontmatter]` 缺少有效的 YAML frontmatter / YAML 解析失败 | 文件必须以单独一行 `---` 开始和结束；检查引号、缩进、重复键。 |
| `[slug]` 不是合法 slug | 重命名文件：仅小写字母、数字、单个短横线；slug 不写在 frontmatter。 |
| `[date]`/`[dateEnd]` 格式无效、不是合法日历日期、精度不同、早于 | 用 `YYYY`/`YYYY-MM`/`YYYY-MM-DD`（补零）；`dateEnd` 与 `date` 同精度且不早于；无可靠日期改用 `dateLabel` + `order`。 |
| `[order]` 必须提供整数 / 重复 / 必须是整数 | 多条目重叠簇内每项与「时间待补」每项都要有唯一整数 `order`；检查重复值与小数/字符串。 |
| `[chapter]`/`[timelineRef]` 指向不存在的章节/节点；`chapter 仅时间线节点使用` 等 | 检查目标 slug 是否拼对、文件是否存在；章节与时间线的字段不要写反。 |
| `[cover]`/`[images[i].src]`/`[audio]` …只接受 public/media… / 不存在 / 扩展名不被支持 / 目录穿越 | 文件真实放进 `public/media/`，frontmatter 写 `media/...`（无开头斜杠），格式与扩展名在白名单内；`[images[i].alt]`/`[coverAlt]` 必须显式给字符串（装饰图给 `""`）。 |
| `[audioLabel]` 必须同时提供非空 audioLabel；`[audioKind]` 只能是 bgm 或 voice；voice 需要 `[audioRightsConfirmed]` true 与 `[audioTextAlt]` | 补全音频字段；没有 `audio` 就删掉全部音频伴随字段；voice 必须版权确认 `true` 且文字替代非空。 |
| `[question.slots]` 恰好两个槽位、`[question.slots[i].id]` 顺序/id 错误、`[question.slots[i].acceptedAnswers...]` | 按 `reader` → `author` 顺序写两个槽位；每槽 `label` 非空、`acceptedAnswers` 为非空字符串数组且每项非空；时间线不能有 `question`。 |
| `[seasonEffect]` 只能是 none 或 snow / 仅章节可设置 | 删除时间线上的该字段；章节只写 `none` 或 `snow`。 |
| `[summary]` 至少需要 summary、Markdown 正文或有效的 chapter 引用之一 | 给时间线条目补摘要、正文或 `chapter`；摘要为空/空白不算。 |
| `[body]` 站内地址指向不存在的路由或资源 / 不允许的链接协议 / 正文图片只允许… / 内部链接必须以 / 开头 | 改成存在的站内根路径（或删除断链），把危险协议/外链图片移除；正文图片只引用本地 `/media/` 图片。 |
| `[xxx]` 未知字段 | 检查拼写；`slug`、`type` 不写在 frontmatter；章节不要写 `order`/`chapter`，时间线不要写 `timelineRef`/`question`/`seasonEffect`。 |

修改后重新运行 `npm run build`；有多个问题时构建器会尽量一次全部列出，按文件与字段逐项修复即可。

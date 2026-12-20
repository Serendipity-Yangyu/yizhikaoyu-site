---
# ═══════════════════════════════════════════════════════════════════
# 时间线节点 · 空白模板（不含任何真实故事）
# 用法：把本文件复制到 content/timeline/<slug>.md 再填写。
#   · <slug> 就是文件名（不含 .md）：只用小写 a-z、数字 0-9 和短横线，例如 first-snow-day。
#   · content/_templates/ 不会被构建读取；只有 content/timeline/ 顶层的 .md 会发布。
#   · 填完运行 npm run build；有错误会列出文件、字段与原因。
#   · 正文写在下方第二个 --- 之后（标准 Markdown，可留空）；原始 HTML 标签会被转义成文字显示。
#   · 正文里的标题请从 # 开始写：构建时会自动降一级（# → h2），页面唯一的一级标题由站点模板负责。
# ═══════════════════════════════════════════════════════════════════

title: ""                         # 必填：节点标题

# ── 日期：两种方式二选一 ──────────────────────────────────────────
# 方式 A：结构化日期，时间线按原精度显示，不做推断。
date: ""                          # 必填其一：YYYY、YYYY-MM 或 YYYY-MM-DD（例：2031-06-15）
# dateEnd: ""                     # 可选：结束日期，与 date 同精度且不能早于 date
#
# 方式 B：没有可靠日期时删除上面的 date 行，改用下面两行（显示文字 + 唯一整数 order）。
# dateLabel: "时间待补（请替换为真实显示文字）"
# order: 1

# ── 内容：summary / 正文 / chapter 引用，至少要有一样 ───────────────
summary: ""                       # 可选短摘要；留空或不写都可以，仍可通过正文或 chapter 进入详情

# chapter: some-chapter-slug      # 可选：指向 content/chapters/<slug>.md 的 slug（不含 .md）

# ── 可选：封面与图集（文件必须真实存在于 public/media/）───────────
# cover: media/example-cover.webp
# coverAlt: ""                    # 有 cover 时必须写："" 表示装饰封面；有意义的封面写画面描述
# images:
#   - src: media/example-inline.webp
#     alt: ""                     # 必填字符串："" 表示装饰图；有意义的图片写画面描述
#     caption: ""                 # 可选题注；留空或不写都不会显示空题注

# ── 可选：本地音频（只在读者主动播放后出声；授权责任归所有者）──────
# audio: media/example-bgm.mp3
# audioLabel: ""                  # 有 audio 时必填且非空：曲名或曲目说明，显示在播放器旁
# audioKind: bgm                  # bgm（默认，纯音乐）或 voice（含语音/歌词）
# audioRightsConfirmed: true      # 仅 audioKind: voice 时必须为 true（确认版权已获授权）
# audioTextAlt: ""                # 仅 audioKind: voice 时必须非空：语音/歌词的文字替代

# ── 可选：分类 ───────────────────────────────────────────────────
# theme: ""                       # 非空字符串；只有时间线上实际出现的主题才会生成入口
---

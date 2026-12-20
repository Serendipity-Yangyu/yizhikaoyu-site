---
# ═══════════════════════════════════════════════════════════════════
# 专题章节 · 空白模板（不含任何真实故事）
# 用法：把本文件复制到 content/chapters/<slug>.md 再填写。
#   · <slug> 就是文件名（不含 .md）：只用小写 a-z、数字 0-9 和短横线。
#   · content/_templates/ 不会被构建读取；只有 content/chapters/ 顶层的 .md 会发布。
#   · 章节必须有非空正文；填完运行 npm run build。
#   · 正文在下方第二个 --- 之后。原始 HTML 标签会被转义成文字显示。
#   · 正文里的标题请从 # 开始写：构建时会自动降一级（# → h2），页面唯一的一级标题由站点模板负责。
# ═══════════════════════════════════════════════════════════════════

title: ""                         # 必填：章节标题
summary: ""                       # 可选短摘要

# ── 可选：日期（不写就不显示日期）──────────────────────────────────
# date: ""                        # YYYY、YYYY-MM 或 YYYY-MM-DD
# dateEnd: ""                     # 可选；与 date 同精度且不早于 date
# dateLabel: ""                   # 只在没有 date 时使用；不可与 date 同时出现

# ── 可选：关联时间线节点 ────────────────────────────────────────────
# timelineRef: some-timeline-slug # 指向 content/timeline/<slug>.md 的 slug；章节页会给出返回该节点的链接

# ── 可选：封面与图集（文件必须真实存在于 public/media/）───────────
# cover: media/example-cover.webp
# coverAlt: ""                    # 有 cover 时必须写："" 表示装饰封面；有意义的封面写画面描述
# images:
#   - src: media/example-inline.webp
#     alt: ""                     # 必填字符串："" 表示装饰图；有意义的图片写画面描述
#     caption: ""                 # 可选题注；留空或不写都不会显示空题注

# ── 可选：本地音频（只在读者主动播放后出声；授权责任归所有者）──────
# audio: media/example-voice.mp3
# audioLabel: ""                  # 有 audio 时必填且非空：曲名或曲目说明
# audioKind: bgm                  # bgm（默认，纯音乐）或 voice（含语音/歌词）
# audioRightsConfirmed: true      # 仅 audioKind: voice 时必须为 true
# audioTextAlt: ""                # 仅 audioKind: voice 时必须非空：语音/歌词的文字替代

# ── 可选：章节问题（只在章节启用，不是访问控制，答案可被查看源码）────
# 恰好两个槽位，顺序固定：reader（你/读者）→ author（我/作者）。
# 每槽有独立 label 与 acceptedAnswers（同义答案列表，每项非空字符串；不要写真实答案到模板里）。
# question:
#   prompt: "请替换为经所有者确认的问题文案"
#   slots:
#     - id: reader
#       label: "你（读者）"
#       acceptedAnswers: ["示例别名一", "示例别名二"]
#     - id: author
#       label: "我（作者）"
#       acceptedAnswers: ["示例别名三"]

# ── 可选：分类与章节效果 ────────────────────────────────────────────
# theme: ""                       # 非空字符串分类
# seasonEffect: none              # 可选 none（默认）或 snow；仅章节可设置，时间线节点写它会报错
---

（模板占位）请把这一段替换为经过所有者确认、可以公开的章节正文，并删除本段和下面的占位链接。下面的链接故意指向不存在的页面：只要它还在，构建就会失败，用来防止把空白模板原样发布。

[模板占位链接：替换正文后请删除本段](/chapters/template-placeholder-delete-me/)

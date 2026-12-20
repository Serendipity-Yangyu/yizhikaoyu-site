// 构建/校验错误的统一表示。
// 每条 issue 尽量带相对文件路径（如 content/timeline/foo.md）与字段路径（如 dateEnd、images[0].alt）。

/**
 * @param {string|null} file 相对文件路径（尽量不用绝对路径）
 * @param {string|null} field 字段路径
 * @param {string} message 人类可读的原因
 */
export function issue(file, field, message) {
  return { file: file ?? null, field: field ?? null, message };
}

export function formatIssue({ file, field, message }) {
  const where = [file, field ? `[${field}]` : null].filter(Boolean).join(' ');
  return where ? `${where}: ${message}` : message;
}

export function formatIssues(issues) {
  return issues.map(formatIssue).join('\n');
}

export class BuildError extends Error {
  /**
   * @param {Array<{file: string|null, field: string|null, message: string}>} issues
   * @param {string} [message]
   */
  constructor(issues, message) {
    const list = Array.isArray(issues) ? issues : [];
    super(message ?? (`构建失败（${list.length} 个问题）：\n${formatIssues(list)}`));
    this.name = 'BuildError';
    this.issues = list;
  }
}

/** 把任意异常转成一条可排版的 issue，便于 CLI 输出。 */
export function toIssue(error, file = null, field = null) {
  if (error instanceof BuildError) return error.issues[0] ?? issue(file, field, error.message);
  return issue(file, field, error?.message ?? String(error));
}

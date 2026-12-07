/**
 * One CSV cell, always quoted. A value starting with = + - @ (or a tab / carriage return) is prefixed with '
 * so a spreadsheet shows it as text instead of evaluating it as a formula (CSV / formula injection): record
 * fields are typed by users, and the exports are opened by admins in Excel.
 */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

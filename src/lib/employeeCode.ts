// Employee ID comparison: IDs in MDM and IDs typed into Excel/Interorbit often differ only by leading zeros (709103 / 00709103),
// so leading zeros are stripped before comparing; otherwise they must match exactly.
// Never treat a row as the same person just because a fuzzy LIKE query happened to return it.

export function normalizeEmployeeCode(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, '') : text.toUpperCase();
}

export function sameEmployeeCode(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeEmployeeCode(a);
  return Boolean(left) && left === normalizeEmployeeCode(b);
}

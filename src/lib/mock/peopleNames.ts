import { findMockPerson } from './people';

/** Owner fields hold either "Name, Name" or the JSON array the people picker submits. */
export function parseMdmNames(raw: string | null | undefined): string[] {
  const text = (raw || '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map((p) => String(p?.name || p?.code || '')).filter(Boolean);
  } catch { /* plain list */ }
  return text.split(',').map((s) => s.trim()).filter(Boolean).map((s) => findMockPerson(s)?.displayName || s);
}

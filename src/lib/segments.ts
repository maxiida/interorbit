// The generic segment list used by the UI. Records stored under the older names are mapped on read,
// so no data migration is needed yet.

export type SegmentGroup = 'admin' | 'media' | 'assoc' | 'other'

export const SEGMENT_GROUPS: Record<SegmentGroup, { label: string; color: string }> = {
  admin: { label: 'Government', color: '#60A5FA' },
  media: { label: 'Media', color: '#A78BFA' },
  assoc: { label: 'Industry & Community', color: '#818CF8' },
  other: { label: 'Other', color: '#94A3B8' },
}

export const SEGMENTS: ReadonlyArray<{ name: string; group: SegmentGroup; threshold: number; tooltip: string; legacy: string[] }> = [
  { name: 'Regulators', group: 'admin', threshold: 1, tooltip: 'Agencies with oversight, licensing, tax or policy authority over your business.', legacy: ['Industry Regulators', 'Consumer Protection & Trade', 'Tax Authorities', 'Environmental Agencies', 'Economic Development Agencies'] },
  { name: 'Elected officials', group: 'admin', threshold: 1, tooltip: 'Elected officials, their offices and general-purpose government.', legacy: ['State & Local Government', 'Communications & Public Affairs', 'Public Works & City Services'] },
  { name: 'Public safety', group: 'admin', threshold: 1, tooltip: 'Emergency management, fire, police and courts.', legacy: ['Emergency Management & Safety', 'Law Enforcement & Courts'] },
  { name: 'Media', group: 'media', threshold: 3, tooltip: 'National, regional, local and trade press, plus independent creators.', legacy: ['National Media', 'State & Regional Media', 'Local Media', 'Business Media', 'Creators & KOLs', 'KOL'] },
  { name: 'Industry associations', group: 'assoc', threshold: 1, tooltip: 'Trade associations, professional societies and chambers of commerce.', legacy: ['Trade Associations', 'Chambers of Commerce'] },
  { name: 'Community & nonprofits', group: 'assoc', threshold: 1, tooltip: 'Neighborhood groups, charities and civic organizations.', legacy: ['Community & Neighborhood Organizations'] },
  { name: 'Academia & experts', group: 'assoc', threshold: 1, tooltip: 'Universities, think tanks and independent experts.', legacy: ['Universities & Think Tanks', 'Industry Experts'] },
  { name: 'Business partners', group: 'assoc', threshold: 1, tooltip: 'Alliances, coalitions and commercial partners.', legacy: ['Business Alliances & Coalitions'] },
]

export const SEGMENT_NAMES = [...SEGMENTS.map((s) => s.name), 'Other']

const BY_NAME = new Map<string, string>(
  SEGMENTS.flatMap((s) => [s.name, ...s.legacy].map((n) => [n.toLowerCase(), s.name] as const)),
)

/** Current segment for any stored name (old names may carry a "≥N" suffix). Unknown names pass through. */
export function toSegment(name?: string | null) {
  const base = (name || '').replace(/\s*≥\s*\d+\s*$/, '').trim()
  return BY_NAME.get(base.toLowerCase()) || base
}

export function segmentGroupOf(name?: string | null): SegmentGroup {
  const segment = toSegment(name)
  return SEGMENTS.find((s) => s.name === segment)?.group || 'other'
}

/** Every stored name (current and legacy) that belongs to a segment. */
export function storedNamesFor(segment: string) {
  const found = SEGMENTS.find((s) => s.name === segment)
  if (!found) return [segment]
  return [found.name, ...found.legacy.flatMap((n) => [n, `${n} ≥2`, `${n} ≥3`])]
}

const PRIORITY_SHORT: Record<string, string> = {
  'High Priority': 'High',
  'Keep in Touch': 'Medium',
  'Needs Improvement': 'Low',
}

export const priorityLabel = (priority?: string | null) => PRIORITY_SHORT[priority || ''] || priority || ''

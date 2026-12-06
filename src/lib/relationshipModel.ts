// The relationship model (docs/relationship-model.md v4.1): Type, Level, Relationship strength, Stance, Focus areas.
// Every label used in lists and cards is a short name of 12 characters or fewer; the full name goes in tooltips,
// filters and detail views. Records stored with the older fields are mapped on read (see the legacy helpers below),
// so pages can switch to this model before any data migration.

import { toSegment } from '@/lib/segments'

// ── Type: 20 types in 5 groups ──────────────────────────────────────────────

export type TypeGroup = 'gov' | 'media' | 'biz' | 'soc' | 'people' | 'other'

export const TYPE_GROUPS: Record<TypeGroup, { label: string; color: string }> = {
  gov: { label: 'Government', color: '#60A5FA' },
  media: { label: 'Media', color: '#A78BFA' },
  biz: { label: 'Business', color: '#2DD4BF' },
  soc: { label: 'Society', color: '#F472B6' },
  people: { label: 'People', color: '#FBBF24' },
  other: { label: 'Other', color: '#94A3B8' },
}

export interface RelationshipTypeDef {
  short: string
  full: string
  group: TypeGroup
  description: string
}

export const RELATIONSHIP_TYPES: ReadonlyArray<RelationshipTypeDef> = [
  { short: 'Federal', full: 'Federal Executive', group: 'gov', description: 'The White House and federal departments.' },
  { short: 'Congress', full: 'U.S. Congress', group: 'gov', description: 'Members of Congress, committees and their staff.' },
  { short: 'Regulator', full: 'Regulatory Agencies', group: 'gov', description: 'Independent regulators such as the SEC, FTC, FCC, FDA, EPA and state utility commissions.' },
  { short: 'State Gov', full: 'State Government', group: 'gov', description: "Governors' offices, state legislatures, state departments and economic development agencies." },
  { short: 'Local Gov', full: 'Local Government', group: 'gov', description: 'Mayors, city and county councils, planning, permitting and public safety.' },
  { short: 'Foreign Gov', full: 'Foreign Government', group: 'gov', description: 'Foreign governments, embassies, consulates and international organizations.' },
  { short: 'Media', full: 'News & Trade Media', group: 'media', description: 'National, business, trade and local press, TV and radio.' },
  { short: 'Creator', full: 'Creators & KOLs', group: 'media', description: 'Independent creators, podcasters and newsletter writers.' },
  { short: 'Association', full: 'Associations', group: 'biz', description: 'Trade associations, chambers of commerce, standards bodies and coalitions.' },
  { short: 'Investor', full: 'Investors', group: 'biz', description: 'Institutional shareholders, funds and investment banks.' },
  { short: 'Analyst', full: 'Analysts & Ratings', group: 'biz', description: 'Sell-side and industry analysts, rating agencies and proxy advisors.' },
  { short: 'Partner', full: 'Business Partners', group: 'biz', description: 'Strategic partners, key suppliers and peer companies.' },
  { short: 'Advisor', full: 'Advisors & Agencies', group: 'biz', description: 'Law, consulting, public relations and lobbying firms.' },
  { short: 'Utility', full: 'Utilities', group: 'biz', description: 'Power, water and gas utilities.' },
  { short: 'Academia', full: 'Universities & Schools', group: 'soc', description: 'Universities, research labs and community colleges.' },
  { short: 'Think Tank', full: 'Think Tanks', group: 'soc', description: 'Think tanks and policy research institutes.' },
  { short: 'NGO', full: 'NGOs & Foundations', group: 'soc', description: 'Advocacy groups, foundations and charities.' },
  { short: 'Community', full: 'Community Groups', group: 'soc', description: 'Neighborhood, resident and local civic groups.' },
  { short: 'Labor', full: 'Labor Unions', group: 'soc', description: 'Labor unions and their locals.' },
  { short: 'Individual', full: 'Notable Individuals', group: 'people', description: 'Public figures, athletes, former officials and business leaders without an organization.' },
]

export const OTHER_TYPE: RelationshipTypeDef = { short: 'Other', full: 'Other', group: 'other', description: 'Not classified yet.' }

const TYPE_BY_SHORT = new Map(RELATIONSHIP_TYPES.map((t) => [t.short.toLowerCase(), t] as const))

export function typeDef(short?: string | null): RelationshipTypeDef {
  return TYPE_BY_SHORT.get((short || '').trim().toLowerCase()) || OTHER_TYPE
}

export const typeGroupOf = (short?: string | null): TypeGroup => typeDef(short).group

// ── Level: position inside their own organization ───────────────────────────

export type ContactLevel = 'Exec' | 'Senior' | 'Director' | 'Manager' | 'Staff'

export const CONTACT_LEVELS: ReadonlyArray<{ short: ContactLevel; full: string; description: string }> = [
  { short: 'Exec', full: 'Executive', description: 'Head of the organization: governor, secretary, senator, mayor, editor-in-chief, CEO.' },
  { short: 'Senior', full: 'Senior Leadership', description: 'The leadership team around the head: deputy secretary, chief of staff, C-suite, partner.' },
  { short: 'Director', full: 'Director', description: 'Runs an area: agency director, senior reporter or columnist, VP, portfolio manager.' },
  { short: 'Manager', full: 'Manager', description: 'Owns specific work: program manager, legislative aide, beat reporter, analyst.' },
  { short: 'Staff', full: 'Staff', description: 'Day-to-day contact: staff, schedulers, assistants, producers.' },
]

/** Exec and Senior contacts count as key contacts on the dashboards. */
export const isKeyContact = (level?: string | null) => level === 'Exec' || level === 'Senior'

// ── Relationship strength: one internal person ↔ the contact ───────────────

export type RelationshipStrength = 0 | 1 | 2 | 3 | 4

export const RELATIONSHIP_STRENGTHS: ReadonlyArray<{ value: RelationshipStrength; short: string; full: string; description: string }> = [
  { value: 0, short: 'None', full: 'No contact', description: 'We want to know them but have not met.' },
  { value: 1, short: 'Met', full: 'Acquaintance', description: 'We have met and they remember us.' },
  { value: 2, short: 'Working', full: 'Working relationship', description: 'We work together; they take our meetings.' },
  { value: 3, short: 'Trusted', full: 'Trusted', description: 'We can call them directly and they speak candidly.' },
  { value: 4, short: 'Advocate', full: 'Advocate', description: 'They speak up for us, make introductions and vouch for us.' },
]

/** One colour ramp for strength levels 0–4 (grey → blue → teal → green), so stronger reads as warmer at a glance. */
export const STRENGTH_COLORS: readonly string[] = ['#64748b', '#93b4e6', '#4f8dff', '#22c5d6', '#34d399']

/** A target counts as covered once someone holds a Working relationship or stronger. */
export const COVERED_STRENGTH: RelationshipStrength = 2

// ── Stance ──────────────────────────────────────────────────────────────────

export type Stance = 'ally' | 'neutral' | 'critic' | 'unknown'

export const STANCES: Record<Stance, { short: string; full: string; color: string }> = {
  ally: { short: 'Ally', full: 'Supportive', color: '#34d399' },
  neutral: { short: 'Neutral', full: 'Neutral', color: 'rgba(255,255,255,0.4)' },
  critic: { short: 'Critic', full: 'Critical', color: '#fb7185' },
  unknown: { short: 'Unknown', full: 'Unknown', color: 'transparent' },
}

// ── Focus areas: configurable per customer; this is the tech / semiconductor template ──

export const FOCUS_AREAS: ReadonlyArray<{ short: string; full: string; group: 'Policy' | 'Operations' | 'People' | 'Company' }> = [
  { short: 'AI Policy', full: 'AI Policy & Regulation', group: 'Policy' },
  { short: 'Export', full: 'Export Controls', group: 'Policy' },
  { short: 'Trade', full: 'Trade & Tariffs', group: 'Policy' },
  { short: 'Tax', full: 'Tax & Incentives', group: 'Policy' },
  { short: 'Antitrust', full: 'Antitrust & Competition', group: 'Policy' },
  { short: 'Privacy', full: 'Privacy & Data Protection', group: 'Policy' },
  { short: 'Security', full: 'National & Cyber Security', group: 'Policy' },
  { short: 'Chips', full: 'Semiconductors', group: 'Operations' },
  { short: 'Data Centers', full: 'Data Centers', group: 'Operations' },
  { short: 'Energy', full: 'Energy & Utilities', group: 'Operations' },
  { short: 'Environment', full: 'Water & Environment', group: 'Operations' },
  { short: 'Permits', full: 'Permitting & Land Use', group: 'Operations' },
  { short: 'Supply Chain', full: 'Supply Chain', group: 'Operations' },
  { short: 'Workforce', full: 'Workforce & Immigration', group: 'People' },
  { short: 'Labor', full: 'Labor Relations', group: 'People' },
  { short: 'STEM', full: 'STEM Education', group: 'People' },
  { short: 'Finance', full: 'Capital Markets', group: 'Company' },
  { short: 'ESG', full: 'ESG & Sustainability', group: 'Company' },
  { short: 'Reputation', full: 'Brand & Reputation', group: 'Company' },
  { short: 'Crisis', full: 'Crisis Response', group: 'Company' },
]

/** Maintenance cadence: key contacts not reached within this many days are overdue. */
export const OVERDUE_DAYS = { key: 60, other: 120 } as const

// ── Legacy mapping: read the new fields from records stored with the old ones ──

interface LegacyFields {
  targetCategoryList?: string | null
  stakeholderType?: string | null
  adminLevel?: string | null
  titleLevel?: string | null
  contactTitle?: string | null
  orgName?: string | null
}

/** Type for a record stored with the old segment, stakeholder type and government level. */
export function legacyType(record: LegacyFields): string {
  const segment = toSegment(record.targetCategoryList)
  const level = (record.adminLevel || '').trim()
  const org = record.orgName || ''
  const govByLevel = () => {
    if (level === 'Federal') return /congress|senate|house of representatives/i.test(org) ? 'Congress' : 'Federal'
    if (level === 'State') return 'State Gov'
    return 'Local Gov'
  }
  switch (segment) {
    case 'Regulators':
      return level === 'Federal' ? 'Regulator' : govByLevel()
    case 'Elected officials':
    case 'Public safety':
      return govByLevel()
    case 'Media':
      return /creator|kol|podcast|youtube|newsletter/i.test(record.targetCategoryList || '') ? 'Creator' : 'Media'
    case 'Industry associations':
      return 'Association'
    case 'Community & nonprofits':
      return /foundation|charit|nonprofit|advocacy/i.test(org) ? 'NGO' : 'Community'
    case 'Academia & experts':
      return /institute|think tank|policy center|brookings|heritage/i.test(org) ? 'Think Tank' : 'Academia'
    case 'Business partners':
      return 'Partner'
  }
  const stakeholder = record.stakeholderType || ''
  if (/government/i.test(stakeholder)) return govByLevel()
  if (/media/i.test(stakeholder)) return 'Media'
  if (/association/i.test(stakeholder)) return 'Association'
  return 'Other'
}

/** Level for a record stored with Senior / Mid-level / Junior, refined by the job title where it is clear. */
export function legacyLevel(record: LegacyFields): ContactLevel {
  const title = (record.contactTitle || '').trim()
  // Assistants and secretaries to an executive are staff, not the executive
  if (/\b(executive secretary|executive assistant|assistant to|scheduler)\b/i.test(title)) return 'Staff'
  if (/\b(governor|mayor|senator|representative|secretary|commissioner|editor-in-chief|publisher|ceo|president|executive director|chair(man|woman|person)?)\b/i.test(title) && !/\b(deputy|vice|assistant|associate|under)\b/i.test(title)) return 'Exec'
  if (/\b(chief of staff|vice president|deputy (secretary|mayor|governor|administrator|commissioner)|under ?secretary|managing editor|partner|general counsel|chief \w+ officer)\b/i.test(title)) return 'Senior'
  if (/\b(director|division chief|bureau chief|chief correspondent|senior reporter|columnist|head)\b/i.test(title)) return 'Director'
  if (/\b(manager|reporter|analyst|aide|officer|coordinator|editor|lead|correspondent)\b/i.test(title)) return 'Manager'
  const old = (record.titleLevel || '').trim()
  if (old === 'Senior') return 'Senior'
  if (old === 'Mid-level') return 'Director'
  if (old === 'Junior') return 'Manager'
  return 'Staff'
}

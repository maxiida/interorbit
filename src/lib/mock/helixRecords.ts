// Demo relationships for the fictional Helix Dynamics (AI chips and data centers; HQ in San Jose, CA).
// They carry the new relationship fields directly and cover all 20 types. Dates are relative to today,
// so overdue contacts and follow-ups stay current. Legacy fields are filled to match, so older code keeps working.

import type { MockPrmRecord } from '@/lib/mock/records'
import type { Connection } from '@/lib/relationshipView'
import { typeGroupOf, type ContactLevel, type RelationshipStrength, type Stance } from '@/lib/relationshipModel'

type C = [name: string, office: string, strength: RelationshipStrength, role?: Connection['role']]
type Row = [
  name: string, title: string, org: string, city: string, region: string, office: string,
  type: string, level: ContactLevel, stance: Stance, focus: string[], connections: C[],
  daysAgo: number | null, interactions: number, note: string, nextStep?: [text: string, dueInDays: number],
]

const HQ = 'HQ'
const LA = 'Los Angeles Office'
const SF = 'San Francisco Office'
const SD = 'San Diego Office'
const CA = 'California'

const ROWS: Row[] = [
  // HQ-held relationships
  ['Rep. Laura Chen', 'Member, House Energy & Commerce Committee', 'U.S. House of Representatives', 'Washington', HQ, '', 'Congress', 'Exec', 'ally', ['AI Policy', 'Privacy'], [['Jason Ward', HQ, 3], ['Sarah Thompson', 'Washington, DC Office', 2, 'Support']], 5, 7, 'Briefed her staff on the AI chip export framework'],
  ['James Patel', 'Director, Office of Export Enforcement', 'Bureau of Industry and Security', 'Washington', HQ, '', 'Federal', 'Director', 'neutral', ['Export', 'Security'], [['Marcus Hale', HQ, 2]], 34, 3, 'Compliance review of the Q3 shipment licenses'],
  ['Sen. Robert Alvarez', 'Ranking Member, Senate Banking Committee', 'U.S. Senate', 'Washington', HQ, '', 'Congress', 'Exec', 'critic', ['Export', 'Trade'], [['Jason Ward', HQ, 1]], 70, 1, 'Met at the Semiconductor Caucus reception'],
  ['Nina Hart', 'Commissioner', 'Federal Trade Commission', 'Washington', HQ, '', 'Regulator', 'Exec', 'neutral', ['Antitrust', 'Privacy'], [['Marcus Hale', HQ, 1]], 120, 1, 'Introduced at a privacy roundtable'],
  ['Mark Ellis', 'Senior Reporter', 'Bloomberg', 'New York', HQ, '', 'Media', 'Director', 'neutral', ['Chips', 'Export'], [['Grace Liu', HQ, 2]], 14, 4, 'Background call on the new export rules'],
  ['Priya Nair', 'VP, Government Affairs', 'Semiconductor Industry Association', 'Washington', HQ, '', 'Association', 'Senior', 'ally', ['Chips', 'Trade', 'Export'], [['Marcus Hale', HQ, 4]], 0, 12, 'Aligned on the coalition letter to Commerce'],
  ['Tom Becker', 'Portfolio Manager', 'Vanguard', 'Malvern', HQ, '', 'Investor', 'Director', 'neutral', ['Finance', 'ESG'], [['Grace Liu', HQ, 3]], 21, 6, 'Post-earnings call on data center capex'],
  ['Alicia Romero', 'Managing Director, Semiconductor Research', 'Morgan Stanley Research', 'New York', HQ, '', 'Analyst', 'Director', 'ally', ['Finance', 'Chips'], [['Grace Liu', HQ, 3]], 9, 8, 'Analyst day follow-up on gross margin'],
  ['Dr. Ethan Cole', 'Senior Fellow, Technology Policy', 'Center for Strategic and International Studies', 'Washington', HQ, '', 'Think Tank', 'Director', 'ally', ['Export', 'Security', 'AI Policy'], [['Marcus Hale', HQ, 2]], 40, 3, 'Panel on chip export controls'],
  ['Hon. Diane Wexler', 'Former U.S. Secretary of Commerce', 'Independent', 'Washington', HQ, '', 'Individual', 'Exec', 'ally', ['Trade', 'Export'], [['Jason Ward', HQ, 4]], 25, 5, 'Advisory dinner on the trade outlook'],
  ['Kenji Watanabe', 'Minister-Counselor for Economic Affairs', 'Embassy of Japan', 'Washington', HQ, '', 'Foreign Gov', 'Senior', 'ally', ['Trade', 'Supply Chain'], [['Marcus Hale', HQ, 2]], 60, 2, 'Supply chain resilience working session'],
  ['Claire Donovan', 'Partner, International Trade', 'Covington & Burling', 'Washington', HQ, '', 'Advisor', 'Senior', 'ally', ['Export', 'Antitrust'], [['Marcus Hale', HQ, 3]], 6, 9, 'Reviewed the license application strategy'],
  ['Sanjay Mehta', 'SVP, Strategic Alliances', 'Northwind Cloud', 'Seattle', HQ, '', 'Partner', 'Senior', 'ally', ['Data Centers', 'AI Policy'], [['Jason Ward', HQ, 3]], 18, 6, 'Joint data center roadmap review'],

  // California: Los Angeles Office
  ['Rosa Delgado', 'Councilmember, District 9', 'Los Angeles City Council', 'Los Angeles', CA, LA, 'Local Gov', 'Exec', 'neutral', ['Permits', 'Data Centers'], [['James Carter', LA, 2], ['Priya Raman', CA, 1, 'Support']], 75, 3, 'Walked through the Vernon data center site plan'],
  ['Andre Wilson', 'Business Manager', 'IBEW Local 11', 'Los Angeles', CA, LA, 'Labor', 'Exec', 'neutral', ['Labor', 'Workforce'], [['James Carter', LA, 1]], 130, 1, 'Intro meeting on the apprenticeship program'],
  ['Jordan Lee', 'Technology Reporter', 'Los Angeles Times', 'Los Angeles', CA, LA, 'Media', 'Manager', 'neutral', ['Reputation', 'AI Policy'], [['James Carter', LA, 2]], 12, 4, 'Fact check on the data center water story', ['Send water recycling data to Jordan Lee', 2]],
  ['Dr. Hannah Ruiz', 'Director, Energy Institute', 'UCLA', 'Los Angeles', CA, LA, 'Academia', 'Director', 'ally', ['Energy', 'STEM'], [['James Carter', LA, 3]], 20, 5, 'Grid efficiency research partnership'],
  ['Maria Santos', 'Executive Director', 'LA Clean Air Coalition', 'Los Angeles', CA, LA, 'NGO', 'Exec', 'critic', ['Environment', 'Energy'], [['James Carter', LA, 1]], 95, 2, 'Heard their concerns about backup generators'],
  ['Mike Dalton', 'VP, Grid Planning', 'Southern California Edison', 'Rosemead', CA, LA, 'Utility', 'Senior', 'neutral', ['Energy', 'Data Centers'], [['James Carter', LA, 1]], 72, 2, 'Power capacity request for the Vernon site'],
  ['Teresa Nguyen', 'Director', 'Boyle Heights Community Partnership', 'Los Angeles', CA, LA, 'Community', 'Director', 'ally', ['Workforce', 'STEM'], [['James Carter', LA, 3]], 8, 6, 'Planned the STEM summer camp', ['Confirm camp dates with Teresa Nguyen', 4]],

  // California: San Francisco Office (covers HQ city San Jose and Sacramento)
  ['Sarah Kim', 'Chief of Staff', 'Office of the Governor of California', 'Sacramento', CA, SF, 'State Gov', 'Senior', 'ally', ['Permits', 'Tax', 'Workforce'], [['Emily Chen', SF, 3], ['Priya Raman', CA, 2, 'Support'], ['Jason Ward', HQ, 3, 'Sponsor']], 3, 9, 'Phase 2 fab permitting timeline', ['Send the permitting timeline to Sarah Kim', 1]],
  ['Mayor Matt Ramos', 'Mayor', 'City of San Jose', 'San Jose', CA, SF, 'Local Gov', 'Exec', 'ally', ['Permits', 'Tax'], [['Emily Chen', SF, 3], ['Jason Ward', HQ, 4, 'Sponsor']], 16, 7, 'HQ campus expansion update'],
  ['Lena Park', 'Commissioner', 'California Public Utilities Commission', 'San Francisco', CA, SF, 'Regulator', 'Exec', 'neutral', ['Energy', 'Data Centers'], [['Emily Chen', SF, 1]], 110, 1, 'Met at the CPUC data center workshop'],
  ['Olivia Grant', 'Editor-in-Chief', 'San Francisco Chronicle', 'San Francisco', CA, SF, 'Media', 'Exec', 'neutral', ['Reputation'], [['Emily Chen', SF, 1]], 45, 2, 'Editorial board introduction'],
  ['Ben Avery', 'President & CEO', 'Silicon Valley Leadership Group', 'San Jose', CA, SF, 'Association', 'Exec', 'ally', ['Workforce', 'Tax', 'Energy'], [['Emily Chen', SF, 3], ['Priya Raman', CA, 3, 'Support']], 6, 10, 'Joint letter on state R&D tax credits'],

  // California: San Diego Office
  ['Dr. Sofia Marin', 'Dean of Engineering', 'UC San Diego', 'San Diego', CA, SD, 'Academia', 'Senior', 'ally', ['STEM', 'Chips'], [['Michael Rivera', SD, 3]], 30, 4, 'Chip design curriculum partnership'],
  ['Luis Herrera', 'Director, Economic Development', 'City of San Diego', 'San Diego', CA, SD, 'Local Gov', 'Director', 'ally', ['Tax', 'Permits'], [['Michael Rivera', SD, 2]], 50, 3, 'Incentives for the design center lease'],

  // Other regions
  ['Elena Ruiz', 'Director, Economic Development', 'City of Taylor', 'Taylor', 'Texas', 'Houston Office', 'Local Gov', 'Director', 'ally', ['Tax', 'Permits'], [['Daniel Brooks', 'Houston Office', 3]], 7, 6, 'Incentive package for the Texas fab'],
  ['Rep. Carl Whitman', 'State Representative', 'Texas House of Representatives', 'Austin', 'Texas', 'Dallas Office', 'State Gov', 'Exec', 'neutral', ['Tax', 'Workforce'], [['Chloe Sanders', 'Dallas Office', 2]], 40, 3, 'Workforce training bill briefing'],
  ['Ryan Ortega', 'Host', 'Silicon Weekly Podcast', 'Austin', 'Texas', 'Dallas Office', 'Creator', 'Exec', 'unknown', ['Chips', 'Reputation'], [['Chloe Sanders', 'Dallas Office', 1]], 180, 1, 'Podcast appearance by our CTO'],
  ['Dr. Wei Zhang', 'Dean, College of Engineering', 'Ohio State University', 'Columbus', 'Great Lakes', 'Columbus Office', 'Academia', 'Senior', 'ally', ['STEM', 'Workforce'], [['Brian Foster', 'Columbus Office', 3]], 12, 5, 'Data center technician program'],
  ['Karen Holt', 'Director, Division of Air Pollution Control', 'Ohio EPA', 'Columbus', 'Great Lakes', 'Columbus Office', 'State Gov', 'Director', 'critic', ['Environment', 'Permits', 'Data Centers'], [['Brian Foster', 'Columbus Office', 1]], 85, 2, 'Air permit questions for backup generators'],
  ['Tom Reilly', 'Chief Counsel', 'Senate Commerce Committee', 'Washington', 'Mid-Atlantic', 'Washington, DC Office', 'Congress', 'Senior', 'ally', ['AI Policy', 'Privacy'], [['Sarah Thompson', 'Washington, DC Office', 3]], 10, 6, 'Draft AI accountability bill review'],
  ['Ana Morales', 'Executive Director', 'Western Water Alliance', 'Denver', 'Mountain West', 'Denver Office', 'NGO', 'Exec', 'critic', ['Environment'], [['Kevin Walsh', 'Denver Office', 1]], 60, 2, 'Discussed water use at western sites'],
]

const LEGACY_SEGMENT: Record<string, string> = {
  Federal: 'Regulators', Regulator: 'Regulators', Congress: 'Elected officials', 'State Gov': 'Elected officials',
  'Local Gov': 'Elected officials', 'Foreign Gov': 'Regulators', Media: 'Media', Creator: 'Media',
  Association: 'Industry associations', Academia: 'Academia & experts', 'Think Tank': 'Academia & experts',
  NGO: 'Community & nonprofits', Community: 'Community & nonprofits', Labor: 'Community & nonprofits',
}

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString()

export const HELIX_RECORD_ID_START = 90001

export const HELIX_RECORDS: MockPrmRecord[] = ROWS.map((row, i) => {
  const [name, title, org, city, region, office, type, level, stance, focus, conns, daysAgo, interactions, note, nextStep] = row
  const group = typeGroupOf(type)
  const owner = conns[0][0]
  const date = daysAgo === null ? '' : iso(daysAgo)
  return {
    id: HELIX_RECORD_ID_START + i,
    orgName: org,
    contactName: name,
    contactTitle: title,
    department: '',
    city,
    region,
    localOffice: office,
    stakeholderType: group === 'gov' ? 'Government Agencies' : group === 'media' ? 'Media & KOLs' : 'Associations & Experts',
    adminLevel: type === 'Local Gov' ? 'City' : type === 'State Gov' ? 'State' : group === 'gov' ? 'Federal' : '',
    targetCategoryList: LEGACY_SEGMENT[type] || 'Business partners',
    priority: level === 'Exec' || level === 'Senior' ? 'High Priority' : 'Keep in Touch',
    maintainer: owner,
    filler: owner,
    maintainerOrg: office || 'HQ',
    remark: '',
    contactInfo: `${name.replace(/^(Rep\.|Sen\.|Hon\.|Dr\.|Mayor) /, '').toLowerCase().replace(/[^a-z]+/g, '.')}@example.org`,
    isDeleted: false,
    titleLevel: level === 'Exec' || level === 'Senior' ? 'Senior' : level === 'Director' ? 'Mid-level' : 'Junior',
    totalInteractions: interactions,
    latestInteractionDate: date.slice(0, 10),
    interactionDateDt: date,
    latestInteractionRecord: note,
    latestInteractionFeedback: 'Logged',
    createdAt: iso(400 + i * 3),
    updatedAt: date || iso(30),
    lastConfirmedAt: date || null,
    tags: [],
    relType: type,
    contactLevel: level,
    stance,
    focusAreas: focus,
    connections: conns.map(([n, o, s, role]) => ({ name: n, office: o, strength: s, role: role || 'Owner' })),
    nextStep: nextStep?.[0],
    nextStepDue: nextStep ? iso(-nextStep[1]).slice(0, 10) : undefined,
  } as MockPrmRecord
})

// Older demo records carry only the legacy fields: give them a stance and focus areas that fit their type.
const FOCUS_BY_TYPE: Record<string, string[]> = {
  'Local Gov': ['Permits', 'Tax'], 'State Gov': ['Tax', 'Workforce'], Regulator: ['Permits', 'Environment'],
  Federal: ['Trade', 'Security'], Congress: ['AI Policy', 'Trade'], Media: ['Reputation', 'Chips'],
  Creator: ['Reputation'], Association: ['Workforce', 'Trade'], Partner: ['Supply Chain'],
  Community: ['Workforce', 'STEM'], NGO: ['Environment'], Academia: ['STEM'], 'Think Tank': ['AI Policy'],
}
const STANCE_CYCLE: Stance[] = ['neutral', 'ally', 'neutral', 'ally', 'neutral', 'ally', 'unknown', 'neutral', 'ally', 'critic']

export function enrichLegacyMockRecord<T extends MockPrmRecord>(record: T, index: number, relType: string): T {
  if (record.stance) return record
  return { ...record, stance: STANCE_CYCLE[index % STANCE_CYCLE.length], focusAreas: FOCUS_BY_TYPE[relType] || [] }
}

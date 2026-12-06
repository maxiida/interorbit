// Target list for the Helix Dynamics demo: the organizations each level should know. HQ sets the national ones,
// each region / office its local ones. A target counts as covered when someone on our side has a Working (or
// stronger) relationship with a contact there. Names match HELIX_RECORDS so coverage is computed from real rows.

import type { RelationshipTarget } from '@/lib/dashboard/relationshipInsights'

const t = (org: string, type: string, region: string, office: string, focus: string[]): RelationshipTarget => ({ org, type, region, office, focus })

export const HELIX_TARGETS: RelationshipTarget[] = [
  // ── HQ: national ──
  t('U.S. House of Representatives', 'Congress', 'HQ', 'HQ', ['Chips', 'Trade']),
  t('U.S. Senate', 'Congress', 'HQ', 'HQ', ['Chips', 'AI Policy']),
  t('Bureau of Industry and Security', 'Federal', 'HQ', 'HQ', ['Export']),
  t('Department of Commerce', 'Federal', 'HQ', 'HQ', ['Chips', 'Export']),
  t('Department of Energy', 'Federal', 'HQ', 'HQ', ['Energy', 'Data Centers']),
  t('Federal Trade Commission', 'Regulator', 'HQ', 'HQ', ['Antitrust', 'AI Policy']),
  t('Securities and Exchange Commission', 'Regulator', 'HQ', 'HQ', ['Finance']),
  t('Embassy of Japan', 'Foreign Gov', 'HQ', 'HQ', ['Trade', 'Supply Chain']),
  t('Bloomberg', 'Media', 'HQ', 'HQ', ['Finance', 'Reputation']),
  t('The Wall Street Journal', 'Media', 'HQ', 'HQ', ['Finance', 'Reputation']),
  t('Reuters', 'Media', 'HQ', 'HQ', ['Trade', 'Reputation']),
  t('Semiconductor Industry Association', 'Association', 'HQ', 'HQ', ['Chips', 'Trade']),
  t('Vanguard', 'Investor', 'HQ', 'HQ', ['Finance', 'ESG']),
  t('BlackRock', 'Investor', 'HQ', 'HQ', ['Finance', 'ESG']),
  t('Morgan Stanley Research', 'Analyst', 'HQ', 'HQ', ['Finance']),
  t('Northwind Cloud', 'Partner', 'HQ', 'HQ', ['Data Centers', 'Supply Chain']),
  t('Center for Strategic and International Studies', 'Think Tank', 'HQ', 'HQ', ['Export', 'AI Policy']),
  t('Brookings Institution', 'Think Tank', 'HQ', 'HQ', ['AI Policy', 'Workforce']),

  // ── California ──
  t('Office of the Governor of California', 'State Gov', 'California', 'San Francisco Office', ['Permits', 'Tax']),
  t('California Public Utilities Commission', 'Regulator', 'California', 'San Francisco Office', ['Energy']),
  t('City of San Jose', 'Local Gov', 'California', 'San Francisco Office', ['Permits']),
  t('Silicon Valley Leadership Group', 'Association', 'California', 'San Francisco Office', ['Workforce', 'Tax']),
  t('San Francisco Chronicle', 'Media', 'California', 'San Francisco Office', ['Reputation']),
  t('Los Angeles City Council', 'Local Gov', 'California', 'Los Angeles Office', ['Permits', 'Environment']),
  t('Port of Los Angeles', 'Local Gov', 'California', 'Los Angeles Office', ['Trade', 'Supply Chain']),
  t('Los Angeles Times', 'Media', 'California', 'Los Angeles Office', ['Reputation']),
  t('Southern California Edison', 'Utility', 'California', 'Los Angeles Office', ['Energy', 'Data Centers']),
  t('IBEW Local 11', 'Labor', 'California', 'Los Angeles Office', ['Labor', 'Workforce']),
  t('UCLA', 'Academia', 'California', 'Los Angeles Office', ['STEM', 'Workforce']),
  t('LA Clean Air Coalition', 'NGO', 'California', 'Los Angeles Office', ['Environment']),
  t('Boyle Heights Community Partnership', 'Community', 'California', 'Los Angeles Office', ['Workforce']),
  t('City of San Diego', 'Local Gov', 'California', 'San Diego Office', ['Permits']),
  t('UC San Diego', 'Academia', 'California', 'San Diego Office', ['STEM']),
  t('San Diego Gas & Electric', 'Utility', 'California', 'San Diego Office', ['Energy']),

  // ── Texas ──
  t('City of Taylor', 'Local Gov', 'Texas', 'Houston Office', ['Permits', 'Tax']),
  t('Texas House of Representatives', 'State Gov', 'Texas', 'Dallas Office', ['Tax', 'Workforce']),
  t('Office of the Governor of Texas', 'State Gov', 'Texas', 'Dallas Office', ['Tax', 'Permits']),
  t('Oncor Electric', 'Utility', 'Texas', 'Dallas Office', ['Energy']),

  // ── Great Lakes ──
  t('Ohio State University', 'Academia', 'Great Lakes', 'Columbus Office', ['STEM', 'Workforce']),
  t('Ohio EPA', 'State Gov', 'Great Lakes', 'Columbus Office', ['Environment', 'Permits']),
  t('JobsOhio', 'Association', 'Great Lakes', 'Columbus Office', ['Tax', 'Workforce']),
  t('AEP Ohio', 'Utility', 'Great Lakes', 'Columbus Office', ['Energy', 'Data Centers']),

  // ── Mid-Atlantic ──
  t('Senate Commerce Committee', 'Congress', 'Mid-Atlantic', 'Washington, DC Office', ['Chips', 'AI Policy']),
  t('Dominion Energy', 'Utility', 'Mid-Atlantic', 'Washington, DC Office', ['Energy', 'Data Centers']),

  // ── Mountain West ──
  t('Western Water Alliance', 'NGO', 'Mountain West', 'Denver Office', ['Environment']),
  t('Arizona Commerce Authority', 'State Gov', 'Mountain West', 'Phoenix Office', ['Tax', 'Workforce']),
  t('Salt River Project', 'Utility', 'Mountain West', 'Phoenix Office', ['Energy']),
]

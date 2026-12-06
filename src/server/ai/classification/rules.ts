import { normalizeRegionName, REGION_OPTIONS } from '@/lib/constants'
import { US_REGIONS, resolveState } from '@/lib/geo/usStates'

export interface ClassificationRuleInput {
  city: string
  orgName: string
  department: string
  contactTitle: string
  contactName?: string
  contactInfo?: string
  remark?: string
}

export interface ClassificationRuleContext {
  role?: string
  userRegion?: string
  targetOptions?: string[]
}

interface DetectedValue {
  value: string | null
  confidence: number
  matched?: string | null
  reason?: string
  note?: string | null
}

export interface ClassificationRuleResult {
  stakeholderType: string | null
  targetCategoryList: string | null
  adminLevel: string | null
  titleLevel: string | null
  region: string | null
  matched: {
    stakeholderType: string | null
    targetCategoryList: string | null
  }
  confidence: {
    stakeholderType: number
    targetCategoryList: number
    adminLevel: number
    titleLevel: number
    region: number
  }
  warnings: string[]
  note: string | null
  minConfidence: number
  needAI: boolean
}

const INSUFFICIENT_LABEL = 'Not Enough Info'

const GOVERNMENT = 'Government Agencies'
const MEDIA = 'Media & KOLs'
const ASSOCIATIONS = 'Associations & Experts'
const OTHER = 'Other'

const NATIONAL_MEDIA =
  /\b(?:Associated Press|AP News|Reuters|New York Times|Washington Post|Wall Street Journal|USA Today|NPR|PBS|CNN|NBC News|CBS News|ABC News|Fox News|Politico|Axios|The Atlantic|Los Angeles Times|Bay Area Ledger|National Courier|Continental Post)\b/i

const BUSINESS_MEDIA =
  /\b(?:Bloomberg|CNBC|Forbes|Fortune|Barron'?s|MarketWatch|Business Insider|Financial Times|Business Journal|Crain'?s|Fast Company|Inc\. Magazine|Economist|Business Wire|Market Ledger)\b|\bBusiness (?:Daily|Weekly|Review|Times)\b/i

const STATE_NAMES = new RegExp(
  `\\b(?:${[
    'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Georgia',
    'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland',
    'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire',
    'New Jersey', 'New Mexico', 'New York State', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon',
    'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont',
    'Virginia', 'Washington State', 'West Virginia', 'Wisconsin', 'Wyoming',
  ].join('|')})\\b`,
  'i',
)

const MEDIA_OUTLET =
  /\b(?:Times|Tribune|Herald|Gazette|Journal|Post|Chronicle|Courier|Ledger|Observer|Sentinel|Inquirer|Examiner|Dispatch|Register|Daily|Weekly|Magazine|News|Newsroom|Press|Radio|Television|TV|Broadcasting|Public Media|Network|Podcast|Newsletter|Media Group)\b/i

const CREATOR =
  /\b(?:influencer|creator|blogger|vlogger|youtuber|podcaster|streamer|KOL|content creator|newsletter author)\b/i

const FEDERAL_AGENCY =
  /\b(?:U\.?S\.? Department of|United States|Federal|National (?:Institutes?|Science|Park|Weather|Labor|Transportation)|Internal Revenue Service|IRS|FBI|FEMA|EPA|FTC|FCC|SEC|SBA|GSA|Congress|Senate|House of Representatives|White House|Supreme Court of the United States)\b/i

const RELATION_PATTERNS: Array<{ type: string; re: RegExp }> = [
  {
    type: ASSOCIATIONS,
    re: /\b(?:Association|Society|Chamber of Commerce|Chamber|Council of|Federation|Foundation|Coalition|Alliance|Institute|Guild|League|Union|Club|Red Cross|United Way|Professor|Researcher|Fellow|Expert)\b/i,
  },
  {
    type: MEDIA,
    re: new RegExp(`${MEDIA_OUTLET.source}|${CREATOR.source}|${NATIONAL_MEDIA.source}|${BUSINESS_MEDIA.source}`, 'i'),
  },
  {
    type: GOVERNMENT,
    re: /\b(?:Department|Dept\.?|Office of|Agency|Administration|Bureau|Commission|Authority|Board of|Council|Mayor'?s Office|Governor'?s Office|City of|County of|Town of|Village of|State of|Court|District Attorney|Attorney General|Police|Sheriff|Fire Department|Legislature|Assembly|Assessor|Treasurer|Comptroller|Clerk|Recorder|Township|Borough|County|Municipal)\b/i,
  },
]

const TARGET_RULES: Array<{ re: RegExp; candidates: string[] }> = [
  { re: /\b(?:Public Affairs|Communications Office|Press Office|Digital Services|Cybersecurity)\b/i, candidates: ['Communications & Public Affairs'] },
  { re: /\b(?:Economic Development|Planning (?:and|&) Development|Commerce Department|Department of Commerce|Budget|Finance Department)\b/i, candidates: ['Economic Development Agencies'] },
  { re: /\b(?:Emergency Management|Emergency Services|OEM|Fire Department|Fire Rescue|Occupational Safety|OSHA|Homeland Security)\b/i, candidates: ['Emergency Management & Safety'] },
  { re: /\b(?:Consumer Protection|Consumer Affairs|Trade Commission|Licensing|Weights (?:and|&) Measures|Business Regulation)\b/i, candidates: ['Consumer Protection & Trade'] },
  { re: /\b(?:Public Works|Sanitation|Code Enforcement|City Services|Streets|Parks (?:and|&) Recreation|Transportation Department|Department of Transportation)\b/i, candidates: ['Public Works & City Services'] },
  { re: /\b(?:Tax|Taxation|Revenue|Comptroller|Assessor|Treasurer|IRS)\b/i, candidates: ['Tax Authorities'] },
  { re: /\b(?:Court|Courthouse|Judicial|District Attorney|Attorney General|Police|Sheriff|Public Defender|Probation)\b/i, candidates: ['Law Enforcement & Courts'] },
  { re: /\b(?:Environmental|Environment|EPA|Air Quality|Water Resources|Natural Resources|Conservation|Recycling)\b/i, candidates: ['Environmental Agencies'] },
  { re: /\b(?:Neighborhood|Community (?:Board|Council|Services|Affairs)|Civic Association|Homeowners'? Association Council|Ward Office)\b/i, candidates: ['Community & Neighborhood Organizations'] },
  { re: /\b(?:Housing|Building|Construction|Labor|Industry|Energy|Utilities|Public Utilities|Insurance|Banking|Health|Education|Technology Office|Innovation Office)\b.*\b(?:Department|Commission|Board|Office|Agency|Administration|Authority)\b|\b(?:Department|Commission|Board|Office|Agency|Administration|Authority) of (?:Housing|Building|Construction|Labor|Industry|Energy|Utilities|Insurance|Banking|Health|Education)\b/i, candidates: ['Industry Regulators'] },
  { re: /\b(?:Mayor'?s Office|Governor'?s Office|City Council|County Board|Board of Supervisors|City Manager|City Hall|County Executive|Legislature|State Assembly|State Senate)\b|^(?:City|County|Town|Village|State) of\b/i, candidates: ['State & Local Government'] },
  { re: /\b(?:Chamber of Commerce|Chamber|Business Council|Economic Club|Board of Trade|Business Roundtable)\b/i, candidates: ['Chambers of Commerce'] },
  { re: /\b(?:Alliance|Coalition|Consortium|Innovation District|Business Park|Tech Hub|Partnership)\b/i, candidates: ['Business Alliances & Coalitions'] },
  { re: /\b(?:University|College|Institute of Technology|Think Tank|Research Center|Policy Institute|Laboratory|Brookings|RAND)\b/i, candidates: ['Universities & Think Tanks'] },
  { re: /\b(?:Association|Society|Federation|Guild|Trade Group)\b/i, candidates: ['Trade Associations'] },
  { re: /\b(?:Expert|Professor|Researcher|Consultant|Advisor|Fellow|Analyst)\b/i, candidates: ['Industry Experts'] },
  { re: CREATOR, candidates: ['Creators & KOLs ≥3'] },
  { re: BUSINESS_MEDIA, candidates: ['Business Media ≥2'] },
  { re: NATIONAL_MEDIA, candidates: ['National Media ≥3'] },
  { re: new RegExp(`(?:${STATE_NAMES.source}).*(?:${MEDIA_OUTLET.source})|\\b(?:Public Radio|Public Media|Statewide|Regional)\\b.*(?:${MEDIA_OUTLET.source})`, 'i'), candidates: ['State & Regional Media ≥3'] },
  { re: MEDIA_OUTLET, candidates: ['Local Media ≥3'] },
]

// Fallback for government agencies that no specific rule matched: map to the closest list item.
// confidence 0.5 = closely related; 0.45 = moderately related; 0.4 = nearest match only.
const FALLBACK_TARGET_MAP: Array<{ re: RegExp; target: string; confidence: number; reason: string }> = [
  { re: /\b(?:Justice|Legal|Arbitration|Notary|Legal Aid)\b/i, target: 'Law Enforcement & Courts', confidence: 0.5, reason: 'Justice system → Law Enforcement & Courts' },
  { re: /\b(?:Water|Wastewater|Stormwater|Watershed)\b/i, target: 'Environmental Agencies', confidence: 0.5, reason: 'Water utilities → Environmental Agencies' },
  { re: /\b(?:Power|Electric|Gas|Energy)\b/i, target: 'Industry Regulators', confidence: 0.5, reason: 'Energy → Industry Regulators' },
  { re: /\b(?:Health|Public Health|Medicaid|Medicare|Human Services|Social Services|Veterans|Workforce|Aging)\b/i, target: 'Community & Neighborhood Organizations', confidence: 0.5, reason: 'Social services → Community & Neighborhood Organizations' },
  { re: /\b(?:Education|Schools?|Library|Arts|Culture|Tourism|Sports)\b/i, target: 'Communications & Public Affairs', confidence: 0.45, reason: 'Education and culture → Communications & Public Affairs' },
  { re: /\b(?:Planning|Zoning|Land Use|Lands)\b/i, target: 'Industry Regulators', confidence: 0.5, reason: 'Planning → Industry Regulators' },
  { re: /\b(?:Transit|Transportation|Traffic|Port|Airport)\b/i, target: 'Public Works & City Services', confidence: 0.45, reason: 'Transportation → Public Works & City Services' },
  { re: /\b(?:Finance|Budget|Audit|Auditor|Controller|Procurement|General Services|Statistics)\b/i, target: 'Economic Development Agencies', confidence: 0.45, reason: 'Finance and administration → Economic Development Agencies' },
  { re: /\b(?:Technology|Innovation|Data|Digital|Smart City)\b/i, target: 'Industry Regulators', confidence: 0.5, reason: 'Technology → Industry Regulators' },
  { re: /\b(?:Ethics|Inspector General|Ombudsman)\b/i, target: 'Community & Neighborhood Organizations', confidence: 0.45, reason: 'Oversight → Community & Neighborhood Organizations' },
  { re: /\b(?:Weather|Seismic|Disaster|Preparedness)\b/i, target: 'Emergency Management & Safety', confidence: 0.5, reason: 'Disaster preparedness → Emergency Management & Safety' },
  { re: /\b(?:Town|Village|Township|Borough)\b/i, target: 'Community & Neighborhood Organizations', confidence: 0.7, reason: 'Small local government → Community & Neighborhood Organizations' },
  { re: /\b(?:City|County|State)\b/i, target: 'State & Local Government', confidence: 0.6, reason: 'General-purpose government' },
]

const ENTERPRISE_KEYWORDS = ['Inc.', 'Inc', 'LLC', 'Ltd', 'Corp', 'Corporation', 'Company', 'Co.', 'Holdings', 'LLP', 'Group plc']

function normalizeText(value?: string | null) {
  return (value || '').trim().replace(/\s+/g, ' ')
}

function pickAvailableTarget(targetOptions: string[], candidates: string[]) {
  for (const candidate of candidates) {
    if (targetOptions.includes(candidate)) return candidate
  }
  return candidates[0] || null
}

function detectRelationType(orgName: string): DetectedValue {
  if (!orgName || orgName.length <= 1 || /^[0-9]+$/.test(orgName)) {
    return { value: INSUFFICIENT_LABEL, confidence: 0.95, matched: 'empty|dirty', reason: 'Organization name is missing or invalid' }
  }

  if (/\b(?:TikTok|YouTube|Instagram|Meta Platforms|Snap Inc|Twitch|Substack)\b/i.test(orgName)) {
    return { value: INSUFFICIENT_LABEL, confidence: 0.9, matched: 'platform', reason: 'A platform company is not a specific creator; confirm manually' }
  }

  if (/\b(?:Expert Panel|Advisory Committee|Advisory Board)\b/i.test(orgName)) {
    return { value: ASSOCIATIONS, confidence: 0.95, matched: 'advisory body', reason: 'Expert and advisory bodies count as Associations & Experts' }
  }

  if (/\b(?:Homeowners'? Association|HOA|Condo Board|Tenant Association)\b/i.test(orgName)) {
    return { value: OTHER, confidence: 0.9, matched: 'HOA', reason: 'Resident self-governing body, not a government agency' }
  }

  if (/\b(?:Neighborhood Council|Community Board|Community Council)\b/i.test(orgName)) {
    return { value: GOVERNMENT, confidence: 0.9, matched: 'community board', reason: 'Neighborhood governance body' }
  }

  for (const pattern of RELATION_PATTERNS) {
    if (pattern.re.test(orgName)) {
      return { value: pattern.type, confidence: 0.9, matched: pattern.re.source.slice(0, 60) }
    }
  }

  if (new RegExp(`\\b(?:${ENTERPRISE_KEYWORDS.map((k) => k.replace('.', '\\.')).join('|')})(?:\\b|$)|\\b(?:Hotel|Realty|Real Estate|Developers?|Properties)\\b`, 'i').test(orgName)) {
    return { value: OTHER, confidence: 0.9, matched: 'business', reason: 'A commercial business, outside the stakeholder taxonomy' }
  }

  return { value: null, confidence: 0, matched: null }
}

function detectTarget(orgName: string, relationType: string | null, targetOptions: string[]): DetectedValue {
  if (relationType === INSUFFICIENT_LABEL) {
    return { value: pickAvailableTarget(targetOptions, [INSUFFICIENT_LABEL]), confidence: 0.9, reason: 'Insufficient information; confirm manually' }
  }

  if (relationType === OTHER) {
    return { value: pickAvailableTarget(targetOptions, [OTHER]), confidence: 0.9, reason: 'Outside the stakeholder taxonomy' }
  }

  for (const item of TARGET_RULES) {
    if (item.re.test(orgName)) {
      return {
        value: pickAvailableTarget(targetOptions, item.candidates),
        confidence: 0.9,
        matched: item.re.source.slice(0, 60),
      }
    }
  }

  if (relationType === GOVERNMENT) {
    for (const item of FALLBACK_TARGET_MAP) {
      if (item.re.test(orgName)) {
        return {
          value: pickAvailableTarget(targetOptions, [item.target]),
          confidence: item.confidence,
          reason: item.reason,
          note: `Fallback mapping: ${item.reason}`,
        }
      }
    }
  }

  if (relationType) {
    return { value: pickAvailableTarget(targetOptions, [INSUFFICIENT_LABEL]), confidence: 0.45, reason: `No reliable target segment for ${relationType}` }
  }

  return { value: pickAvailableTarget(targetOptions, [INSUFFICIENT_LABEL]), confidence: 0.4, reason: 'Rules could not determine the stakeholder type or category' }
}

function detectAdminLevel(orgName: string, city: string): DetectedValue {
  const name = orgName || ''

  if (FEDERAL_AGENCY.test(name) || NATIONAL_MEDIA.test(name)) {
    return { value: 'Federal', confidence: 0.92, reason: 'Federal agency or national outlet' }
  }

  if (/\b(?:Governor|State of|State (?:Department|Senate|Assembly|Legislature|Board|Commission|Police|University)|Attorney General|Secretary of State)\b/i.test(name)
    || new RegExp(`^(?:${STATE_NAMES.source})\\s+(?:Department|Office|Commission|Board|Agency|Bureau|Authority)`, 'i').test(name)) {
    return { value: 'State', confidence: 0.92, reason: 'State-level body' }
  }

  if (/\b(?:Township|Village|Borough|Neighborhood|Community Board|Ward|School District)\b|^Town of\b/i.test(name)) {
    return { value: 'Town & Local', confidence: 0.88, reason: 'Town or neighborhood level' }
  }

  if (/\bCounty\b|\bParish\b/i.test(name)) {
    return { value: 'County', confidence: 0.88, reason: 'County-level body' }
  }

  if (/\bCity of\b|\bCity (?:Council|Hall|Manager|Department)\b|\bMayor\b|\bMunicipal\b/i.test(name)) {
    return { value: 'City', confidence: 0.88, reason: 'City-level body' }
  }

  if (city) {
    return { value: 'City', confidence: 0.65, reason: 'Defaults to the city the contact is in' }
  }

  return { value: null, confidence: 0 }
}

function detectTitleLevel(title: string, relationType: string | null): DetectedValue {
  const normalizedTitle = (title || '').trim()

  if (!normalizedTitle) return { value: null, confidence: 0 }

  if (/\b(?:Editor[- ]in[- ]Chief|Executive Editor|Managing Editor|Publisher|Station Manager|News Director)\b/i.test(normalizedTitle)) {
    return { value: 'Senior', confidence: 0.92, reason: 'Media leadership' }
  }
  if (/\b(?:Reporter|Correspondent|Columnist|Producer|Anchor|Host|Analyst|Researcher|Intern|Assistant|Clerk|Specialist|Coordinator|Associate|Staff)\b/i.test(normalizedTitle)
    && !/\b(?:Director|Chief|Head|Senior Producer)\b/i.test(normalizedTitle)) {
    return { value: 'Junior', confidence: 0.9, reason: 'Individual contributor role' }
  }

  if (/\b(?:Executive Secretary|Secretary General|Deputy Secretary General|Corporate Secretary)\b/i.test(normalizedTitle)) {
    return { value: 'Mid-level', confidence: 0.88, reason: 'Association secretariat lead' }
  }

  if (/\b(?:Governor|Lieutenant Governor|Mayor|Deputy Mayor|Secretary|Commissioner|(?<!Section |Division |Bureau |Unit |Desk )Chief|President|Vice President|Chair(?:man|woman|person)?|Vice Chair|Executive Director|Agency Head|Superintendent|Sheriff|Attorney General|Council ?member|Senator|Representative|Board Member|Founder|CEO)\b/i.test(normalizedTitle)
    || /^(?:Director|Deputy Director)\b/i.test(normalizedTitle) && relationType !== GOVERNMENT) {
    return { value: 'Senior', confidence: 0.88, reason: 'Head or deputy head of the organization' }
  }

  if (/\b(?:Director|Deputy Director|Manager|Program Manager|Section Chief|Division Chief|Bureau Chief|Supervisor|Head of|Lead|Editor|Section Editor|Desk Editor|Secretary General|Executive Secretary|Professor)\b/i.test(normalizedTitle)) {
    return { value: 'Mid-level', confidence: 0.85, reason: 'Program, section or desk lead' }
  }

  if (/\b(?:influencer|creator|blogger|youtuber|podcaster|KOL)\b/i.test(normalizedTitle)) {
    return { value: 'Junior', confidence: 0.85, reason: 'Individual creator account' }
  }

  return { value: 'Junior', confidence: relationType ? 0.7 : 0.4, reason: 'Default' }
}

function detectRegion(city: string, context: ClassificationRuleContext): DetectedValue {
  const normalizedCity = normalizeText(city)

  if (context.role && context.role !== 'HQ' && context.userRegion) {
    return { value: normalizeRegionName(context.userRegion), confidence: 1, reason: "User's own region" }
  }

  const directMatch = REGION_OPTIONS.find((option) => normalizedCity && option.toLowerCase() === normalizedCity.toLowerCase())
  if (directMatch) {
    return { value: normalizeRegionName(directMatch), confidence: 0.95, reason: 'Matches a region name' }
  }

  const state = normalizedCity ? resolveState(normalizedCity) : null
  const cityRegion = state ? US_REGIONS.find((item) => item.states.includes(state))?.name : undefined
  if (cityRegion) {
    return { value: cityRegion, confidence: 0.85, reason: 'City mapped to region' }
  }

  if (context.userRegion) {
    return { value: normalizeRegionName(context.userRegion), confidence: 0.6, reason: "Falls back to the user's region" }
  }

  return { value: null, confidence: 0 }
}

function detectWarnings(input: ClassificationRuleInput, results: {
  stakeholderType: DetectedValue
  targetCategoryList: DetectedValue
  adminLevel: DetectedValue
  titleLevel: DetectedValue
}) {
  const warnings: string[] = []

  const orgName = input.orgName || ''
  const enterprise = ENTERPRISE_KEYWORDS.find((keyword) => new RegExp(`\\b${keyword.replace('.', '\\.')}(?:\\b|$)`).test(orgName))
  if (enterprise) {
    warnings.push(`Organization name contains "${enterprise}" and may be a commercial business; review manually`)
  }

  if (!results.stakeholderType.value) warnings.push('Could not identify the stakeholder type')
  if (!results.targetCategoryList.value) warnings.push('Could not identify the target segment')
  if (!results.adminLevel.value) warnings.push('Could not identify the government level')
  if (!results.titleLevel.value && input.contactTitle) warnings.push('Could not identify the seniority')

  return warnings
}

export function runClassificationRules(
  input: ClassificationRuleInput,
  context: ClassificationRuleContext = {},
): ClassificationRuleResult {
  const targetOptions = context.targetOptions || []
  const orgText = normalizeText([input.orgName, input.department].join(' '))

  const stakeholderType = detectRelationType(orgText)
  const adminLevel = detectAdminLevel(input.orgName || '', input.city || '')
  const targetCategoryList = detectTarget(orgText, stakeholderType.value, targetOptions)
  const titleLevel = detectTitleLevel(input.contactTitle || '', stakeholderType.value)
  const region = detectRegion(input.city || '', context)

  const warnings = detectWarnings(input, { stakeholderType, targetCategoryList, adminLevel, titleLevel })
  const confidences = [
    stakeholderType.confidence,
    targetCategoryList.confidence,
    adminLevel.confidence,
    input.contactTitle ? titleLevel.confidence : 1,
    region.confidence || 1,
  ]
  const minConfidence = Math.min(...confidences)

  return {
    stakeholderType: stakeholderType.value,
    targetCategoryList: targetCategoryList.value,
    adminLevel: adminLevel.value,
    titleLevel: titleLevel.value,
    region: region.value,
    matched: {
      stakeholderType: stakeholderType.matched || null,
      targetCategoryList: targetCategoryList.matched || null,
    },
    confidence: {
      stakeholderType: stakeholderType.confidence,
      targetCategoryList: targetCategoryList.confidence,
      adminLevel: adminLevel.confidence,
      titleLevel: titleLevel.confidence,
      region: region.confidence,
    },
    warnings,
    note: titleLevel.note || null,
    minConfidence,
    needAI:
      warnings.length > 0
      || !stakeholderType.value
      || !targetCategoryList.value
      || !adminLevel.value
      || (!!input.contactTitle && !titleLevel.value)
      || minConfidence < 0.7,
  }
}

/**
 * US states, the region each state belongs to, and a city -> state lookup.
 *
 * Relationship records only carry a free-text `city` field. Dashboards need to
 * report how many states and cities are covered, so this module resolves a city
 * to its state. Unknown cities resolve to null and can be counted separately.
 *
 * To add a city, append it to CITY_STATE. To move a state between regions,
 * edit US_REGIONS (each state must appear in exactly one region).
 */

export interface UsState {
  code: string
  name: string
}

export const US_STATES: UsState[] = [
  { code: 'AK', name: 'Alaska' },
  { code: 'ME', name: 'Maine' },
  { code: 'VT', name: 'Vermont' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'WA', name: 'Washington' },
  { code: 'ID', name: 'Idaho' },
  { code: 'MT', name: 'Montana' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'IL', name: 'Illinois' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'MI', name: 'Michigan' },
  { code: 'NY', name: 'New York' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'MA', name: 'Massachusetts' },
  { code: 'OR', name: 'Oregon' },
  { code: 'NV', name: 'Nevada' },
  { code: 'WY', name: 'Wyoming' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'IA', name: 'Iowa' },
  { code: 'IN', name: 'Indiana' },
  { code: 'OH', name: 'Ohio' },
  { code: 'PA', name: 'Pennsylvania' },
  { code: 'NJ', name: 'New Jersey' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'CA', name: 'California' },
  { code: 'UT', name: 'Utah' },
  { code: 'CO', name: 'Colorado' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'MO', name: 'Missouri' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'VA', name: 'Virginia' },
  { code: 'MD', name: 'Maryland' },
  { code: 'DE', name: 'Delaware' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'KS', name: 'Kansas' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'DC', name: 'District of Columbia' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'AL', name: 'Alabama' },
  { code: 'GA', name: 'Georgia' },
  { code: 'HI', name: 'Hawaii' },
  { code: 'TX', name: 'Texas' },
  { code: 'FL', name: 'Florida' },
]

export interface UsRegion {
  name: string
  states: readonly string[]
}

/** The 15 regions. Large states stand alone; smaller ones are grouped. */
export const US_REGIONS: readonly UsRegion[] = [
  { name: 'California', states: ['CA'] },
  { name: 'Texas', states: ['TX'] },
  { name: 'New York', states: ['NY'] },
  { name: 'Florida', states: ['FL'] },
  { name: 'Illinois', states: ['IL'] },
  { name: 'Pennsylvania', states: ['PA'] },
  { name: 'New Jersey', states: ['NJ'] },
  { name: 'Washington', states: ['WA'] },
  { name: 'New England', states: ['MA', 'CT', 'RI', 'VT', 'NH', 'ME'] },
  { name: 'Mid-Atlantic', states: ['MD', 'DE', 'DC', 'VA', 'WV'] },
  { name: 'Southeast', states: ['GA', 'NC', 'SC', 'TN', 'AL', 'MS', 'KY'] },
  { name: 'Great Lakes', states: ['OH', 'MI', 'IN', 'WI', 'MN'] },
  { name: 'Central Plains', states: ['MO', 'IA', 'KS', 'NE', 'ND', 'SD', 'OK', 'AR', 'LA'] },
  { name: 'Mountain West', states: ['CO', 'UT', 'AZ', 'NM', 'NV', 'ID', 'MT', 'WY'] },
  { name: 'Oregon', states: ['OR'] },
]

const STATE_BY_CODE = new Map(US_STATES.map((state) => [state.code, state]))
const STATE_BY_NAME = new Map(US_STATES.map((state) => [state.name.toLowerCase(), state]))

export function getUsState(code: string): UsState | undefined {
  return STATE_BY_CODE.get(code)
}

/** City -> state code. Covers the larger cities in every state. */
export const CITY_STATE: Record<string, string> = {
  // California
  'Los Angeles': 'CA', 'San Francisco': 'CA', 'San Diego': 'CA', 'San Jose': 'CA', 'Sacramento': 'CA',
  'Oakland': 'CA', 'Fresno': 'CA', 'Long Beach': 'CA', 'Irvine': 'CA', 'Riverside': 'CA', 'Pasadena': 'CA',
  // Texas
  'Houston': 'TX', 'Dallas': 'TX', 'Austin': 'TX', 'San Antonio': 'TX', 'Fort Worth': 'TX', 'El Paso': 'TX', 'Plano': 'TX',
  // New York
  'New York City': 'NY', 'New York': 'NY', 'Buffalo': 'NY', 'Rochester': 'NY', 'Albany': 'NY', 'Syracuse': 'NY',
  // Florida
  'Miami': 'FL', 'Orlando': 'FL', 'Tampa': 'FL', 'Jacksonville': 'FL', 'Tallahassee': 'FL', 'Fort Lauderdale': 'FL',
  // Illinois
  'Chicago': 'IL', 'Springfield': 'IL', 'Naperville': 'IL', 'Peoria': 'IL',
  // Pennsylvania
  'Philadelphia': 'PA', 'Pittsburgh': 'PA', 'Harrisburg': 'PA', 'Allentown': 'PA',
  // New Jersey
  'Newark': 'NJ', 'Jersey City': 'NJ', 'Trenton': 'NJ', 'Princeton': 'NJ',
  // Washington
  'Seattle': 'WA', 'Spokane': 'WA', 'Tacoma': 'WA', 'Olympia': 'WA', 'Bellevue': 'WA',
  // New England
  'Boston': 'MA', 'Cambridge': 'MA', 'Worcester': 'MA', 'Hartford': 'CT', 'New Haven': 'CT', 'Stamford': 'CT',
  'Providence': 'RI', 'Burlington': 'VT', 'Manchester': 'NH', 'Concord': 'NH', 'Portland, ME': 'ME',
  // Mid-Atlantic
  'Washington, DC': 'DC', 'Washington DC': 'DC', 'Baltimore': 'MD', 'Annapolis': 'MD', 'Wilmington': 'DE', 'Dover': 'DE',
  'Richmond': 'VA', 'Virginia Beach': 'VA', 'Arlington': 'VA', 'Charleston, WV': 'WV',
  // Southeast
  'Atlanta': 'GA', 'Savannah': 'GA', 'Charlotte': 'NC', 'Raleigh': 'NC', 'Durham': 'NC', 'Charleston': 'SC',
  'Columbia': 'SC', 'Nashville': 'TN', 'Memphis': 'TN', 'Knoxville': 'TN', 'Birmingham': 'AL', 'Montgomery': 'AL',
  'Jackson': 'MS', 'Louisville': 'KY', 'Lexington': 'KY',
  // Great Lakes
  'Columbus': 'OH', 'Cleveland': 'OH', 'Cincinnati': 'OH', 'Detroit': 'MI', 'Grand Rapids': 'MI', 'Lansing': 'MI',
  'Indianapolis': 'IN', 'Milwaukee': 'WI', 'Madison': 'WI', 'Minneapolis': 'MN', 'Saint Paul': 'MN',
  // Central Plains
  'Kansas City': 'MO', 'St. Louis': 'MO', 'Des Moines': 'IA', 'Wichita': 'KS', 'Topeka': 'KS', 'Omaha': 'NE',
  'Lincoln': 'NE', 'Fargo': 'ND', 'Bismarck': 'ND', 'Sioux Falls': 'SD', 'Oklahoma City': 'OK', 'Tulsa': 'OK',
  'Little Rock': 'AR', 'New Orleans': 'LA', 'Baton Rouge': 'LA',
  // Mountain West
  'Denver': 'CO', 'Boulder': 'CO', 'Salt Lake City': 'UT', 'Phoenix': 'AZ', 'Tucson': 'AZ', 'Albuquerque': 'NM',
  'Santa Fe': 'NM', 'Las Vegas': 'NV', 'Reno': 'NV', 'Boise': 'ID', 'Billings': 'MT', 'Cheyenne': 'WY',
  // Oregon
  'Portland': 'OR', 'Salem': 'OR', 'Eugene': 'OR', 'Bend': 'OR', 'Medford': 'OR',
}

const CITY_STATE_LOWER = new Map(Object.entries(CITY_STATE).map(([city, code]) => [city.toLowerCase(), code]))

/** Trim, collapse whitespace and drop a trailing ", ST" state suffix (unless the suffixed form is itself a key). */
export function normalizeCityName(raw?: string | null): string {
  const text = (raw || '').trim().replace(/\s+/g, ' ')
  if (!text) return ''
  if (CITY_STATE_LOWER.has(text.toLowerCase())) return text
  const withoutState = text.replace(/,\s*[A-Za-z]{2}$/, '').trim()
  return withoutState || text
}

/** Resolve a free-text city (or a state name / code) to a state code. */
export function resolveState(rawCity?: string | null): string | null {
  const text = (raw(rawCity)).toLowerCase()
  if (!text) return null
  const direct = CITY_STATE_LOWER.get(text) || CITY_STATE_LOWER.get(normalizeCityName(rawCity).toLowerCase())
  if (direct) return direct
  const suffix = text.match(/,\s*([a-z]{2})$/)
  if (suffix && STATE_BY_CODE.has(suffix[1].toUpperCase())) return suffix[1].toUpperCase()
  const byName = STATE_BY_NAME.get(text)
  if (byName) return byName.code
  if (text.length === 2 && STATE_BY_CODE.has(text.toUpperCase())) return text.toUpperCase()
  return null
}

/** True when the value is a known city (not just a state name typed into the city field). */
export function isDictionaryCity(rawCity?: string | null): boolean {
  const text = raw(rawCity).toLowerCase()
  if (!text) return false
  return CITY_STATE_LOWER.has(text) || CITY_STATE_LOWER.has(normalizeCityName(rawCity).toLowerCase())
}

function raw(value?: string | null) {
  return (value || '').trim().replace(/\s+/g, ' ')
}

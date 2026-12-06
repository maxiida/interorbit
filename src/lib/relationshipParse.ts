// Rule-based reader for pasted contact text (email signatures, meeting notes, spreadsheet rows).
// Produces people with a suggested Type, Level and Focus areas; the user checks them before adding.

import { FOCUS_AREAS, type ContactLevel } from '@/lib/relationshipModel'

export interface ParsedPerson {
  id: number
  on: boolean
  open?: boolean
  name: string
  title: string
  org: string
  dept: string
  city: string
  email: string
  phone: string
  context?: string
  type: string
  level: ContactLevel
  focus: string[]
  confidence: number
}

const FOCUS_RULES: Array<[string, RegExp]> = [
  ['AI Policy', /\bAI\b|artificial intelligence|algorithm/i], ['Export', /export/i], ['Trade', /trade|tariff/i],
  ['Tax', /\btax|incentive/i], ['Antitrust', /antitrust|competition/i], ['Privacy', /privacy|data protection/i],
  ['Security', /security|cyber/i], ['Chips', /chip|semiconductor|fab\b/i], ['Data Centers', /data cent(er|re)/i],
  ['Energy', /energy|grid|power|utility|electric|edison/i], ['Environment', /water|environment|emission|air quality|climate|clean air/i],
  ['Permits', /permit|zoning|land use|bureau of engineering|building and safety/i], ['Supply Chain', /supply chain|logistics|port\b/i],
  ['Workforce', /workforce|training|apprentice|technician|intern|hiring/i], ['Labor', /labor|union|IBEW|local \d+/i],
  ['STEM', /STEM|students?|education|internship|school of engineering/i], ['Finance', /capital|finance|investor/i],
  ['ESG', /ESG|sustainab/i], ['Reputation', /reporter|editor|producer|journalist|news|times|radio|podcast|media|story/i], ['Crisis', /crisis|emergency/i],
]
const TYPE_RULES: Array<[string, RegExp]> = [
  ['Media', /times|news|radio|podcast|reporter|editor|journal|herald|ledger|producer|KCRW|NPR|\bTV\b/i],
  ['Labor', /IBEW|union|local \d+|labor council/i],
  ['Utility', /edison|utility|PG&E|water district|power authority/i],
  ['Academia', /university|college|institute|professor|dean|UCLA|USC|stanford|school of/i],
  ['Regulator', /commission|CPUC|\bFCC\b|\bFTC\b|\bSEC\b|\bEPA\b/i],
  ['State Gov', /state of|assembly|senate district|governor|california \w+ (department|board)/i],
  ['Federal', /U\.S\.|federal|department of commerce|bureau of industry/i],
  ['Congress', /congress|house of representatives/i],
  ['Local Gov', /city of|county|council|port of|mayor|bureau of engineering/i],
  ['NGO', /foundation|nonprofit|charit/i],
  ['Association', /coalition|alliance|association|chamber/i],
]
const LEVEL_RULES: Array<[ContactLevel, RegExp]> = [
  ['Exec', /\b(CEO|president|chief(?! of staff)|mayor|council ?member|assembly ?member|supervisor|representative|board member|senator|commissioner|secretary|business manager)\b/i],
  ['Senior', /\b(VP|vice president|head of|dean|chief of staff|managing editor|deputy director)\b/i],
  ['Director', /\bdirector\b/i],
  ['Manager', /\b(manager|reporter|producer|correspondent|lead)\b/i],
]
const BY_TYPE: Record<string, string[]> = {
  'Local Gov': ['Permits', 'Workforce'], 'State Gov': ['Energy', 'Tax'], Federal: ['Trade', 'Export'], Congress: ['AI Policy'],
  Regulator: ['Energy'], Media: ['Reputation'], Academia: ['STEM', 'Workforce'], Labor: ['Labor', 'Workforce'],
  NGO: ['Environment', 'ESG'], Association: ['Trade'], Utility: ['Energy'], Partner: ['Supply Chain'],
}

const CITIES = ['Los Angeles', 'San Francisco', 'San Diego', 'San Jose', 'Sacramento', 'Oakland', 'Santa Monica', 'Rosemead', 'Long Beach', 'Pasadena', 'Irvine', 'Vernon', 'Fresno', 'Austin', 'Dallas', 'Houston', 'Seattle', 'Portland', 'Phoenix', 'Denver', 'Washington', 'New York', 'Boston', 'Chicago', 'Atlanta']
const TITLE_RX = /director|manager|chief|reporter|editor|councilmember|professor|president|\bVP\b|vice|head|officer|commissioner|senator|representative|dean|producer|analyst|counsel|staff|correspondent|founder|partner/i
const ORG_RX = /inc\b|llc|university|college|department|council|times|edison|agency|office|association|coalition|commission|city of|county|authority|port of|bureau|institute|school|IBEW|local \d+|KCRW|foundation|alliance|news|radio/i
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/
const PHONE = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/

const isName = (s: string) => /^(Dr\.|Mr\.|Ms\.|Mrs\.|Rep\.|Sen\.)?\s*[A-Z][a-z'’-]+(\s[A-Z]\.?)?(\s[A-Z][a-z'’-]+){1,2}$/.test(s.trim())
const cityOf = (s: string) => CITIES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(s)) || ''

type Raw = Partial<Pick<ParsedPerson, 'name' | 'title' | 'org' | 'dept' | 'city' | 'email' | 'phone' | 'context'>>

function fromRows(text: string): Raw[] {
  const lines = text.trim().split('\n').filter(Boolean)
  const sep = lines[0].includes('\t') ? '\t' : ','
  let rows = lines.map((l) => l.split(sep).map((c) => c.trim()))
  let cols = ['name', 'title', 'org', 'city', 'email']
  if (/name/i.test(rows[0][0])) {
    cols = rows[0].map((c) => (/name/i.test(c) ? 'name' : /title|position/i.test(c) ? 'title' : /org|company|agency/i.test(c) ? 'org' : /city|location/i.test(c) ? 'city' : /mail|contact/i.test(c) ? 'email' : /dep/i.test(c) ? 'dept' : 'x'))
    rows = rows.slice(1)
  }
  return rows.map((r) => { const p: Record<string, string> = {}; cols.forEach((c, i) => { p[c] = r[i] || '' }); return p as Raw })
}

function fromBlock(block: string): Raw[] {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
  const p = { name: '', title: '', org: '', dept: '', city: '', email: '', phone: '' }
  for (const line of lines) {
    const email = line.match(EMAIL)
    const phone = line.replace(EMAIL, '').match(PHONE)
    if (email) p.email = email[0]
    if (phone) p.phone = phone[0]
    if (email || phone) continue
    if (!p.name && isName(line)) { p.name = line; continue }
    const city = cityOf(line)
    if (!p.city && city && new RegExp(`^${city}(,\\s*[A-Z]{2})?$`, 'i').test(line)) { p.city = city; continue }
    if (!p.title && TITLE_RX.test(line)) { p.title = line; continue }
    if (!p.org && ORG_RX.test(line)) { p.org = line; if (!p.city && city) p.city = city; continue }
    if (!p.org) p.org = line
  }
  return p.name ? [p] : []
}

function fromProse(text: string): Raw[] {
  const people: Raw[] = []
  const rx = /(?:with|meet|met|call(?:ed)?|and)\s+((?:Dr\.\s)?[A-Z][a-z'’-]+(?:\s[A-Z][a-z'’-]+){1,2}),\s*([^,.]+?)\s+(?:at|of|from)\s+(?:the\s+)?([A-Z][^,.]+?)(?=[,.]|\s+(?:about|on|for|to)\b)/g
  const sentences = text.split(/(?<=[a-z]{2}[.!?])\s+/)
  let m: RegExpExecArray | null
  while ((m = rx.exec(text))) {
    const sentence = sentences.find((st) => st.includes(m![1])) || text
    people.push({ name: m[1], title: m[2].trim(), org: m[3].trim(), city: cityOf(sentence), context: sentence })
  }
  return people
}

/** Fill Type, Level, Focus areas and confidence from the person's own fields. */
export function classifyPerson<T extends Raw>(p: T): T & Pick<ParsedPerson, 'type' | 'level' | 'focus' | 'confidence'> {
  const out = { ...p } as T & ParsedPerson
  out.title = out.title || ''; out.org = out.org || ''; out.dept = out.dept || ''; out.city = out.city || ''; out.email = out.email || ''
  const hay = `${out.title} ${out.org} ${out.context || ''}`
  const who = `${out.title} ${out.org}`
  if (!out.dept && /,/.test(out.title)) { const [t, ...d] = out.title.split(','); out.title = t.trim(); out.dept = d.join(',').trim() }
  out.type = (TYPE_RULES.find(([, rx]) => rx.test(who)) || ['Partner'])[0]
  out.level = (LEVEL_RULES.find(([, rx]) => rx.test(out.title)) || ['Staff'])[0]
  const known = new Set(FOCUS_AREAS.map((f) => f.short))
  let focus = FOCUS_RULES.filter(([f, rx]) => known.has(f) && rx.test(hay)).map(([f]) => f).slice(0, 4)
  if (out.type === 'Media' && !focus.includes('Reputation')) focus.unshift('Reputation')
  if (!focus.length) focus = (BY_TYPE[out.type] || ['Supply Chain']).filter((f) => known.has(f))
  out.focus = focus
  const signals = [out.title, out.org, out.city, out.email].filter(Boolean).length
  out.confidence = Math.min(97, 62 + signals * 8 + (out.type !== 'Partner' ? 5 : 0))
  return out
}

export function detectPeople(text: string): ParsedPerson[] {
  const t = text.trim()
  if (!t) return []
  const lines = t.split('\n').filter(Boolean)
  let raw: Raw[]
  if (lines.length > 1 && lines.every((l) => l.includes('\t'))) raw = fromRows(t)
  else if (lines.length <= 2 && t.length > 120) raw = fromProse(t)
  else raw = t.split(/\n\s*\n/).flatMap(fromBlock)
  if (!raw.length) raw = fromProse(t)
  return raw.filter((r) => r.name).map((r, i) => classifyPerson({ id: i + 1, on: true, name: '', ...r }) as ParsedPerson)
}

import { NextRequest } from 'next/server'
import { getSession } from '@/lib/auth'
import { aiRateLimitedResponse, takeAiRequest } from '@/lib/aiRateLimit'
import { USE_DB } from '@/lib/db'
import prisma from '@/lib/prisma'
import { buildHQDashboardData } from '@/lib/dashboard/hqDashboard'
import { buildRegionDashboardData, resolveRegionDashboardName } from '@/lib/dashboard/regionDashboard'
import { buildMADashboardData } from '@/lib/dashboard/maDashboard'
import { isRegionRole } from '@/lib/userRole'
import { getRegionNameVariants, normalizeRegionName, STAKEHOLDER_TYPE_OPTIONS, REGION_OPTIONS } from '@/lib/constants'
import { getLocalQuarterParts } from '@/lib/appTime'
import { requestAiJson, requestAiText, unwrapAiReply } from '@/server/ai/shared/apiClient'
import { retrieveRelevantChunks } from '@/server/ai/chat/knowledgeRetriever'
import { runDecisionAssist } from '@/server/ai/decision/runDecision'
import type { DecisionRiskLevel } from '@/lib/ai/types'
import type { SessionUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const MAX_MESSAGE_LENGTH = 500
// Earlier turns come back from the client, so each one is capped too (answers run longer than questions).
const MAX_CONTEXT_MESSAGE_LENGTH = 4000
const MAX_CONTEXT_MESSAGES = 10
const RECORDS_LIMIT = 10

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

interface IntentResult {
  reasoning?: string
  type: 'dashboard' | 'records' | 'knowledge' | 'clarify' | 'decision'
  confidence?: 'high' | 'low'
  clarifyQuestion?: string
  dashboardFocus?: string | string[]
  dashboardRegion?: string
  dashboardQuarter?: DashboardQuarter
  crossQuarter?: boolean
  recordFilters?: RecordFilters
  decisionInput?: DecisionInput
}

// A past quarter the user named (such as "Q2" or "second quarter"). When year is omitted, match the most recent year among available quarters
interface DashboardQuarter {
  year?: number
  quarter: number
}

// Decision support input: the event description plus the location used to scope candidate relationships
interface DecisionInput {
  scenario?: string
  city?: string | string[]
  region?: string | string[]
}

interface RecordFilters {
  keyword?: string
  region?: string | string[]
  city?: string | string[]
  stakeholderType?: string | string[]
  targetCategory?: string
  visitStatus?: 'visited' | 'unvisited'
  updateStatus?: 'updated' | 'outdated'
  countOnly?: boolean
  maintainerCountDistribution?: boolean
  sort?: 'oldestVisit' | 'recentVisit' | 'recentUpdate'
  limit?: number
  // A semantic description finer than the structured conditions (such as "TV station"), used to widen recall on the structured candidate set plus a second AI pass;
  // it can be one word or several synonyms/variants (such as ["TV station","television","broadcast"]) to widen recall
  refineHint?: string | string[]
}

// Structured state of one records query: sent to the client over SSE, returned next turn, used for paging (("more")) and incremental follow-ups
interface TurnState {
  kind: 'records'
  filters: RecordFilters
  offset: number
  total: number
}

// Spoken cues for pure paging/append intent; combined with "short message" so a long sentence that happens to contain "more" is not mistaken for paging
const CONTINUATION_RE = /\b(more|continue|go on|keep going|next( page| batch)?|the rest|show (me )?(all|the rest|more)|list (them )?all|anything else|any more|what else)\b/i

function isContinuationMessage(message: string): boolean {
  const m = message.trim()
  return m.length <= 24 && CONTINUATION_RE.test(m)
}

// The "owners per relationship" distribution is a fixed data capability; a narrow rule routes straight to the backend
// so complex phrasings are not misread as a plain relationship count. Permissions are still checked by the server handler.
function isMaintainerCountDistributionMessage(message: string): boolean {
  const compact = message.replace(/\s+/g, ' ')
  const hasMaintainerConcept = /\bowners?\s+(count|per|each|by)\b|\b(number|count) of owners\b|\b\d+\s*owners?\b|\b(one|two|three|four|five|single|multiple)\s+owners?\b|\bowners? per relationship\b|\beach relationship\b.*\bowners?\b/i.test(compact)
  const hasDistributionConcept = /distribution|breakdown|group(ed)? by|share|proportion|percent|percentage|%|ratio|how many each/i.test(compact)
  return hasMaintainerConcept && hasDistributionConcept
}

// Validate the client-supplied prevTurn (untrusted input): drop it if malformed; filters still go through normalizeRecordFilters + permission filtering later
function parsePrevTurn(raw: unknown): TurnState | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as Record<string, unknown>
  if (t.kind !== 'records') return null
  if (typeof t.offset !== 'number' || !Number.isFinite(t.offset) || t.offset < 0) return null
  if (typeof t.total !== 'number' || !Number.isFinite(t.total)) return null
  if (!t.filters || typeof t.filters !== 'object') return null
  return { kind: 'records', filters: t.filters as RecordFilters, offset: Math.floor(t.offset), total: Math.floor(t.total) }
}

const ROLE_LABELS: Record<string, string> = {
  HQ: 'HQ',
  REGION: 'Region',
  LOCAL: 'Office',
}

// ── Entity dictionaries & normalization ─────────────────────────────────────

// Informal stakeholder type → standard value
const STAKEHOLDER_SYNONYM: Record<string, string> = {
  government: 'Government Agencies',
  gov: 'Government Agencies',
  agency: 'Government Agencies',
  agencies: 'Government Agencies',
  regulator: 'Government Agencies',
  media: 'Media & KOLs',
  mediakol: 'Media & KOLs',
  kol: 'Media & KOLs',
  creator: 'Media & KOLs',
  reporter: 'Media & KOLs',
  association: 'Associations & Experts',
  expert: 'Associations & Experts',
  society: 'Associations & Experts',
  chamber: 'Associations & Experts',
}

function normalizeStakeholderType(value: string): string | null {
  const v = value.trim()
  if (STAKEHOLDER_TYPE_OPTIONS.includes(v)) return v
  const mapped = STAKEHOLDER_SYNONYM[v.toLowerCase()] || STAKEHOLDER_SYNONYM[v]
  return mapped && STAKEHOLDER_TYPE_OPTIONS.includes(mapped) ? mapped : null
}

function toArray(value: unknown): string[] {
  if (value == null) return []
  const arr = Array.isArray(value) ? value : [value]
  return arr.map(v => String(v).trim()).filter(Boolean)
}

// Key category list (DB dictionary), cached in-process for 5 minutes, used to snap the user's wording to real category names
let targetCache: { names: string[]; expires: number } | null = null

async function getTargetNames(): Promise<string[]> {
  if (!USE_DB) return []
  const now = Date.now()
  if (targetCache && targetCache.expires > now) return targetCache.names
  try {
    const rows = await prisma.targetCategory.findMany({
      where: { isActive: true },
      select: { name: true },
      orderBy: { sortOrder: 'asc' },
    })
    const names = rows.map(r => r.name).filter(Boolean)
    targetCache = { names, expires: now + 5 * 60_000 }
    return names
  } catch {
    return targetCache?.names || []
  }
}

// Map a key category keyword the user mentioned to a real category name (substring match); if nothing matches, return it as is for fuzzy search
function snapTarget(raw: string, names: string[]): string {
  const v = raw.trim()
  if (!v) return v
  const exact = names.find(n => n === v)
  if (exact) return exact
  const contains = names.find(n => n.includes(v) || v.includes(n))
  return contains || v
}

// ── AI-powered intent recognition ───────────────────────────────────────────

function buildIntentSystemPrompt(targetNames: string[]): string {
  const targetHint = targetNames.length
    ? `\n[Segment list] When the user mentions a segment, map it to one of these real category names where possible (a distinctive fragment is fine):\n${targetNames.join(', ')}`
    : ''

  // Same "current quarter" definition as the dashboards, so the model never guesses relative quarters
  const { year: currentYear, quarter: currentQuarter } = getLocalQuarterParts()
  const prevQuarter = currentQuarter === 1 ? 4 : currentQuarter - 1
  const prevQuarterYear = currentQuarter === 1 ? currentYear - 1 : currentYear

  return `You are the intent recognition module of Interorbit, a relationship management system. First work out what the user actually wants, then output one JSON object.

[Current time] The current quarter is ${currentYear} Q${currentQuarter}.
- "last quarter" / "previous quarter" = ${prevQuarterYear} Q${prevQuarter} (quarter:${prevQuarter}${prevQuarterYear !== currentYear ? `, year:${prevQuarterYear}` : ''})
- "last year" = ${currentYear - 1}
Use this to resolve relative time expressions. Do not guess.

The system has five response types:
Users may use either current or older wording: engagement = visit completion / visit rate; freshness = update rate; segment = key category; target = key stakeholder.

1. "dashboard": metrics for the user, their region or HQ (total relationships, target coverage, engagement, freshness, info issues, employee issues, unmet segments, segment breakdown)
2. "records": find or count specific relationship records (by organization, contact, title, city, region, stakeholder type, segment, visited/updated status and so on), and the distribution of owners per relationship
3. "decision": the user **describes a specific PR event, situation, media issue or crisis** (a fire, a complaint, a relocation dispute, negative coverage, a government inspection, an emergency) and **asks for help responding or which relationships to use**. This is not a plain filtered lookup; the AI assesses the scenario and recommends matching relationships
4. "knowledge": help using the system, how-to guidance, business rules, or anything unrelated to the above
5. "clarify": when you cannot tell what the user wants, a key condition is missing, or the message is clearly ambiguous, return one short follow-up question in English

[Output format] Output strict JSON and nothing else. Fields:
{
  "reasoning": "one sentence on how you read this message (required; think first, then fill in)",
  "type": "dashboard" | "records" | "decision" | "knowledge" | "clarify",
  "confidence": "high" | "low",
  "clarifyQuestion": "required when type=clarify, otherwise omit",
  "dashboardFocus": "set when type=dashboard (may be an array, see below)",
  "dashboardRegion": "set when type=dashboard and the user names a specific region (see below)",
  "dashboardQuarter": { ... set when the user names a quarter, see below },
  "crossQuarter": "set to true when the user asks for a multi-quarter comparison or trend (see below)",
  "recordFilters": { ... set when type=records },
  "decisionInput": { ... set when type=decision }
}

[Recognizing decision and decisionInput]
- Signal: the message has both an "event or situation description" and an intent like "help / a plan / who should I contact / how do I respond / which relationships do I need". A plain filtered lookup of existing relationships (such as "which media contacts do we have in Los Angeles") is still records, not decision
- decisionInput fields:
  - scenario: the event the user described (keep the key points of their wording; do not embellish)
  - city: the city where it happened (string or array)
  - region: the region it belongs to (must be one of: ${REGION_OPTIONS.join(', ')}); set only when the user names a region
- [Important: location required] Decision support must know which city or region the event is in to scope the relationships it can recommend. If the user describes an event but gives **neither a city nor a region**, do not use decision; use type=clarify and ask which city it happened in. Better to ask than to recommend without a location

[dashboardFocus values]
- "overview" overall summary | "total" total relationships | "targetCoverage" target coverage | "visit" engagement | "update" freshness
- "anomaly" issues (info + employee) | "anomalyInfo" info issues | "anomalyEmployee" employee issues | "unmet" unmet segments | "targetList" segment breakdown
- "regions" side-by-side region comparison (when the user wants data "for each region / by region / across regions")
- When one message asks about **several metrics** (such as "what are the engagement and freshness"), set dashboardFocus to an **array**: ["visit","update"]

[dashboardRegion: a specific region]
- When type=dashboard and the message **names a specific region** (such as "New England overall" or "Texas target coverage"), set that region name (must be one of: ${REGION_OPTIONS.join(', ')})
- This does not depend on the user's own role: even for an HQ user, set it whenever they name a region
- If the user asks for a "comparison across regions" (focus=regions), do not set dashboardRegion

[dashboardQuarter]
- Set only when the user **names a quarter** (such as "Q2", "second quarter" or "2026 Q2"): {"quarter":2}, or {"year":2026,"quarter":2} if they also gave a year. When no quarter is mentioned, **leave this field out** (current quarter by default)
- quarter is 1-4
- "last quarter" must be calculated from the current time (see [Current time] above). Do not guess

[crossQuarter]
- When the user asks for **a comparison or trend across several quarters** (such as "compare Q2 and Q3", "the trend over three quarters" or "data for each quarter"), set it to true
- Fill dashboardFocus as usual, and set dashboardQuarter to the most recent quarter the user mentioned (if any), or leave it out (current quarter)
- The system does not support cross-quarter comparison yet, but needs this flag to tell the user

[recordFilters fields] Include only conditions the user mentioned:
- keyword: a **specific organization, person or unit name fragment** the user gave (such as "Department of Housing", "John Smith", "Maple Grove Community" or "Channel 8 News"). Counties, communities, villages and neighborhoods are just part of a unit name; always put them in keyword, never as a separate category
- [Important] Whenever the message contains a specific organization or unit proper noun, even if the name contains a generic category word (such as "Channel 8 News" containing "News" or "XX Daily" containing "Daily"), put the **full proper noun** in keyword. Never drop it as a category signal or cut it down to the category word
- refineHint: use only when the user **gives no full organization name** and searches by **industry, category or a vague description** (such as "any TV station", "whoever handles fire safety" or "the official in charge of urban development"), and a city, region or stakeholder type can scope the search. Put the description here (not in keyword). You may give several synonyms or variants as an array (such as ["TV station","television","broadcast"]) to widen recall; the system first widens the candidate set with these words, then has the AI check each record. Also set the matching structured condition (for "TV station", set stakeholderType to "Media & KOLs")
- city: city name ("Los Angeles", "Boston", "Houston"...); a string or an array of strings (such as "Los Angeles and Houston" → ["Los Angeles","Houston"])
- region: region name (must be one of: ${REGION_OPTIONS.join(', ')}); set only when the user explicitly names a region; may be an array
- stakeholderType: stakeholder type (must be one of: ${STAKEHOLDER_TYPE_OPTIONS.join(', ')}); may be an array
- targetCategory: segment keyword (such as "Fire", "Housing", "Code Enforcement" or "Community")
- visitStatus: "unvisited" not visited | "visited" visited
- updateStatus: "outdated" not updated for a long time | "updated" recently updated
- countOnly: true means the user only wants a count ("how many"), not a list
- maintainerCountDistribution: true means the user wants the number and share of relationships by "how many owners each relationship has". It counts how many relationships have 1 owner, 2 owners, 3 owners and so on. It is not a engagement rate, and not how many relationships one owner handles. When you set it, set no countOnly or other filters
- sort: "oldestVisit" longest since last visit first | "recentVisit" most recently visited first | "recentUpdate" most recently updated first
- limit: the number of results the user asked for (such as "top 10" → 10), at most 10${targetHint}

[Key rules]
- City ≠ region: "relationships in Los Angeles" means the city (city="Los Angeles"), not California; use region only when the user says "California"
- Informal stakeholder types: "government" → Government Agencies; "media / reporters" → Media & KOLs; "associations / experts" → Associations & Experts
- Count questions ("how many...") use records + countOnly:true, not dashboard, unless they ask for overall metrics for the user, their region or HQ
- Follow-ups: if the previous AI reply has a condition note like "(Understood: ...)" and this message is an incremental follow-up such as "what about Boston" or "show the unvisited ones", keep the previous conditions and change only what the user just mentioned
- [Important] Default to records: whenever you can extract **any searchable condition** (city, unit name, person, stakeholder type and so on), use records and show a list by default. Do not clarify over doubts like "list or count" or "anything else they need"
- clarify is only for two cases: 1) the message has no actionable condition at all; 2) the entity is so vague it could mean entirely different things (such as just "Bob"). If a specific unit name is given (such as "Maple Grove Community"), do not clarify; search
- [Small talk] If the message is only a greeting, thanks or goodbye (such as "hi", "are you there", "thanks", "good job", "bye" or "good morning"), type should be "knowledge" (the knowledge path handles small talk). **Do not use clarify**
- [Counts by category] When the user asks "how many XX and YY each" (a breakdown), use records + countOnly:true + a stakeholderType array; the system counts each category
- [Owner count distribution] When the user asks how many relationships have 1 owner, 2 owners and so on, or what share each is, use records + maintainerCountDistribution:true. Do not treat it as a plain countOnly or as a "engagement rate"

[Few-shot examples]
Message: "How many government relationships in Los Angeles" → {"reasoning":"count of government agencies in the city of Los Angeles","type":"records","confidence":"high","recordFilters":{"city":"Los Angeles","stakeholderType":"Government Agencies","countOnly":true}}
Message: "Top 10 longest unvisited in California" → {"reasoning":"California sorted by longest since last visit, top 10","type":"records","confidence":"high","recordFilters":{"region":"California","sort":"oldestVisit","limit":10}}
Message: "Our region's engagement rate" → {"reasoning":"engagement metric for the user's region","type":"dashboard","confidence":"high","dashboardFocus":"visit"}
Message: "Data for each region" → {"reasoning":"side-by-side region comparison","type":"dashboard","confidence":"high","dashboardFocus":"regions"}
Message: "Show Q2 data by region" → {"reasoning":"region comparison for Q2","type":"dashboard","confidence":"high","dashboardFocus":"regions","dashboardQuarter":{"quarter":2}}
Message: "Q2 target coverage" → {"reasoning":"target coverage for the second quarter","type":"dashboard","confidence":"high","dashboardFocus":"targetCoverage","dashboardQuarter":{"quarter":2}}
Message: "Second quarter overall data" → {"reasoning":"Q2 overall summary","type":"dashboard","confidence":"high","dashboardFocus":"overview","dashboardQuarter":{"quarter":2}}
Message: "Compare media relationships in Los Angeles and Houston" → {"reasoning":"media & KOL records in two cities","type":"records","confidence":"high","recordFilters":{"city":["Los Angeles","Houston"],"stakeholderType":"Media & KOLs"}}
Message: "Do we have any TV station contacts in Jersey City" → {"reasoning":"no specific station named, a generic category; recall media in Jersey City, then refine by TV station","type":"records","confidence":"high","recordFilters":{"city":"Jersey City","stakeholderType":"Media & KOLs","refineHint":["TV station","television"]}}
Message: "Which Channel 8 News contacts do we have in Washington, DC" → {"reasoning":"Channel 8 News is a specific outlet name (it contains 'News' but is not a generic category), so it goes into keyword as a whole","type":"records","confidence":"high","recordFilters":{"city":"Washington, DC","stakeholderType":"Media & KOLs","keyword":"Channel 8 News"}}
Message: "Houston Maple Grove Community captain" → {"reasoning":"Maple Grove Community in Houston; captain is a title and the community name is the most distinctive term","type":"records","confidence":"high","recordFilters":{"city":"Houston","keyword":"Maple Grove Community"}}
Message: "Look up Bob for me" → {"reasoning":"only a vague first name; cannot tell who","type":"clarify","confidence":"low","clarifyQuestion":"Which contact do you mean? Please add their full name, organization or city."}
Message: "A fire broke out at a residential complex in Boston and residents are upset. Which relationships should I use?" → {"reasoning":"a fire in Boston with a request for response help and relationship recommendations; decision support with a city","type":"decision","confidence":"high","decisionInput":{"scenario":"A fire broke out at a residential complex and residents are upset; we need to respond","city":"Boston"}}
Message: "A project in Jersey City got negative media coverage. How should we handle it?" → {"reasoning":"a media issue in Jersey City asking for a response plan; decision support","type":"decision","confidence":"high","decisionInput":{"scenario":"A project received negative media coverage and needs a media response","city":"Jersey City"}}
Message: "There was a fire at a residential complex. Who should I contact?" → {"reasoning":"a fire with a request for relationship recommendations, but no city or region to scope them; ask for the location","type":"clarify","confidence":"low","clarifyQuestion":"Which city did the fire happen in? I need the location to match relationships available there."}
Message: "How do I submit a change request" → {"reasoning":"how-to question","type":"knowledge","confidence":"high"}
Message: "New England overall data" → {"reasoning":"overall data for New England","type":"dashboard","confidence":"high","dashboardFocus":"overview","dashboardRegion":"New England"}
Message: "Texas target coverage" → {"reasoning":"target coverage for Texas","type":"dashboard","confidence":"high","dashboardFocus":"targetCoverage","dashboardRegion":"Texas"}
Message: "What are the engagement rate and freshness" → {"reasoning":"two metrics at once","type":"dashboard","confidence":"high","dashboardFocus":["visit","update"]}
Message: "Compare Q2 and Q3" → {"reasoning":"cross-quarter comparison; only single quarters are supported","type":"dashboard","confidence":"high","dashboardFocus":"overview","crossQuarter":true}
Message: "Trend over three quarters" → {"reasoning":"multi-quarter trend","type":"dashboard","confidence":"high","dashboardFocus":"overview","crossQuarter":true}
Message: "How many government and media relationships each" → {"reasoning":"counts of Government Agencies and Media & KOLs","type":"records","confidence":"high","recordFilters":{"stakeholderType":["Government Agencies","Media & KOLs"],"countOnly":true}}
Message: "Across all active relationships, group by the number of owners per relationship and give the count and share of each" → {"reasoning":"distribution of owners per active relationship","type":"records","confidence":"high","recordFilters":{"maintainerCountDistribution":true}}
Message: "Of all relationships, what share has 1 owner and what share has 2" → {"reasoning":"share of relationships by owner count","type":"records","confidence":"high","recordFilters":{"maintainerCountDistribution":true}}
Message: "Thanks, great work" → {"reasoning":"the user is saying thanks; small talk","type":"knowledge","confidence":"high"}
Message: "Hi" → {"reasoning":"a greeting; small talk","type":"knowledge","confidence":"high"}`
}

function buildIntentPrompt(
  message: string,
  context: ChatMessage[],
  targetNames: string[],
  prevFilters?: RecordFilters,
): string {
  const parts: string[] = [buildIntentSystemPrompt(targetNames)]

  if (context.length > 0) {
    const block = context.slice(-4).map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.slice(0, 300)}`).join('\n')
    parts.push(`[Recent conversation]\n${block}`)
  }

  // Structured conditions parsed last turn: follow-ups edit these precisely instead of re-guessing from chat text
  if (prevFilters && Object.keys(prevFilters).length > 0) {
    parts.push(
      `[Conditions from the previous turn]\n${JSON.stringify(prevFilters)}\nIf this message is an incremental follow-up (such as "what about Boston", "show the unvisited ones" or "switch to media"), change only the fields the user just mentioned and keep the rest. If it is a new question, ignore these conditions.`,
    )
  }

  parts.push(`[Current user message]\n${message}`)
  parts.push('Output JSON:')
  return parts.join('\n\n')
}

// Normalize records filters: map informal terms and aliases to real values, and correct invalid values instead of dropping them
function normalizeRecordFilters(filters: RecordFilters, targetNames: string[]): RecordFilters {
  // The owner count distribution always covers all active HQ relationships and does not inherit last turn's city, region or category filters.
  if (filters.maintainerCountDistribution === true) {
    return { maintainerCountDistribution: true }
  }

  const out: RecordFilters = { ...filters }
  delete out.maintainerCountDistribution

  // Region: normalize aliases + validate
  const region = toArray(filters.region)
    .map(z => normalizeRegionName(z))
    .filter(z => REGION_OPTIONS.includes(z))
  if (region.length) out.region = region.length === 1 ? region[0] : region
  else delete out.region

  // Stakeholder type: synonym mapping + validate
  const stakeholder = toArray(filters.stakeholderType)
    .map(g => normalizeStakeholderType(g))
    .filter((g): g is string => !!g)
  if (stakeholder.length) out.stakeholderType = stakeholder.length === 1 ? stakeholder[0] : stakeholder
  else delete out.stakeholderType

  // City: keep an array or a single value
  const city = toArray(filters.city)
  if (city.length) out.city = city.length === 1 ? city[0] : city
  else delete out.city

  // Key category: snap to a real category name
  if (filters.targetCategory) {
    out.targetCategory = snapTarget(filters.targetCategory, targetNames)
  }

  // limit clamp
  if (typeof filters.limit === 'number') {
    out.limit = Math.max(1, Math.min(10, Math.floor(filters.limit)))
  }

  // refineHint drop empties + dedupe (single value or array)
  const hints = Array.from(new Set(toArray(filters.refineHint)))
  if (hints.length) out.refineHint = hints.length === 1 ? hints[0] : hints
  else delete out.refineHint

  return out
}

async function detectIntent(message: string, context: ChatMessage[], prevFilters?: RecordFilters): Promise<IntentResult> {
  const targetNames = await getTargetNames()
  const prompt = buildIntentPrompt(message, context, targetNames, prevFilters)

  const result = await requestAiJson<IntentResult>({
    prompt,
    scope: 'mobile-chat',
    timeoutMs: 15_000,
  })

  if (!result.ok) {
    return { type: 'knowledge' }
  }

  const data = result.data
  const validTypes = ['dashboard', 'records', 'knowledge', 'clarify', 'decision']
  if (!data || !validTypes.includes(data.type)) {
    return { type: 'knowledge' }
  }

  if (data.type === 'records') {
    data.recordFilters = normalizeRecordFilters(data.recordFilters || {}, targetNames)
  }

  // dashboardRegion normalize: align aliases + validate
  if (data.type === 'dashboard' && data.dashboardRegion) {
    const normalized = normalizeRegionName(data.dashboardRegion)
    if (REGION_OPTIONS.includes(normalized)) {
      data.dashboardRegion = normalized
    } else {
      delete data.dashboardRegion
    }
  }

  // crossQuarter validate
  if (data.type === 'dashboard' && data.crossQuarter !== true) {
    delete data.crossQuarter
  }

  // Quarter validation: quarter must be an integer 1-4, otherwise drop the whole quarter condition (fall back to the current quarter)
  if (data.type === 'dashboard' && data.dashboardQuarter) {
    const q = Math.floor(Number(data.dashboardQuarter.quarter))
    const y = Number(data.dashboardQuarter.year)
    if (Number.isInteger(q) && q >= 1 && q <= 4) {
      data.dashboardQuarter = { quarter: q, ...(Number.isInteger(y) && y >= 2000 && y <= 2100 ? { year: y } : {}) }
    } else {
      delete data.dashboardQuarter
    }
  }

  // decision fallback: location is a hard requirement; with neither city nor region, switch to clarify. Better to ask than to force a recommendation
  if (data.type === 'decision') {
    const di = data.decisionInput || {}
    if (!toArray(di.city).length && !toArray(di.region).length) {
      data.type = 'clarify'
      data.clarifyQuestion = data.clarifyQuestion?.trim()
        || 'Which city did this happen in? I need the location to match relationships available there.'
    }
  }

  // clarify without a question → use a default one
  if (data.type === 'clarify' && !data.clarifyQuestion?.trim()) {
    data.clarifyQuestion = 'Please add a bit more detail so I can understand what you need (for example a city, region, stakeholder type or contact).'
  }

  return data
}

// ── Dashboard data formatting ───────────────────────────────────────────────

type StepEmit = (label: string) => void
type StateEmit = (state: TurnState) => void

async function handleDashboard(user: SessionUser, focus?: string | string[], emitStep?: StepEmit, quarter?: DashboardQuarter, targetRegion?: string): Promise<string> {
  // Demo/mock sessions (including a forged demo cookie) must not read the real database, consistent with isMock in other data routes
  if (!USE_DB || user.isMock) return 'Offline mode is on, so live data cannot be queried.'

  // One message may ask about several metrics (such as "visit and update rates"): query the data once, format each focus, then join
  const focuses = (Array.isArray(focus) ? focus.filter((f): f is string => !!f) : [focus])
  const list = focuses.length ? focuses : [undefined]
  const wantsRegions = list.includes('regions')

  // ── Access check: non-HQ users cannot view region data outside their scope ──
  if (targetRegion) {
    if (isRegionRole(user.role)) {
      const userRegionVariants = getRegionNameVariants(user.effectiveRegion || '')
      const targetVariants = getRegionNameVariants(targetRegion)
      const isOwnRegion = targetVariants.some(v => userRegionVariants.includes(v))
      if (!isOwnRegion) {
        return `You can only view data for your region (${user.effectiveRegion}). For ${targetRegion} data, please contact colleagues in that region.`
      }
    }
    if (user.role === 'LOCAL') {
      return `You can only view your own dashboard data. For region-level data, please contact colleagues in that region.`
    }
  }

  // Side-by-side region comparison is an HQ view; region and local users see only their own scope, so explain politely instead of returning out-of-scope data
  if (wantsRegions && user.role !== 'HQ') {
    return 'Side-by-side region comparison is HQ data. You can view overall data, engagement rate, freshness and other metrics for your region or yourself.'
  }

  if (user.role === 'LOCAL') {
    if (quarter) return 'Dashboard data currently shows the current quarter only; past quarters are not supported yet.'
    emitStep?.('Summarizing your dashboard data…')
    const data = await buildMADashboardData(user)
    return list.map(f => formatMADashboard(data, f)).join('\n\n')
  }

  if (isRegionRole(user.role)) {
    if (quarter) return 'Region data currently shows the current quarter only; past quarters are not supported yet.'
    emitStep?.('Summarizing region metrics…')
    const regionName = await resolveRegionDashboardName(user.effectiveRegion || '')
    const data = await buildRegionDashboardData(regionName)
    return list.map(f => formatRegionDashboard(data, regionName, f)).join('\n\n')
  }

  // HQ user named a specific region → show that region's data instead of HQ data
  if (user.role === 'HQ' && targetRegion && !wantsRegions) {
    if (quarter) return `${targetRegion} data currently shows the current quarter only; past quarters are not supported yet.`
    emitStep?.(`Summarizing ${targetRegion} metrics…`)
    const regionName = await resolveRegionDashboardName(targetRegion)
    const data = await buildRegionDashboardData(regionName)
    return list.map(f => formatRegionDashboard(data, regionName, f)).join('\n\n')
  }

  emitStep?.(wantsRegions ? 'Summarizing the region comparison…' : 'Summarizing HQ metrics…')
  const data = await buildHQDashboardData()
  return list.map(f => formatHQDashboard(data, f, quarter)).join('\n\n')
}

function fmtRate(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

function formatMADashboard(data: any, focus?: string): string {
  const s = data.myStats
  const ac = data.anomalyCounts

  if (focus === 'total') return `Total relationships you maintain: ${s.totalRecords} .`
  if (focus === 'visit') return `Your engagement this quarter: ${fmtRate(s.maintenanceRate)}.`
  if (focus === 'update') return `Your freshness this quarter: ${fmtRate(s.updateCoverageRate)}.`
  if (focus === 'anomaly') {
    if (!ac.info && !ac.employee) return 'You have no issues right now.'
    return `Issues:  ${ac.info}  info issues,  ${ac.employee}  employee issues.`
  }
  if (focus === 'anomalyInfo') return `Info issues: ${ac.info} .`
  if (focus === 'anomalyEmployee') return `Employee issues: ${ac.employee} .`
  if (focus === 'unmet') return 'Unmet segments are only available in the HQ and region views. Your dashboard shows your personal segment breakdown; send "segment breakdown" to see it.'
  if (focus === 'targetList' && s.byTargetList?.length) {
    const lines = ['Your segment breakdown:', '']
    for (const item of s.byTargetList) lines.push(`  ${item.name}: ${item.count} `)
    return lines.join('\n')
  }

  const lines = [
    `Here is your dashboard summary:`,
    '',
    `Total relationships: ${s.totalRecords} `,
    `Engagement this quarter: ${fmtRate(s.maintenanceRate)}`,
    `Freshness this quarter: ${fmtRate(s.updateCoverageRate)}`,
    `Activities: ${s.totalInteractions} `,
    `Due soon / overdue tasks: ${s.nearDueCount} / ${s.overdueCount}`,
  ]
  if (ac.info || ac.employee) {
    lines.push(`Issue alerts:  ${ac.info}  info issues,  ${ac.employee}  employee issues`)
  }
  if (s.byTargetList?.length) {
    lines.push('', 'Segment breakdown:')
    for (const item of s.byTargetList) lines.push(`  ${item.name}: ${item.count} `)
  }
  return lines.join('\n')
}

// Side-by-side region comparison (HQ view, current quarter): relationship volume + three core coverage rates, sorted by volume descending
function formatHQRegionComparison(data: any, note?: string): string {
  const regions = (data.regions || []).filter((r: any) => r && r.totalRelations > 0)
  if (!regions.length) return 'No region data yet.'
  const sorted = [...regions].sort((a: any, b: any) => b.totalRelations - a.totalRelations)
  const lines = [`Here is the ${data.currentQuarterLabel} region comparison (sorted by relationship volume):`, '']
  for (const r of sorted) {
    lines.push(
      `**${r.name}**:  ${r.totalRelations}  relationships | Target coverage  ${fmtRate(r.targetCoverageRate)} | Visits  ${fmtRate(r.maintenanceRate)} | Updates  ${fmtRate(r.updateRate)}`,
    )
  }

  // Call out the top region for each core metric so follow-ups like "which region is highest" get a direct answer
  const topVisit = sorted.reduce((a: any, b: any) => (a.maintenanceRate ?? 0) > (b.maintenanceRate ?? 0) ? a : b)
  const topUpdate = sorted.reduce((a: any, b: any) => (a.updateRate ?? 0) > (b.updateRate ?? 0) ? a : b)
  const topTarget = sorted.reduce((a: any, b: any) => (a.targetCoverageRate ?? 0) > (b.targetCoverageRate ?? 0) ? a : b)
  const highlights = [
    `Highest engagement rate: **${topVisit.name}** (${fmtRate(topVisit.maintenanceRate)})`,
    `Highest freshness: **${topUpdate.name}** (${fmtRate(topUpdate.updateRate)})`,
    `Highest target coverage: **${topTarget.name}** (${fmtRate(topTarget.targetCoverageRate)})`,
  ]
  lines.push('', highlights.join('; ') + '.')

  if (note) lines.push('', note)
  return lines.join('\n')
}

// Find the quarter window the user named in the quarter series; when year is omitted, use the most recent matching year
function findQuarterWindow(data: any, q: DashboardQuarter): any | null {
  const series: any[] = data.maintenance?.overview?.quarterSeries || []
  const matches = series.filter(w => w.quarter === q.quarter && (q.year ? w.year === q.year : true))
  return matches.length ? matches[matches.length - 1] : null
}

function availableQuartersHint(data: any): string {
  const series: any[] = data.maintenance?.overview?.quarterSeries || []
  const labels = series.map(w => w.label)
  return labels.length ? `Quarters available: ${labels.join(', ')}.` : ''
}

// HQ data for a named past quarter. The quarter window has only volume and coverage rates; issues, unmet categories and key category breakdown are live figures and are not backdated
function formatHQQuarter(data: any, focus: string | undefined, q: DashboardQuarter): string {
  const w = findQuarterWindow(data, q)
  if (!w) {
    const asked = q.year ? `${q.year} Q${q.quarter}` : `Q${q.quarter}`
    return `No data found for  ${asked} . ${availableQuartersHint(data)}`
  }

  if (focus === 'total') return `${w.label} total relationships: ${w.totalRecords} .`
  if (focus === 'targetCoverage') return `${w.label} target coverage: ${fmtRate(w.targetRelationshipCoverageRate)}.`
  if (focus === 'visit') return `${w.label} engagement: overall  ${fmtRate(w.visitCoverageRate)}, key  ${fmtRate(w.targetVisitCoverageRate)}.`
  if (focus === 'update') return `${w.label} freshness: overall  ${fmtRate(w.updateCoverageRate)}, key  ${fmtRate(w.targetUpdateCoverageRate)}.`
  if (focus === 'anomaly' || focus === 'anomalyInfo' || focus === 'anomalyEmployee') {
    return `Issue data is live and not split by past quarter. To see current issues, ask "how many info issues are there".`
  }
  if (focus === 'unmet' || focus === 'targetList') {
    return `Unmet segments and segment breakdown support the current quarter only (${data.currentQuarterLabel}); past quarters are not supported yet.`
  }

  return [
    `Here is the ${w.label} HQ summary:`,
    '',
    `Total relationships: ${w.totalRecords} `,
    `Target coverage: ${fmtRate(w.targetRelationshipCoverageRate)}`,
    `Engagement: ${fmtRate(w.visitCoverageRate)}`,
    `Freshness: ${fmtRate(w.updateCoverageRate)}`,
    `Target engagement: ${fmtRate(w.targetVisitCoverageRate)}`,
    `Target freshness: ${fmtRate(w.targetUpdateCoverageRate)}`,
  ].join('\n')
}

function formatHQDashboard(data: any, focus?: string, quarter?: DashboardQuarter): string {
  const o = data.overview
  const ac = data.anomalyCounts
  const label = data.currentQuarterLabel

  // Region comparison: current quarter only for now; when a past quarter is named, return current data and say so
  if (focus === 'regions') {
    const note = quarter && findQuarterWindow(data, quarter)?.label !== label
      ? 'Note: side-by-side region comparison supports the current quarter only, so the above is current-quarter data. For HQ overall data for a specific quarter, ask for it separately.'
      : undefined
    return formatHQRegionComparison(data, note)
  }

  // HQ metrics for a named past quarter
  if (quarter) return formatHQQuarter(data, focus, quarter)

  if (focus === 'total') return `${label} total relationships: ${o.totalRelations} .`
  if (focus === 'targetCoverage') {
    return `${label} target coverage: ${fmtRate(o.targetCoverageRate)} (${o.coveredTargetCategories}/${o.totalTargetCategories} categories covered).`
  }
  if (focus === 'visit') {
    return `${label} engagement: overall  ${fmtRate(o.maintenanceRate)}, key  ${fmtRate(o.targetMaintenanceRate)}.`
  }
  if (focus === 'update') {
    return `${label} freshness: overall  ${fmtRate(o.updateRate)}, key  ${fmtRate(o.targetUpdateRate)}.`
  }
  if (focus === 'anomaly') {
    if (!ac?.info && !ac?.employee) return 'No issues right now.'
    return `Issues:  ${ac.info}  info issues,  ${ac.employee}  employee issues.`
  }
  if (focus === 'anomalyInfo') return `Info issues: ${ac?.info ?? 0} .`
  if (focus === 'anomalyEmployee') return `Employee issues: ${ac?.employee ?? 0} .`
  if (focus === 'unmet') {
    const items = o.targetList || o.targetPanel?.items || []
    const unmet = items.filter((t: any) => t.count === 0)
    if (!unmet.length) return 'All segments are met.'
    const lines = [` ${unmet.length}  unmet segments:`, '']
    for (const item of unmet) lines.push(`  ${item.name}: 0`)
    return lines.join('\n')
  }
  if (focus === 'targetList') {
    const items = o.targetPanel?.items || o.targetList || []
    if (!items.length) return 'No segment data yet.'
    const lines = [`${label} segment summary:`, '']
    for (const item of items.slice(0, 15)) {
      lines.push(`  ${item.name}: ${item.count}  (${fmtRate(item.ratio)})`)
    }
    return lines.join('\n')
  }

  const lines = [
    `Here is the ${label} HQ summary:`,
    '',
    `Total relationships: ${o.totalRelations} `,
    `Target coverage: ${fmtRate(o.targetCoverageRate)} (${o.coveredTargetCategories}/${o.totalTargetCategories} categories covered)`,
    `Engagement this quarter: ${fmtRate(o.maintenanceRate)}`,
    `Freshness this quarter: ${fmtRate(o.updateRate)}`,
    `Target engagement: ${fmtRate(o.targetMaintenanceRate)}`,
    `Target freshness: ${fmtRate(o.targetUpdateRate)}`,
  ]
  if (ac) {
    lines.push(`Issue alerts:  ${ac.info}  info issues,  ${ac.employee}  employee issues`)
  }
  return lines.join('\n')
}

function formatRegionDashboard(data: any, regionName: string, focus?: string): string {
  const o = data.overview
  const qm = o.quarterMetrics || {}
  const ac = data.anomalyCounts

  if (focus === 'total') return `${regionName} total relationships: ${o.total}  (key relationships:  ${o.targetCount} ).`
  if (focus === 'targetCoverage') {
    return `${regionName} target coverage: ${fmtRate(qm.targetRelationshipCoverageRate || 0)} (${qm.coveredTargetCategories || 0}/${qm.totalTargetCategories || 0} categories covered).`
  }
  if (focus === 'visit') {
    return `${regionName} engagement this quarter: overall  ${fmtRate(qm.visitCoverageRate || 0)}, key  ${fmtRate(qm.targetVisitCoverageRate || 0)}.`
  }
  if (focus === 'update') {
    return `${regionName} freshness this quarter: overall  ${fmtRate(qm.updateCoverageRate || 0)}, key  ${fmtRate(qm.targetUpdateCoverageRate || 0)}.`
  }
  if (focus === 'anomaly') {
    if (!ac?.info && !ac?.employee) return `${regionName}: no issues right now.`
    return `${regionName} issues:  ${ac.info}  info issues,  ${ac.employee}  employee issues.`
  }
  if (focus === 'anomalyInfo') return `${regionName} info issues: ${ac?.info ?? 0} .`
  if (focus === 'anomalyEmployee') return `${regionName} employee issues: ${ac?.employee ?? 0} .`
  if (focus === 'unmet') {
    const items = o.targetPanel?.items || []
    const unmet = items.filter((t: any) => t.count === 0)
    if (!unmet.length) return `${regionName}: all segments are met.`
    const lines = [`${regionName} has  ${unmet.length}  unmet segments:`, '']
    for (const item of unmet) lines.push(`  ${item.name}: 0`)
    return lines.join('\n')
  }

  const lines = [
    `Here is the ${regionName} summary for this quarter:`,
    '',
    `Total relationships: ${o.total} `,
    `Key relationships: ${o.targetCount} `,
    `Target coverage: ${fmtRate(qm.targetRelationshipCoverageRate || 0)} (${qm.coveredTargetCategories || 0}/${qm.totalTargetCategories || 0} categories covered)`,
    `Engagement this quarter: ${fmtRate(qm.visitCoverageRate || 0)}`,
    `Freshness this quarter: ${fmtRate(qm.updateCoverageRate || 0)}`,
    `Target engagement: ${fmtRate(qm.targetVisitCoverageRate || 0)}`,
    `Target freshness: ${fmtRate(qm.targetUpdateCoverageRate || 0)}`,
  ]
  if (ac) {
    lines.push(`Issue alerts:  ${ac.info}  info issues,  ${ac.employee}  employee issues`)
  }
  return lines.join('\n')
}

// ── Record search ───────────────────────────────────────────────────────────

function buildFilterDesc(filters: RecordFilters): string {
  const descParts: string[] = []
  if (filters.keyword) descParts.push(`keyword: ${filters.keyword}`)
  const cities = toArray(filters.city)
  if (cities.length) descParts.push(`city: ${cities.join(', ')}`)
  const regions = toArray(filters.region)
  if (regions.length) descParts.push(`region: ${regions.join(', ')}`)
  const types = toArray(filters.stakeholderType)
  if (types.length) descParts.push(`type: ${types.join(', ')}`)
  if (filters.targetCategory) descParts.push(`segment: ${filters.targetCategory}`)
  if (filters.visitStatus) descParts.push(filters.visitStatus === 'unvisited' ? 'Not Visited' : 'Visited')
  if (filters.updateStatus) descParts.push(filters.updateStatus === 'outdated' ? 'not updated for a long time' : 'recently updated')
  if (filters.sort === 'oldestVisit') descParts.push('sorted by longest since last visit')
  else if (filters.sort === 'recentVisit') descParts.push('sorted by most recent visit')
  return descParts.join(', ')
}

const RERANK_CAP = 50

const RECORD_SELECT = {
  id: true,
  orgName: true,
  contactTitle: true,
  contactName: true,
  department: true,
  region: true,
  maintainerSecondaryOrgName: true,
  stakeholderType: true,
  adminLevel: true,
  city: true,
  targetCategory: { select: { name: true } },
  latestInteractionDate: true,
  lastConfirmedAt: true,
  relationStatus: true,
  maintainer: true,
} as const

type MaintainerInfo = { id: string; name: string; avatar: string | null; email: string | null }

// Parse the maintainer field (comma-separated employee IDs) into a map of employee ID → {ID, name, avatar, email}  used to show "relationship owners"
async function resolveMaintainerNames(records: any[]): Promise<Map<string, MaintainerInfo>> {
  const ids = new Set<string>()
  for (const r of records) {
    for (const raw of String(r.maintainer || '').split(',')) {
      const id = raw.trim()
      if (id) ids.add(id)
    }
  }
  if (!ids.size) return new Map()
  const users = await prisma.user.findMany({
    where: { id: { in: Array.from(ids) } },
    select: { id: true, displayName: true, avatar: true, email: true },
  })
  return new Map(users.map(u => [u.id, { id: u.id, name: u.displayName || u.id, avatar: u.avatar || null, email: u.email || null }]))
}

function formatRecordLines(records: any[], maintainerNames: Map<string, MaintainerInfo>): string[] {
  const lines: string[] = []
  for (const r of records) {
    const target = r.targetCategory?.name || '-'
    const maintainers = String(r.maintainer || '')
      .split(',')
      .map((id: string) => id.trim())
      .filter(Boolean)
      .map((id: string) => maintainerNames.get(id) || { id, name: id, avatar: null, email: null })
    const card = {
      id: r.id,
      org: r.orgName || '-',
      dept: r.department || '',
      title: r.contactTitle || '',
      region: r.region || '-',
      secondaryOrg: r.maintainerSecondaryOrgName || '-',
      city: r.city || '-',
      type: r.stakeholderType || '-',
      target,
      maintainers,
    }
    lines.push(`@@RECORD_CARD@@${JSON.stringify(card)}@@/RECORD_CARD@@`, '')
  }
  return lines
}

// AI Second pass: pack the structured candidates into a numbered list and have the AI return only the numbers matching the user's intent (it writes no content, so no hallucinations or lost links)
// Returns: matched record ids; [] means the AI found no match; null means the call failed (the caller should fall back to the plain list)
async function rerankRecords(message: string, hint: string | string[], candidates: any[]): Promise<number[] | null> {
  const hintText = Array.isArray(hint) ? hint.join(', ') : hint
  const list = candidates
    .map((r, i) => `${i + 1}. ${r.orgName || '-'} | ${r.department || '-'} | ${r.contactTitle || '-'} | ${r.city || '-'}`)
    .join('\n')

  const prompt = `You are the Interorbit relationship filter. The user's original question is: "${message}", and what they mainly want to find is "${hintText}".
Below are candidate relationships already filtered by scope (number | organization | department | title | city). Decide which ones **truly match what the user wants** and return their numbers. Precision over recall: leave out anything irrelevant.

[Candidates]
${list}

Output strict JSON: {"indexes":[array of numbers]}. If none match, return  {"indexes":[]}. Output nothing else.`

  const result = await requestAiJson<{ indexes?: unknown }>({
    prompt,
    scope: 'mobile-chat',
    timeoutMs: 20_000,
  })
  if (!result.ok) return null

  const raw = result.data?.indexes
  if (!Array.isArray(raw)) return null

  const picked = raw
    .map(n => Number(n))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= candidates.length)
    .map(n => candidates[n - 1].id as number)
  return Array.from(new Set(picked))
}

async function handleRecordSearch(
  user: SessionUser,
  filters: RecordFilters,
  message: string,
  emitStep?: StepEmit,
  offset = 0,
  emitState?: StateEmit,
): Promise<string> {
  if (filters.maintainerCountDistribution && user.role !== 'HQ') {
    return 'The owner count distribution is only available to HQ accounts; your account cannot view this company-wide statistic.'
  }

  // Demo/mock sessions (including a forged demo cookie) must not read real relationship data, consistent with isMock in other data routes
  if (!USE_DB || user.isMock) return 'Offline mode is on, so relationship data cannot be queried.'

  if (filters.maintainerCountDistribution) {
    emitStep?.('Summarizing the owner count distribution across all active HQ relationships…')
    const records = await prisma.prmRecord.findMany({
      where: {
        isDeleted: false,
        relationStatus: { in: ['NORMAL', 'Normal'] },
      },
      select: { maintainer: true },
    })

    if (records.length === 0) {
      return 'There are no active relationships to count right now.'
    }

    const buckets = new Map<number, number>()
    for (const record of records) {
      const maintainerCount = new Set(
        String(record.maintainer || '')
          .split(',')
          .map(id => id.trim())
          .filter(Boolean),
      ).size
      buckets.set(maintainerCount, (buckets.get(maintainerCount) || 0) + 1)
    }

    const lines = Array.from(buckets.entries())
      .sort(([a], [b]) => a - b)
      .map(([maintainerCount, relationCount]) => {
        const percentage = (relationCount * 100 / records.length).toFixed(1)
        return `- **${maintainerCount}  owner(s)**: ${relationCount.toLocaleString()}  (${percentage}%)`
      })

    return [
      `Across all current active HQ relationships, **${records.length.toLocaleString()}** in total:`,
      '',
      ...lines,
      '',
      'Method: share = relationships in the group ÷ all active relationships; only non-deleted relationships with a normal status are counted; a duplicated owner ID within one relationship counts once.',
    ].join('\n')
  }

  emitStep?.(`Query conditions: ${buildFilterDesc(filters) || 'no specific conditions; showing the most recently updated'}`)

  // ── Access check: before querying, check whether the requested filters.region is outside the user's scope ──
  const requestedRegions = toArray(filters.region)
  if (isRegionRole(user.role) && requestedRegions.length) {
    const userRegionVariants = getRegionNameVariants(user.effectiveRegion || '')
    const hasOutOfScope = requestedRegions.some(z => !userRegionVariants.includes(z) && !getRegionNameVariants(z).some(v => userRegionVariants.includes(v)))
    if (hasOutOfScope) {
      return `You can only view relationship data for your region (${user.effectiveRegion}). For other regions, please contact colleagues there.`
    }
  }
  if (user.role === 'LOCAL' && requestedRegions.length) {
    return 'You can only view relationship data for your office. For other scopes, please contact the relevant colleagues.'
  }

  // HQ users can query the whole company; REGION users only their region; LOCAL users only their local office
  const accessScope: any[] = []
  if (isRegionRole(user.role)) {
    accessScope.push({ region: { in: getRegionNameVariants(user.effectiveRegion || '') } })
  }
  if (user.role === 'LOCAL') {
    if (user.currentOrgId == null) {
      return 'Your account is not linked to an office, so relationship data cannot be queried.'
    }
    accessScope.push({ ownerOrgId: user.currentOrgId })
  }
  const and: any[] = [...accessScope]

  const keywordOr = filters.keyword
    ? [
        { orgName: { contains: filters.keyword } },
        { contactTitle: { contains: filters.keyword } },
        { department: { contains: filters.keyword } },
        { stakeholderType: { contains: filters.keyword } },
        { region: { contains: filters.keyword } },
        { contactName: { contains: filters.keyword } },
        { city: { contains: filters.keyword } },
      ]
    : null

  if (keywordOr) {
    and.push({ OR: keywordOr })
  }

  const cities = toArray(filters.city)
  if (cities.length) {
    and.push({ OR: cities.map(c => ({ city: { contains: c } })) })
  }

  const regions = toArray(filters.region)
  if (regions.length) {
    const variants = Array.from(new Set(regions.flatMap(z => getRegionNameVariants(z))))
    and.push({ region: { in: variants } })
  }

  const types = toArray(filters.stakeholderType)
  if (types.length) and.push({ stakeholderType: { in: types } })

  // Generic category descriptions (possibly several variants): widen recall with a contains match on organization, department and title
  const hints = toArray(filters.refineHint)
  if (hints.length) {
    and.push({
      OR: hints.flatMap(h => [
        { orgName: { contains: h } },
        { department: { contains: h } },
        { contactTitle: { contains: h } },
      ]),
    })
  }

  if (filters.targetCategory) {
    and.push({ targetCategory: { is: { name: { contains: filters.targetCategory } } } })
  }

  if (filters.visitStatus === 'unvisited') {
    and.push({ interactionDateDt: null })
  } else if (filters.visitStatus === 'visited') {
    and.push({ interactionDateDt: { not: null } })
  }

  if (filters.updateStatus === 'outdated' || filters.updateStatus === 'updated') {
    const ninetyDaysAgo = new Date()
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)
    and.push({ lastConfirmedAt: filters.updateStatus === 'outdated' ? { lt: ninetyDaysAgo } : { gte: ninetyDaysAgo } })
  }

  const where: any = {
    isDeleted: false,
    relationStatus: { in: ['NORMAL', 'Normal'] },
    ...(and.length ? { AND: and } : {}),
  }

  const filterDesc = buildFilterDesc(filters)
  emitStep?.('Querying the relationship database…')
  const total = await prisma.prmRecord.count({ where })

  // Count intent: return only the number, with an echo of how we understood it (lets the user correct us and serves as context for follow-ups)
  if (filters.countOnly) {
    // Counts by category for several stakeholder types ("how many government and media each")
    if (types.length > 1) {
      const perTypeCounts = await Promise.all(types.map(async type => {
        const singleTypeAnd = and.map(clause =>
          clause.stakeholderType ? { stakeholderType: type } : clause,
        )
        const singleTypeWhere = {
          isDeleted: false,
          relationStatus: { in: ['NORMAL', 'Normal'] },
          AND: singleTypeAnd,
        }
        const count = await prisma.prmRecord.count({ where: singleTypeWhere })
        return { type, count }
      }))
      const lines = perTypeCounts.map(tc => `- ${tc.type}: **${tc.count}** `)
      return `${filterDesc ? `With your conditions, ` : ''}here is the breakdown:\n\n${lines.join('\n')}\n\nTotal: **${total}**.`
    }
    return `${filterDesc ? `I understood you want relationships with ${filterDesc}; ` : ''}there are **${total}**.`
  }

  // "more" paging reached the end: everything has been shown
  if (offset > 0 && offset >= total) {
    return `All **${total}** ${filterDesc ? `${filterDesc} ` : ''}relationships have been shown; there are no more.`
  }

  if (total === 0) {
    // Structured conditions may be too strict (for example, the city field of a community-level record may differ from the search term) → keep the most distinctive keyword and retry with the other conditions relaxed
    if (keywordOr && and.length > 1) {
      const relaxedWhere: any = {
        isDeleted: false,
        relationStatus: { in: ['NORMAL', 'Normal'] },
        AND: [...accessScope, { OR: keywordOr }],
      }
      const relaxedTotal = await prisma.prmRecord.count({ where: relaxedWhere })
      if (relaxedTotal > 0) {
        const relaxedRecords = await prisma.prmRecord.findMany({
          where: relaxedWhere,
          select: RECORD_SELECT,
          orderBy: { lastConfirmedAt: 'desc' },
          take: RECORDS_LIMIT,
        })
        const relaxedMaintainers = await resolveMaintainerNames(relaxedRecords)
        const lines = [
          `No exact match${filterDesc ? ` for ${filterDesc}` : ''}; after relaxing the conditions, the keyword "${filters.keyword}" found **${relaxedTotal}**:`,
          '',
          ...formatRecordLines(relaxedRecords, relaxedMaintainers),
        ]
        if (relaxedTotal > relaxedRecords.length) {
          lines.push(` ${relaxedTotal - relaxedRecords.length}  more not shown. Tell me something more specific to narrow it down.`)
        }
        return lines.join('\n')
      }
    }
    return `${filterDesc ? `I understood you want relationships with ${filterDesc}, but ` : 'Sorry, '}no matching relationship records were found. If this is not what you meant, try rephrasing or adding conditions.`
  }

  // ── AI Second AI pass: when there is a finer description, more candidates than the display limit (otherwise all would be shown anyway) and a manageable size, let the AI pick from the structured candidates ──
  const hintText = hints.length ? hints.join(', ') : ''
  if (hints.length && total > RECORDS_LIMIT && total <= RERANK_CAP) {
    const candidates = await prisma.prmRecord.findMany({
      where,
      select: RECORD_SELECT,
      orderBy: { lastConfirmedAt: 'desc' },
      take: RERANK_CAP,
    })
    emitStep?.(`Using AI to filter ${candidates.length} candidates for records related to "${hintText}"…`)
    const pickedIds = await rerankRecords(message, hints, candidates)
    if (pickedIds) {
      if (pickedIds.length) {
        const picked = candidates.filter(c => pickedIds.includes(c.id))
        const pickedMaintainers = await resolveMaintainerNames(picked)
        const lines = [
          `In ${filterDesc || 'this scope'}, I found **${picked.length}** relationships related to "${hintText}":`,
          '',
          ...formatRecordLines(picked, pickedMaintainers),
        ]
        return lines.join('\n')
      }
      // AI The AI found no match → show all candidates in scope so the user does not come up empty
      const candidateMaintainers = await resolveMaintainerNames(candidates)
      const lines = [
        `Nothing clearly matched "${hintText}". Here are all **${candidates.length}** relationships in ${filterDesc || 'this scope'} for reference:`,
        '',
        ...formatRecordLines(candidates, candidateMaintainers),
      ]
      return lines.join('\n')
    }
    // pickedIds is null (AI call failed) → fall back to the plain list below
  }

  const orderBy =
    filters.sort === 'oldestVisit'
      ? { latestInteractionDate: 'asc' as const }
      : filters.sort === 'recentVisit'
        ? { latestInteractionDate: 'desc' as const }
        : { lastConfirmedAt: 'desc' as const }

  const take = filters.limit || RECORDS_LIMIT

  const records = await prisma.prmRecord.findMany({
    where,
    select: RECORD_SELECT,
    orderBy,
    skip: offset,
    take,
  })

  const maintainerNames = await resolveMaintainerNames(records)

  const newOffset = offset + records.length
  // Save this turn's paging state so the next "more" continues from here
  emitState?.({ kind: 'records', filters, offset: newOffset, total })

  const header = offset > 0
    ? `Here are the next **${records.length}** (of **${total}**):`
    : `${filterDesc ? `I understood you want relationships with ${filterDesc}. ` : ''}Found **${total}** in total; here are **${records.length}**:`

  const lines = [header, '', ...formatRecordLines(records, maintainerNames)]

  const remaining = total - newOffset
  if (remaining > 0) {
    lines.push(
      `There are **${remaining}** more relationships not shown. Reply "more" to see them, or add an organization name, person or keyword to narrow it down.`,
    )
  }

  return lines.join('\n')
}

// ── AI decision support ───────────────────────────────────────────────────────────────

const RISK_LABEL: Record<DecisionRiskLevel, string> = {
  high: 'High Risk',
  medium: 'Medium Risk',
  low: 'Low Risk',
}

const DECISION_TOP_N = 5

function normalizeDecisionLocation(input: DecisionInput): { cities: string[]; region?: string } {
  const cities = toArray(input.city)
  const region = toArray(input.region)
    .map(z => normalizeRegionName(z))
    .filter(z => REGION_OPTIONS.includes(z))[0]
  return { cities, region }
}

// Fetch owners by recommended record id, using the mobile "basic info + owners" display format
async function fetchMaintainersByIds(ids: number[]): Promise<Map<number, MaintainerInfo[]>> {
  if (!ids.length) return new Map()
  const records = await prisma.prmRecord.findMany({
    where: { id: { in: ids } },
    select: { id: true, maintainer: true },
  })
  const nameMap = await resolveMaintainerNames(records)
  const out = new Map<number, MaintainerInfo[]>()
  for (const r of records) {
    const list = String(r.maintainer || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(id => nameMap.get(id) || { id, name: id, avatar: null, email: null })
    out.set(r.id, list)
  }
  return out
}

// Mobile decision support: reuse the decision engine (company-wide candidates) and condense the result into short text + ranked score cards
async function handleDecision(
  user: SessionUser,
  input: DecisionInput,
  message: string,
  emitStep?: StepEmit,
): Promise<string> {
  // Demo/mock sessions (including a forged demo cookie) must not read real relationship data, consistent with isMock in other data routes
  if (!USE_DB || user.isMock) return 'Offline mode is on, so decision support is unavailable right now.'

  if (user.role === 'LOCAL') {
    return 'Decision support is currently available to HQ and region roles only. You can use relationship search to find your office\'s relationships.'
  }

  const scenario = (input.scenario || message).trim()
  const { cities, region } = normalizeDecisionLocation(input)

  emitStep?.('Assessing the scenario and risk…')
  emitStep?.(`Matching candidates in the relationship base for ${[region, ...cities].filter(Boolean).join(' / ') || 'the target area'}…`)

  const regionScoped = isRegionRole(user.role)
  const result = await runDecisionAssist(
    user,
    {
      scenario,
      region: regionScoped ? (user.effectiveRegion || undefined) : region,
      cities,
      city: cities.join(', ') || undefined,
    },
    { allAccess: !regionScoped },
  )

  if (!result.ok || !result.data) {
    return `Decision support failed: ${result.error || 'AI service error'}`
  }

  const { scenarioAnalysis: sa, recommendedRelations: rels, actions, risks } = result.data

  const headBits = [`**${sa.scenarioType || 'PR event'}**`, RISK_LABEL[sa.riskLevel] || 'Medium Risk']
  if (sa.region) headBits.push(sa.region)
  const lines: string[] = [`Scenario assessment: ${headBits.join(' · ')}`]
  if (sa.neededRelationTypes?.length) {
    lines.push(`Relationships to focus on: ${sa.neededRelationTypes.slice(0, 4).join(', ')}`)
  }
  lines.push('')

  if (!rels.length) {
    lines.push(result.data.emptyRecommendationReason || 'No relationships to recommend in this area yet. Add relationships for this area and try again.')
    if (regionScoped) lines.push('', '> These results cover your region\'s relationships only. If the area falls under another region, contact that region\'s public affairs colleagues for help.')
    return lines.join('\n')
  }

  emitStep?.('Ranking by match and generating recommendations…')

  const top = rels.slice(0, DECISION_TOP_N)
  const ids = top.map(r => r.id).filter((x): x is number => typeof x === 'number')
  const maintainerMap = await fetchMaintainersByIds(ids)

  lines.push(`Matched **${top.length}** available relationships for you (sorted by match):`, '')

  top.forEach((rel, i) => {
    const card = {
      id: typeof rel.id === 'number' ? rel.id : undefined,
      rank: i + 1,
      score: rel.matchScore,
      org: rel.unitName || '-',
      dept: rel.department || '',
      title: rel.contactTitle || '',
      type: rel.stakeholderType || '',
      target: rel.targetCategory || '',
      reason: rel.matchReasons?.[0] || '',
      use: rel.suggestedUse || '',
      maintainers: (typeof rel.id === 'number' ? maintainerMap.get(rel.id) : null) || [],
    }
    lines.push(`@@DECISION_CARD@@${JSON.stringify(card)}@@/DECISION_CARD@@`, '')
  })

  const actionList = (actions || []).slice(0, 3).filter(Boolean)
  if (actionList.length) {
    lines.push('**Recommended actions**')
    for (const a of actionList) lines.push(`- ${a}`)
  }

  const riskList = (risks || []).slice(0, 2).filter(Boolean)
  if (riskList.length) {
    lines.push('', '**Risks**')
    for (const r of riskList) lines.push(`- ${r}`)
  }

  if (regionScoped) lines.push('', '> These results cover your region\'s relationships only. If the area falls under another region, contact that region\'s public affairs colleagues for help.')

  return lines.join('\n')
}

// ── Fallback to AI knowledge-base chat ───────────────────────────────────────

const MOBILE_SYSTEM_PROMPT = `You are Orbit (mobile), the assistant for Interorbit, a relationship management system, serving its business users.

[Core rules]
1. Answer only from the "knowledge base content" below; do not use information outside the knowledge base
2. When the knowledge base has no clear answer, reply: "Sorry, my knowledge base has nothing on this yet. Please contact your region's public affairs colleagues." Never make things up
3. Do not answer questions unrelated to Interorbit
4. Explain how-tos as short numbered steps
5. When mentioning roles, use only these names: HQ, Region, Office
6. Write for business users; do not expose code, field names, API paths or other technical details
7. Keep answers short and easy to read on a phone
8. Formatting: for longer content or several points, separate paragraphs with blank lines; list steps or parallel items with "- " bullets; mark key field names, numbers and conclusions in **bold**, never a whole paragraph

[Exception: small talk] If the message is only a greeting, thanks or goodbye (such as "hi", "are you there", "thanks" or "good job"), reply naturally and briefly; you do not need rule 2's fixed reply, and it does not count as an "unrelated question" under rule 3. Anything about Interorbit business facts must still follow rules 1 and 2 strictly; never make things up.`

function buildFallbackPrompt(
  message: string,
  knowledgeContext: string,
  context: ChatMessage[],
  userRoleLabel: string,
  userName: string,
): string {
  const parts: string[] = [MOBILE_SYSTEM_PROMPT]
  parts.push(`[Current user]\nName: ${userName}\nRole: ${userRoleLabel}`)

  if (knowledgeContext) {
    parts.push(`[Knowledge base content]\n${knowledgeContext}`)
  } else {
    parts.push('[Knowledge base content]\n(No relevant knowledge base content found; follow core rule 2)')
  }

  if (context.length > 0) {
    const block = context.map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content}`).join('\n')
    parts.push(`[Recent conversation]\n${block}`)
  }

  parts.push(`[User question]\n${message}`)
  return parts.join('\n\n')
}

async function handleFallback(
  user: SessionUser,
  message: string,
  context: ChatMessage[],
  sessionId?: string,
): Promise<string> {
  const knowledgeContext = retrieveRelevantChunks(message, 5, user.role)
  const userRoleLabel = ROLE_LABELS[user.role] || user.role
  const prompt = buildFallbackPrompt(message, knowledgeContext, context, userRoleLabel, user.displayName)

  const result = await requestAiText({
    prompt,
    scope: 'mobile-chat',
    timeoutMs: 90_000,
    sessionId,
  })

  if (!result.ok) return `⚠ ${result.error}`

  return unwrapAiReply(result.text)
}

// ── SSE helpers ─────────────────────────────────────────────────────────────

function sseChunk(data: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`)
}

function enqueueText(controller: ReadableStreamDefaultController, text: string) {
  const CHUNK = 8
  for (let i = 0; i < text.length; i += CHUNK) {
    controller.enqueue(sseChunk({ text: text.slice(i, i + CHUNK) }))
  }
}

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache, no-transform',
  'Connection': 'keep-alive',
}

// ── Main handler ────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const user = await getSession()
  if (!user) {
    return new Response(JSON.stringify({ error: 'Not signed in' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const quota = takeAiRequest(user)
  if (!quota.allowed) return aiRateLimitedResponse(quota.retryAfterSec)

  let body: { message?: string; context?: ChatMessage[]; sessionId?: string; prevTurn?: unknown }
  try {
    body = await request.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request format' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return new Response(JSON.stringify({ error: message ? 'Message too long' : 'Message cannot be empty' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const context = Array.isArray(body.context)
    ? body.context
        .filter(
          (m): m is ChatMessage =>
            m != null &&
            typeof m === 'object' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string',
        )
        .slice(-MAX_CONTEXT_MESSAGES)
        .map((m): ChatMessage => ({ role: m.role, content: m.content.slice(0, MAX_CONTEXT_MESSAGE_LENGTH) }))
    : []

  const prevTurn = parsePrevTurn(body.prevTurn)

  const stream = new ReadableStream({
    async start(controller) {
      const emitStep: StepEmit = label => controller.enqueue(sseChunk({ thinkStep: label }))
      const emitState: StateEmit = state => controller.enqueue(sseChunk({ turnState: state }))

      // Pure paging shortcut: when the previous turn was records and this message is only an append intent like "more / next page",
      // reuse last turn's conditions and page forward, skipping AI intent recognition (faster, and avoids repeated output)
      const isContinuation = !!prevTurn && isContinuationMessage(message)

      let intent: IntentResult
      let recordOffset = 0
      if (isContinuation && prevTurn) {
        const targetNames = await getTargetNames()
        intent = { type: 'records', recordFilters: normalizeRecordFilters(prevTurn.filters || {}, targetNames) }
        recordOffset = prevTurn.offset
        emitStep('Loading more results…')
      } else if (isMaintainerCountDistributionMessage(message)) {
        intent = {
          type: 'records',
          reasoning: 'Count the owner distribution per relationship across all active HQ relationships',
          recordFilters: { maintainerCountDistribution: true },
        }
        emitStep(`Understanding your question: ${intent.reasoning}`)
      } else {
        try {
          intent = await detectIntent(message, context, prevTurn?.filters)
        } catch {
          intent = { type: 'knowledge' }
        }
        const reasoning = intent.reasoning?.trim()
        emitStep(reasoning ? `Understanding your question: ${reasoning}` : 'Understanding your question')
      }

      let text: string
      if (intent.type === 'clarify') {
        text = intent.clarifyQuestion?.trim() || 'Please add a bit more detail so I can understand what you need.'
      } else if (intent.type === 'dashboard') {
        try {
          text = await handleDashboard(user, intent.dashboardFocus, emitStep, intent.dashboardQuarter, intent.dashboardRegion)
          if (intent.crossQuarter) {
            text += '\n\n(Note: the above is the data currently available. The system supports single-quarter queries only; cross-quarter comparison and trend analysis are not supported yet. To see a specific quarter, tell me the quarter, such as "Q2 data".)'
          }
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : 'Data query failed'
          text = `Query error: ${errMsg}`
        }
      } else if (intent.type === 'records') {
        // Permission guard: LOCAL users must be linked to a local office
        if (user.role === 'LOCAL' && user.currentOrgId == null) {
          text = 'Your account is not linked to an office, so relationship data cannot be queried.'
        } else {
          try {
            text = await handleRecordSearch(user, intent.recordFilters || {}, message, emitStep, recordOffset, emitState)
          } catch (error) {
            const errMsg = error instanceof Error ? error.message : 'Query failed'
            text = `Relationship query error: ${errMsg}`
          }
        }
      } else if (intent.type === 'decision') {
        if (user.role === 'LOCAL') {
          text = 'Decision support is currently available to HQ and region roles only. You can use relationship search to find your office\'s relationships.'
        } else {
          try {
            controller.enqueue(sseChunk({ callingDecision: true }))
            text = await handleDecision(user, intent.decisionInput || {}, message, emitStep)
          } catch (error) {
            const errMsg = error instanceof Error ? error.message : 'Decision generation failed'
            text = `Decision support error: ${errMsg}`
          }
        }
      } else {
        emitStep('Searching the knowledge base and generating an answer…')
        try {
          text = await handleFallback(user, message, context, body.sessionId)
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : 'AI service error'
          text = `⚠ ${errMsg}`
        }
      }

      enqueueText(controller, text)
      controller.enqueue(sseChunk({ done: true }))
      controller.close()
    },
  })

  return new Response(stream, { headers: SSE_HEADERS })
}

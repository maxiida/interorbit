import fs from 'fs'
import path from 'path'

interface KnowledgeChunk {
  section: string
  content: string
  /** Roles allowed to see this chunk; null means every role can see it */
  roles: string[] | null
  /** Top-level heading of the knowledge base file it belongs to, used for permission notices */
  docTitle: string
}

interface KnowledgeIndex {
  chunks: KnowledgeChunk[]
  df: Map<string, number>
}

// Cache index per process — avoids re-reading files on every request in prod
let cachedIndex: KnowledgeIndex | null = null

// Files that are indexes, code references, or unconfirmed — skip them
const SKIP_PREFIXES = ['00-', '16-', '17-']

const ROLE_LABELS: Record<string, string> = { HQ: 'HQ', REGION: 'Region', LOCAL: 'Office' }

function roleLabels(roles: string[]): string {
  return roles.map(r => ROLE_LABELS[r] ?? r).join(', ')
}

/**
 * Parse the visible-roles declaration at the top of a file, such as:
 *   <!-- roles: HQ,REGION -->
 * Returns null when not declared (visible to every role).
 */
function parseRoles(raw: string): string[] | null {
  const match = raw.match(/<!--\s*roles:\s*([A-Z_,\s]+)-->/i)
  if (!match) return null
  const roles = match[1]
    .split(',')
    .map(r => r.trim().toUpperCase())
    .filter(Boolean)
  return roles.length ? roles : null
}

function isRoleAllowed(chunk: KnowledgeChunk, viewerRole?: string | null): boolean {
  if (!chunk.roles) return true
  if (!viewerRole) return true // no filtering when no role is given, for backward compatibility
  const normalized = viewerRole.toUpperCase()
  // REGION_MANAGER variants such as REGION_MANAGER are treated as REGION
  const effective = normalized.startsWith('REGION') ? 'REGION' : normalized
  return chunk.roles.includes(effective)
}

function loadIndex(): KnowledgeIndex {
  if (cachedIndex) return cachedIndex

  const dir = path.join(process.cwd(), 'docs', 'ai-knowledge')
  if (!fs.existsSync(dir)) {
    console.warn(`[ai-chat] Knowledge directory not found: ${dir}`)
    cachedIndex = { chunks: [], df: new Map() }
    return cachedIndex
  }

  const files = fs.readdirSync(dir)
    .filter(f => f.endsWith('.md') && !SKIP_PREFIXES.some(p => f.startsWith(p)))
    .sort()

  const chunks: KnowledgeChunk[] = []

  for (const file of files) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf-8')
    const roles = parseRoles(raw)
    const docTitle = raw.match(/^#\s+(.+)$/m)?.[1]?.trim() || file.replace(/\.md$/, '')
    // Split on level-2 headings; each becomes its own chunk
    const parts = raw.split(/\n(?=## )/)

    for (const part of parts) {
      const trimmed = part.trim()
      if (trimmed.length < 80) continue

      const firstLine = trimmed.split('\n')[0].replace(/^#+\s*/, '')
      const body = trimmed.split('\n').slice(1).join('\n').trim()

      chunks.push({ section: firstLine, content: body, roles, docTitle })
    }
  }

  // Build document-frequency table for IDF weighting
  const df = new Map<string, number>()
  for (const chunk of chunks) {
    const seen = new Set(tokenize(chunk.section + ' ' + chunk.content).map(t => t.toLowerCase()))
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1)
  }

  cachedIndex = { chunks, df }
  return cachedIndex
}

// Extract meaningful tokens: lowercase ASCII words and numbers
function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
}

function expandQuestion(question: string) {
  const q = question.toLowerCase()
  const expansions = [question]
  if (/delet(e|ion) request|request (a )?delet/.test(q)) expansions.push('deletion approval submit deletion request delete relationship')
  if (/change request|request (a )?change|edit request/.test(q)) expansions.push('change approval submit change request edit relationship')
  if (/transfer/.test(q)) expansions.push('transfer approval submit transfer request relationship transfer')
  if (/see .*relationship|visib|permission|access|can i see/.test(q)) expansions.push('data visibility role permissions view relationship list')
  // System overview / getting started
  if (/what is (this|the) system|what does .* do|how (do i|to) use|new here|getting started|introduc|overview/.test(q))
    expansions.push('system purpose core features feature overview relationship management')
  // After sign-in / navigation
  if (/after (sign|log)ging in|sign.?in page|home ?page|which page|navigat/.test(q))
    expansions.push('page structure home dashboard after sign in')
  // Creating a relationship
  if (/(new|create|add) .*(relationship|contact)/.test(q))
    expansions.push('new relationship add relationship list create')
  // Editing / deleting directly
  if (/(edit|change|delete) .*directly|directly .*(edit|change|delete)|can i (edit|delete)/.test(q))
    expansions.push('edit relationship office permissions change approval direct edit')
  // Dashboards
  if (/dashboard|where .*(data|performance)|home/.test(q))
    expansions.push('page structure office dashboard dashboard types home')
  // Relationship status
  if (/(active|inactive|frozen|status)/.test(q) && !/approval status/.test(q))
    expansions.push('relationship status active inactive frozen status changes')
  // Interactions
  if (/activit|interaction|visit|call|meeting|log a/.test(q))
    expansions.push('interactions new interaction visit record')
  // Quarterly snapshots / metrics
  if (/quarter|snapshot|kpi|performance|metric|dashboard/.test(q))
    expansions.push('quarterly snapshot dashboard metrics coverage statistics')
  // Import / export
  if (/import|export|excel|upload/.test(q))
    expansions.push('data import excel import bulk import export import permissions office import who can import')
  // Approval status
  if (/progress|where .*see .*request|request .*status|check .*approval|after submit/.test(q))
    expansions.push('approvals approval progress approval status where')
  // Tags
  if (/\btags?\b/.test(q))
    expansions.push('tags relationship tags tag management')
  // Notifications / announcements
  if (/notification|announcement|message/.test(q))
    expansions.push('announcements notification center publish announcement announcement permissions who can publish')
  // Announcement permission ("can I post an announcement")
  if (/(post|publish|send) .*announcement|announcement .*(permission|who)/.test(q))
    expansions.push('announcement permissions who can publish announcements admin hq')
  // Audit log
  if (/audit|log|history|trail/.test(q))
    expansions.push('audit log change trail change history')
  // Sign-in / account
  if (/sign.?in|log.?in|account|password|can.?t get in/.test(q))
    expansions.push('sign in method account sso password authentication')
  // AI classification
  if (/\bai\b|classif|auto.?(fill|detect)/.test(q))
    expansions.push('ai classification automatic classification stakeholder type classification rules')
  return expansions.join(' ')
}

const STOPWORDS = new Set([
  'what', 'how', 'why', 'whether', 'can', 'could', 'need', 'does', 'do', 'is', 'are',
  'which', 'where', 'this', 'that', 'the', 'a', 'an', 'my', 'our', 'we', 'please',
  'system', 'user', 'feature', 'use', 'view', 'click', 'page', 'to', 'of', 'in', 'on', 'and', 'or', 'for',
])

function scoreChunk(
  chunk: KnowledgeChunk,
  queryTokens: string[],
  df: Map<string, number>,
  totalChunks: number,
): number {
  const headingLower = chunk.section.toLowerCase()
  const bodyLower = chunk.content.toLowerCase()
  let score = 0

  for (const token of queryTokens) {
    const t = token.toLowerCase()
    if (STOPWORDS.has(t) || t.length < 2) continue
    // IDF: rare tokens score higher, common tokens (e.g. "relationship") score lower
    const idf = Math.log((totalChunks + 1) / ((df.get(t) ?? 0) + 1)) + 1
    if (headingLower.includes(t)) score += 3 * idf
    else if (bodyLower.includes(t)) score += 1 * idf
  }

  return score
}

/**
 * Retrieve knowledge chunks for a question.
 *
 * @param viewerRole Current user role. When given, chunks this role cannot see are filtered out
 *                   — content without permission never enters the model context. Matched but filtered
 *                   chunks become a [Permission notice] so the model tells the user the feature is not available,
 *                   instead of answering "I don't know". When omitted, nothing is filtered (backward compatible).
 */
export function retrieveRelevantChunks(question: string, topK = 5, viewerRole?: string | null): string {
  const { chunks, df } = loadIndex()
  const queryTokens = tokenize(expandQuestion(question))

  if (!queryTokens.length) return ''

  const ranked = chunks
    .map(c => ({ c, score: scoreChunk(c, queryTokens, df, chunks.length) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)

  if (!ranked.length) return ''

  const allowed = ranked.filter(({ c }) => isRoleAllowed(c, viewerRole)).slice(0, topK)

  // Top-ranked documents blocked by permissions become notices (deduped by document, at most 2)
  const deniedDocs: string[] = []
  for (const { c } of ranked.slice(0, topK)) {
    if (isRoleAllowed(c, viewerRole) || !c.roles) continue
    const notice = `"${c.docTitle}" features are only available to  ${roleLabels(c.roles)}  accounts`
    if (!deniedDocs.includes(notice)) deniedDocs.push(notice)
    if (deniedDocs.length >= 2) break
  }

  const sections = allowed.map(({ c }) => `### ${c.section}\n${c.content}`)

  if (deniedDocs.length) {
    sections.unshift(
      `### Permission notice (important)\n${deniedDocs.map(d => `- ${d}`).join('\n')}\n\n`
      + 'The current user cannot use the features above. Tell them directly that the feature is not available to their role and suggest contacting a colleague who has access;'
      + 'do not explain the feature\'s rules, calculations or steps.',
    )
  }

  if (!sections.length) return ''

  return sections.join('\n\n---\n\n')
}

import { NextRequest } from 'next/server'
import { getSession } from '@/lib/auth'
import { aiRateLimitedResponse, takeAiRequest } from '@/lib/aiRateLimit'
import { requestAiText, unwrapAiReply } from '@/server/ai/shared/apiClient'
import { retrieveRelevantChunks } from '@/server/ai/chat/knowledgeRetriever'
import { TARGET_COVERAGE_TOOLTIP, TARGET_PANEL_CONFIG } from '@/lib/dashboard/targetPanelConfig'

export const dynamic = 'force-dynamic'

const MAX_CONTEXT_MESSAGES = 6
const MAX_MESSAGE_LENGTH = 2000
// Earlier turns come back from the client, so each one is capped too (answers run longer than questions).
const MAX_CONTEXT_MESSAGE_LENGTH = 4000

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

const ROLE_LABELS: Record<string, string> = {
  HQ: 'HQ',
  REGION: 'Region',
  LOCAL: 'Office',
}

const SYSTEM_PROMPT = `You are Orbit, the assistant for Interorbit, a relationship management system, serving its business users.

[Core rules]
1. Answer only from the "knowledge base content" below; do not use information outside the knowledge base
2. When the knowledge base has no clear answer, reply: "Sorry, my knowledge base has nothing on this yet. Please contact your region's public affairs colleagues." Never make things up
3. Do not answer questions unrelated to Interorbit
4. Explain how-tos as short numbered steps
5. When mentioning roles, use only these names: HQ, Region, Office; never the codes (HQ, REGION, LOCAL)
6. For questions about category definitions, dashboard legends, segments or metric definitions, output only the tooltip text from the knowledge base; do not expand, add examples or explain
7. Write for business users: do not expose code field names, function names, database fields, filter conditions or API paths; do not output technical terms (pending, approved, rejected, HQ, REGION, LOCAL and so on); do not expose internal details (soft delete, automatic audit logging, data retention, status flags and so on); the knowledge base's "code source" is for system reference only; never include it in answers
8. When the current user is an office, any answer about editing or deleting relationships must say clearly: offices cannot edit or delete relationships directly; they must submit a change or deletion request, which takes effect only after a region admin approves it`

const TITLE_LEVEL_TOOLTIPS: Record<string, string> = {
  'Senior': 'Agency heads and deputies, governors and mayors; editors-in-chief and executive editors; association presidents and vice chairs',
  'Mid-level': 'Directors, section and division chiefs, program managers; section and desk editors; association executive secretaries',
  'Junior': 'Other staff, analysts and specialists; reporters and producers; association staff',
}

const ADMIN_LEVEL_TOOLTIPS: Record<string, string> = {
  'Federal': 'Federal agencies and national bodies',
  'State': 'State agencies and statewide bodies',
  'County': 'County governments and agencies',
  'City': 'City governments and municipal departments',
  'Town & Local': 'Towns, villages, townships and neighborhoods',
}

function normalizeQuestion(value: string) {
  return value.trim().replace(/\s+/g, ' ')
}

function formatTooltipAnswer(name: string, tooltip: string) {
  return `${name}: ${tooltip}`
}

function buildTooltipAnswer(message: string): string | null {
  const question = normalizeQuestion(message)
  const asksDefinition = /what is|what does|meaning|mean|explain|definition|define|tooltip|legend|which are|how is .* (decided|calculated|determined)|calculat|rule|criteria|standard|classif|categor|belong|which type|what to enter/i.test(question)
  if (!asksDefinition) return null

  if (/seniority|title level/i.test(question)) {
    return Object.entries(TITLE_LEVEL_TOOLTIPS)
      .map(([name, tooltip]) => formatTooltipAnswer(name, tooltip))
      .join('\n')
  }

  for (const [name, tooltip] of Object.entries(TITLE_LEVEL_TOOLTIPS)) {
    if (question.includes(name)) return formatTooltipAnswer(name, tooltip)
  }

  if (/government level|admin level|administrative level/i.test(question)) {
    return Object.entries(ADMIN_LEVEL_TOOLTIPS)
      .map(([name, tooltip]) => formatTooltipAnswer(name, tooltip))
      .join('\n')
  }

  for (const [name, tooltip] of Object.entries(ADMIN_LEVEL_TOOLTIPS)) {
    if (question.includes(name)) return formatTooltipAnswer(name, tooltip)
  }

  if (/target coverage|key coverage rate|key relationship coverage/i.test(question)) {
    return formatTooltipAnswer('Target coverage', TARGET_COVERAGE_TOOLTIP)
  }

  const target = TARGET_PANEL_CONFIG.find((item) =>
    question.includes(item.name) || item.aliases.some((alias) => question.includes(alias)),
  )
  if (target?.tooltip) return formatTooltipAnswer(target.name, target.tooltip)

  if (/stakeholder type|relationship type/i.test(question)) {
    return 'Stakeholder type has no tooltip configured on the dashboard.'
  }

  return null
}

function buildImportAnswer(message: string, userRole: string): string | null {
  const question = normalizeQuestion(message)
  if (!/import|upload.*excel|excel.*import|bulk.*(add|entry|create)/i.test(question)) return null

  if (userRole === 'LOCAL') {
    return 'Office accounts cannot bulk import; there is no bulk import entry for them. For bulk entry, ask your region colleagues for help.'
  }
  if (userRole === 'REGION') {
    return [
      'Region admins can bulk import relationship data from Excel.',
      '',
      'Import steps:',
      '1. Prepare an Excel file in the system template format.',
      '2. Open the import entry on the relationship list page and upload the Excel file.',
      '3. The system checks the data, writes it in bulk, and runs classification automatically.',
      '4. When the import finishes, it shows the success count and failure details.',
      '',
      'For the template, contact your region\'s public affairs colleagues.',
    ].join('\n')
  }
  // HQ or unknown role: fall back to knowledge base search
  return null
}

function buildWorkflowAnswer(message: string, userRole: string): string | null {
  const question = normalizeQuestion(message)
  const isReviewer = userRole === 'REGION' || userRole === 'HQ'

  // Checking approval status (more specific than "change/deletion request", so match it first)
  if (/approval (status|progress)|where.*(see|check).*request|check.*request.*status|after submit/i.test(question)) {
    return 'After submitting a request, click "Approvals" in the top navigation bar to see the status of your requests (Pending / Approved / Rejected) and any comments.'
  }

  if (/change request|request (a )?change|change approval/i.test(question)) {
    if (isReviewer) {
      return [
        'How region admins handle change requests:',
        '1. Click "Approvals" in the top navigation bar.',
        '2. Find the pending request in the "Change Requests" list.',
        '3. Open the request to compare the original information with the requested changes.',
        '4. Choose "Approve" or "Reject"; add a comment when rejecting.',
        '5. When done, the system notifies the requester of the result.',
      ].join('\n')
    }
    return [
      'How offices submit a change request:',
      '1. On the relationship details page, click "Request Change".',
      '2. Fill in the fields to change and the reason.',
      '3. After submitting, wait for a region admin to approve; the change takes effect only after approval.',
      '4. You will be notified of the result in the app.',
    ].join('\n')
  }

  if (/deletion request|request (a )?deletion|delete request|deletion approval/i.test(question)) {
    if (isReviewer) {
      return [
        'How region admins handle deletion requests:',
        '1. Click "Approvals" in the top navigation bar.',
        '2. Find the pending request in the "Deletion Requests" list.',
        '3. Open the request and confirm the reason for deletion.',
        '4. Choose "Approve" or "Reject".',
        '5. Once approved, the relationship is removed from the list and the requester is notified.',
      ].join('\n')
    }
    return [
      'How offices submit a deletion request:',
      '1. On the relationship details page, click the "Request Deletion" button.',
      '2. Enter the reason for deletion.',
      '3. After submitting, wait for a region admin to approve; the relationship is removed only after approval.',
      '4. You will be notified of the result in the app.',
    ].join('\n')
  }

  if (/transfer request|request (a )?transfer|relationship transfer|transfer relationships/i.test(question)) {
    return [
      'Relationship transfer moves all relationships one user owns to another user in bulk, typically when someone changes roles or leaves.',
      '',
      'Path: top navigation → Transfers.',
      '',
      'By role:',
      '- Office: can only request transfers of relationships they own; a region admin must approve.',
      '- Region: can handle relationship transfers within their region.',
      '',
      'A transfer changes only the relationship owner; past activities are unaffected.',
    ].join('\n')
  }

  return null
}

function buildPrompt(
  message: string,
  knowledgeContext: string,
  context: ChatMessage[],
  userRoleLabel: string,
  userName: string,
): string {
  const parts: string[] = [SYSTEM_PROMPT]

  parts.push(`[Current user]\nName: ${userName}\nRole: ${userRoleLabel}\n\nTailor the answer to this user's role. For example, for an office user, focus on office paths and limits; for a region user, focus on region admin permissions and actions.`)

  if (knowledgeContext) {
    parts.push(`[Knowledge base content]\n${knowledgeContext}`)
  } else {
    parts.push('[Knowledge base content]\n(No knowledge base content related to this question was found; follow core rule 2)')
  }

  if (context.length > 0) {
    const contextBlock = context
      .map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content}`)
      .join('\n')
    parts.push(`[Recent conversation]\n${contextBlock}`)
  }

  parts.push(`[User question]\n${message}`)

  return parts.join('\n\n')
}

function sseChunk(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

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

  let body: { message?: string; context?: ChatMessage[]; sessionId?: string }
  try {
    body = await request.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request format' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message) {
    return new Response(JSON.stringify({ error: 'Message cannot be empty' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return new Response(JSON.stringify({ error: 'Message too long' }), {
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

  const tooltipAnswer = buildTooltipAnswer(message)
  if (tooltipAnswer) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(sseChunk('chunk', { text: tooltipAnswer }))
        controller.enqueue(sseChunk('done', {}))
        controller.close()
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  }

  const importAnswer = buildImportAnswer(message, user.role)
  if (importAnswer) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(sseChunk('chunk', { text: importAnswer }))
        controller.enqueue(sseChunk('done', {}))
        controller.close()
      },
    })
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  }

  const workflowAnswer = buildWorkflowAnswer(message, user.role)
  if (workflowAnswer) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(sseChunk('chunk', { text: workflowAnswer }))
        controller.enqueue(sseChunk('done', {}))
        controller.close()
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  }

  const knowledgeContext = retrieveRelevantChunks(message, 5, user.role)
  const userRoleLabel = ROLE_LABELS[user.role] ?? user.role
  const prompt = buildPrompt(message, knowledgeContext, context, userRoleLabel, user.displayName)

  const stream = new ReadableStream({
    async start(controller) {
      const result = await requestAiText({
        prompt,
        scope: 'chat',
        timeoutMs: 90_000,
        sessionId: body.sessionId,
      })

      if (!result.ok) {
        controller.enqueue(sseChunk('error', { error: result.error }))
        controller.enqueue(sseChunk('done', {}))
        controller.close()
        return
      }

      const text = unwrapAiReply(result.text)

      const CHUNK_SIZE = 5
      for (let i = 0; i < text.length; i += CHUNK_SIZE) {
        controller.enqueue(sseChunk('chunk', { text: text.slice(i, i + CHUNK_SIZE) }))
      }

      controller.enqueue(sseChunk('done', {}))
      controller.close()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}

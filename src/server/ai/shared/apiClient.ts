import { getAiSettings } from '@/server/settings/aiSettings'

function isDebugEnabled() {
  return process.env.AI_DEBUG === '1' || process.env.AI_DEBUG === 'true'
}

function debugLog(scope: string, ...args: unknown[]) {
  if (isDebugEnabled()) {
    console.log(`[${scope} debug]`, ...args)
  }
}

function extractJsonObject(raw: string) {
  const match = raw.match(/\{[\s\S]*\}/)
  return match ? match[0] : null
}

export interface AiClientError {
  _error?: string
  _parseError?: boolean
  _stage?: string
  _model?: string
  httpStatus?: number
  errorCode?: string
  retryable?: boolean
  retryAfterMs?: number
  aborted?: boolean
  rawResponse?: string
  rawBody?: string
}

interface RequestAiJsonParams {
  prompt: string
  model?: string
  timeoutMs?: number
  scope: string
  signal?: AbortSignal
}

class AiClientRequestError extends Error {
  readonly details: AiClientError

  constructor(details: AiClientError) {
    super(details._error || 'AI request failed')
    this.name = 'AiClientRequestError'
    this.details = details
  }
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined

  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000)
  }

  const retryAt = Date.parse(value)
  if (!Number.isFinite(retryAt)) return undefined
  return Math.max(0, retryAt - Date.now())
}

function buildHttpError(status: number, retryAfter: string | null, stage: string, model?: string): AiClientError {
  const rateLimited = status === 429
  return {
    _error: rateLimited ? 'AI upstream rate limited the request' : `AI upstream HTTP ${status}`,
    _stage: stage,
    _model: model,
    httpStatus: status,
    errorCode: rateLimited ? 'UPSTREAM_RATE_LIMITED' : 'UPSTREAM_HTTP_ERROR',
    retryable: rateLimited || status >= 500,
    retryAfterMs: parseRetryAfterMs(retryAfter),
  }
}

function extractContentFromChatMessage(content: unknown) {
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string') return item.text
        return ''
      })
      .join('')
      .trim()
  }
  return ''
}

function extractJsonFromText<T>(
  raw: string,
  fallbackModel: string,
): { ok: true; data: T; rawResponse: string; model: string } | { ok: false; error: AiClientError } {
  let parsed: T | null = null
  let parseError = ''

  try {
    parsed = JSON.parse(raw) as T
  } catch (error) {
    parseError = error instanceof Error ? error.message : String(error)
    const fallbackJson = extractJsonObject(raw)
    if (fallbackJson) {
      try {
        parsed = JSON.parse(fallbackJson) as T
      } catch (fallbackError) {
        parseError = `${parseError}; fallback: ${
          fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
        }`
      }
    }
  }

  if (!parsed) {
    return {
      ok: false,
      error: {
        _parseError: true,
        _stage: 'response',
        _model: fallbackModel,
        errorCode: 'INVALID_RESPONSE',
        retryable: false,
        rawResponse: raw,
        _error: parseError,
      },
    }
  }

  return {
    ok: true,
    data: parsed,
    rawResponse: raw,
    model: fallbackModel,
  }
}

/**
 * AI provider configuration (OpenAI-compatible Chat Completions API).
 * Works with OpenAI, Azure OpenAI, DeepSeek, Ollama and any other
 * provider that exposes a `/chat/completions` endpoint.
 * Values come from Settings → Integrations & AI, falling back to environment variables.
 */
async function buildApiConfig(_scope: string, model?: string) {
  const settings = await getAiSettings()
  return {
    apiBaseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    resolvedModel: model || settings.model,
  }
}

type ApiConfig = Awaited<ReturnType<typeof buildApiConfig>>

function isAiConfigured(config: ApiConfig) {
  return Boolean(config.apiBaseUrl && config.apiKey && config.resolvedModel)
}

function chatCompletionsUrl(config: ApiConfig) {
  return `${config.apiBaseUrl.replace(/\/$/, '')}/chat/completions`
}

async function parseJsonCompletion<T>(
  bodyText: string,
  fallbackModel: string,
): Promise<
  | { ok: true; data: T; rawResponse: string; outer: unknown; model: string }
  | { ok: false; error: AiClientError }
> {
  let outer: {
    choices?: Array<{ message?: { content?: unknown } }>
    model?: string
    success?: boolean
    errorCode?: number
    errorMsg?: string | null
    data?: unknown
  } | null = null

  try {
    outer = JSON.parse(bodyText) as {
      choices?: Array<{ message?: { content?: unknown } }>
      model?: string
      success?: boolean
      errorCode?: number
      errorMsg?: string | null
      data?: unknown
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        _parseError: true,
        _stage: 'outer',
        errorCode: 'INVALID_RESPONSE',
        retryable: false,
        rawBody: bodyText,
        _model: fallbackModel,
        _error: `AI API JSON parse failed: ${error instanceof Error ? error.message : String(error)}`,
      },
    }
  }

  const raw = extractContentFromChatMessage(outer?.choices?.[0]?.message?.content)
  if (!raw) {
    return {
      ok: false,
      error: {
        _parseError: true,
        _stage: 'empty-response',
        errorCode: 'INVALID_RESPONSE',
        retryable: false,
        rawBody: bodyText,
        _model: fallbackModel,
        _error: outer?.errorMsg || 'AI API did not return standard chat completion payload',
      },
    }
  }

  const parsed = extractJsonFromText<T>(raw, outer?.model || fallbackModel)
  if (!parsed.ok) {
    return {
      ok: false,
      error: {
        ...parsed.error,
        rawBody: bodyText,
      },
    }
  }

  return {
    ok: true,
    data: parsed.data,
    rawResponse: parsed.rawResponse,
    outer,
    model: parsed.model,
  }
}

async function requestChatCompletionsJson<T>(
  prompt: string,
  config: ApiConfig,
  signal: AbortSignal,
  scope: string,
): Promise<
  | { ok: true; data: T; rawResponse: string; outer: unknown; model: string }
  | { ok: false; error: AiClientError }
> {
  const response = await fetch(chatCompletionsUrl(config), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.resolvedModel,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0,
      response_format: { type: 'json_object' },
    }),
    signal,
  })

  const bodyText = await response.text()
  debugLog(scope, 'AI API HTTP status:', response.status)

  if (!response.ok) {
    return {
      ok: false,
      error: buildHttpError(
        response.status,
        response.headers.get('retry-after'),
        'chat-completions',
        config.resolvedModel,
      ),
    }
  }

  return await parseJsonCompletion<T>(bodyText, config.resolvedModel)
}

export async function requestAiJson<T>({
  prompt,
  model,
  timeoutMs,
  scope,
  signal,
}: RequestAiJsonParams): Promise<
  | { ok: true; data: T; rawResponse: string; outer: unknown; model: string }
  | { ok: false; error: AiClientError }
> {
  const config = await buildApiConfig(scope, model)

  const resolvedTimeoutMs = Number(timeoutMs || process.env.AI_TIMEOUT_MS || 60_000)
  if (!isAiConfigured(config)) {
    return {
      ok: false,
      error: {
        _error: 'AI not configured: fill it in under Settings → Integrations & AI, or set OPENAI_BASE_URL / OPENAI_API_KEY / OPENAI_MODEL',
        _model: config.resolvedModel || undefined,
        errorCode: 'AI_NOT_CONFIGURED',
        retryable: false,
      },
    }
  }

  const controller = new AbortController()
  let timedOut = false
  let callerAborted = false
  const abortFromCaller = () => {
    if (controller.signal.aborted) return
    callerAborted = true
    controller.abort(signal?.reason)
  }
  if (signal?.aborted) {
    abortFromCaller()
  } else {
    signal?.addEventListener('abort', abortFromCaller, { once: true })
  }
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return
    timedOut = true
    controller.abort(new DOMException('AI request timed out', 'TimeoutError'))
  }, resolvedTimeoutMs)

  try {
    return await requestChatCompletionsJson<T>(prompt, config, controller.signal, scope)
  } catch (error) {
    debugLog(scope, 'request failed:', error)

    if (error instanceof AiClientRequestError) {
      return {
        ok: false,
        error: {
          ...error.details,
          _model: error.details._model || config.resolvedModel || undefined,
        },
      }
    }

    const fallbackModel = config.resolvedModel || undefined
    if (callerAborted) {
      return {
        ok: false,
        error: {
          _error: 'AI request was cancelled',
          _stage: 'request',
          _model: fallbackModel,
          errorCode: 'REQUEST_ABORTED',
          retryable: false,
          aborted: true,
        },
      }
    }

    if (timedOut) {
      return {
        ok: false,
        error: {
          _error: 'AI request timed out',
          _stage: 'request',
          _model: fallbackModel,
          errorCode: 'REQUEST_TIMEOUT',
          retryable: true,
        },
      }
    }

    return {
      ok: false,
      error: {
        _error: 'Unable to connect to AI upstream',
        _stage: 'request',
        _model: fallbackModel,
        errorCode: 'NETWORK_ERROR',
        retryable: true,
      },
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abortFromCaller)
  }
}

// Some models wrap the answer in JSON (e.g. {"answer": "..."} or {"reply": "..."}),
// so unwrap it into plain text here; if that fails, return it unchanged.
const REPLY_KEYS = [
  'reply',
  'result',
  'answer',
  'content',
  'text',
  'response',
  'message',
]

export function unwrapAiReply(text: string): string {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{')) return text
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return text
  }
  if (!parsed || typeof parsed !== 'object') return text
  const obj = parsed as Record<string, unknown>
  for (const key of REPLY_KEYS) {
    if (typeof obj[key] === 'string') return obj[key] as string
  }
  // Fallback: if the object has exactly one string value, use it
  const values = Object.values(obj)
  if (values.length === 1 && typeof values[0] === 'string') return values[0] as string
  return text
}

interface RequestAiTextParams {
  prompt: string
  model?: string
  timeoutMs?: number
  scope: string
  sessionId?: string
}

export async function requestAiText({
  prompt,
  model,
  timeoutMs,
  scope,
}: RequestAiTextParams): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const config = await buildApiConfig(scope, model)

  if (!isAiConfigured(config)) {
    return { ok: false, error: 'AI chat service is not configured' }
  }

  const resolvedTimeoutMs = Number(timeoutMs || process.env.AI_TIMEOUT_MS || 60_000)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), resolvedTimeoutMs)

  try {
    const response = await fetch(chatCompletionsUrl(config), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.resolvedModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      }),
      signal: controller.signal,
    })

    const bodyText = await response.text()
    debugLog(scope, 'AI chat HTTP status:', response.status)

    if (!response.ok) {
      return { ok: false, error: `AI service error (HTTP ${response.status})` }
    }

    let parsed: { choices?: Array<{ message?: { content?: unknown } }> } | null = null
    try {
      parsed = JSON.parse(bodyText)
    } catch {
      return { ok: false, error: 'AI Could not parse the AI response' }
    }
    const text = extractContentFromChatMessage(parsed?.choices?.[0]?.message?.content).trim()
    if (!text) return { ok: false, error: 'AI returned no usable answer' }
    return { ok: true, text }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: 'AI response timed out. Try again later.' }
    }
    debugLog(scope, 'chat request failed:', error)
    return { ok: false, error: 'Could not connect to the AI service. Try again later.' }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Sends a minimal request to verify an AI provider configuration.
 * Uses the saved/env configuration unless an override is given.
 */
export async function pingAi(override?: { baseUrl: string; apiKey: string; model: string }): Promise<
  { ok: true; latencyMs: number; model: string } | { ok: false; error: string }
> {
  const config: ApiConfig = override
    ? { apiBaseUrl: override.baseUrl, apiKey: override.apiKey, resolvedModel: override.model }
    : await buildApiConfig('ping')
  if (!isAiConfigured(config)) return { ok: false, error: 'AI not configured' }

  const started = Date.now()
  try {
    const response = await fetch(chatCompletionsUrl(config), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.resolvedModel,
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        max_tokens: 5,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) {
      const hint = response.status === 401 ? ' (invalid API key)' : response.status === 404 ? ' (wrong URL or model name)' : ''
      return { ok: false, error: `HTTP ${response.status}${hint}` }
    }
    return { ok: true, latencyMs: Date.now() - started, model: config.resolvedModel }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') return { ok: false, error: 'Connection timed out' }
    return { ok: false, error: 'Could not reach this address' }
  }
}

export type InstagramErrorCategory =
  | "expired_connection"
  | "missing_permission"
  | "window_closed"
  | "private_reply_not_allowed"
  | "recipient_unavailable"
  | "invalid_request"
  | "not_found"
  | "rate_limited"
  | "transient"
  | "uncertain"
  | "unsupported"
  | "unknown"

const RETRYABLE: ReadonlySet<InstagramErrorCategory> = new Set(["rate_limited", "transient"])

export interface InstagramErrorDetails {
  category: InstagramErrorCategory
  message: string
  providerCode?: number | null
  providerSubcode?: number | null
  httpStatus?: number | null
  logId?: string | null
  cause?: unknown
}

export class InstagramError extends Error {
  readonly category: InstagramErrorCategory
  readonly providerCode: number | null
  readonly providerSubcode: number | null
  readonly httpStatus: number | null
  readonly logId: string | null

  constructor(details: InstagramErrorDetails) {
    super(details.message, { cause: details.cause })
    this.name = "InstagramError"
    this.category = details.category
    this.providerCode = details.providerCode ?? null
    this.providerSubcode = details.providerSubcode ?? null
    this.httpStatus = details.httpStatus ?? null
    this.logId = details.logId ?? null
  }

  /** Safe to try again later without risking a duplicate send. */
  get retryable(): boolean {
    return RETRYABLE.has(this.category)
  }

  /** The request may or may not have reached Instagram; never retry blindly. */
  get uncertain(): boolean {
    return this.category === "uncertain"
  }
}

interface ClassifyInput {
  message: string
  httpStatus?: number | null
  isWrite: boolean
  /** True when the failure happened before any response arrived (timeout, dropped connection). */
  noResponse?: boolean
}

const WINDOW_SUBCODES = new Set([2534022, 2018278])
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613])
const PERMISSION_CODES = new Set([3, 10, 200, 299])

export function parseProviderCodes(message: string): { code: number | null; subcode: number | null } {
  const code =
    matchNumber(message, /"code"\s*:\s*(\d+)/) ??
    matchNumber(message, /\(#(\d+)\)/) ??
    matchNumber(message, /\bcode[=: ]+(\d+)\b/i)
  const subcode =
    matchNumber(message, /"error_subcode"\s*:\s*(\d+)/) ??
    matchNumber(message, /\berror_subcode[=: ]+(\d+)\b/i) ??
    matchNumber(message, /\bsubcode[=: ]+(\d+)\b/i)
  return { code, subcode }
}

function matchNumber(text: string, pattern: RegExp): number | null {
  const match = pattern.exec(text)
  return match ? Number(match[1]) : null
}

export function classifyInstagramFailure(input: ClassifyInput): InstagramErrorCategory {
  const { message, httpStatus, isWrite, noResponse } = input
  if (noResponse) return isWrite ? "uncertain" : "transient"

  const { code, subcode } = parseProviderCodes(message)
  const text = message.toLowerCase()

  if (code === 190 || httpStatus === 401 || text.includes("oauthexception") && text.includes("expired")) {
    return "expired_connection"
  }
  if (subcode !== null && WINDOW_SUBCODES.has(subcode)) return "window_closed"
  if (text.includes("outside of allowed window") || text.includes("outside the allowed window")) {
    return "window_closed"
  }
  if (subcode === 2534025 || text.includes("invalid for a private reply")) {
    return "private_reply_not_allowed"
  }
  if (code === 551 || subcode === 1545041) return "recipient_unavailable"
  if ((code !== null && RATE_LIMIT_CODES.has(code)) || httpStatus === 429) return "rate_limited"
  if ((code !== null && PERMISSION_CODES.has(code)) || httpStatus === 403) return "missing_permission"
  if (text.includes("permission") && (text.includes("missing") || text.includes("denied") || text.includes("not granted"))) {
    return "missing_permission"
  }
  if (code === 803 || httpStatus === 404) return "not_found"
  if (code === 100 || httpStatus === 400 || httpStatus === 422) return "invalid_request"
  if (code === 1 || code === 2 || (httpStatus != null && httpStatus >= 500)) {
    // A 5xx on a write may have been applied upstream before the failure surfaced.
    return isWrite ? "uncertain" : "transient"
  }
  return "unknown"
}

const USER_MESSAGES: Record<InstagramErrorCategory, string> = {
  expired_connection:
    "Your Instagram connection has expired. Reconnect your account to keep replies flowing.",
  missing_permission:
    "ManyChat <> Composio doesn't have permission to do this on your Instagram account. Reconnect your account or contact the application administrator.",
  window_closed:
    "Instagram only allows replies within 24 hours of the person's last message. This conversation is outside that window.",
  private_reply_not_allowed:
    "Instagram didn't allow a private reply to this comment. It may be older than 7 days or already have a private reply.",
  recipient_unavailable: "This person can't receive messages right now.",
  invalid_request: "Instagram rejected this message. Check the text and try again.",
  not_found: "This post, comment or conversation no longer exists on Instagram.",
  rate_limited:
    "Instagram is temporarily limiting requests. ManyChat <> Composio will try again when possible.",
  transient: "Instagram didn't respond. ManyChat <> Composio will try again shortly.",
  uncertain:
    "We couldn't confirm whether Instagram received this message. Check the conversation before sending it again.",
  unsupported: "This isn't supported for your Instagram account.",
  unknown: "Something went wrong while talking to Instagram.",
}

export function describeInstagramError(category: InstagramErrorCategory): string {
  return USER_MESSAGES[category]
}

export function toInstagramError(error: unknown, isWrite: boolean): InstagramError {
  if (error instanceof InstagramError) return error
  const message = error instanceof Error ? error.message : String(error)
  const status = readStatus(error)
  const noResponse = status === null && looksLikeNetworkFailure(error)
  return new InstagramError({
    category: classifyInstagramFailure({ message, httpStatus: status, isWrite, noResponse }),
    message,
    httpStatus: status,
    ...parseCodes(message),
    cause: error,
  })
}

function parseCodes(message: string) {
  const { code, subcode } = parseProviderCodes(message)
  return { providerCode: code, providerSubcode: subcode }
}

function readStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null
  const candidate = error as { statusCode?: unknown; status?: unknown }
  if (typeof candidate.statusCode === "number") return candidate.statusCode
  if (typeof candidate.status === "number") return candidate.status
  return null
}

function looksLikeNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const text = `${error.name} ${error.message}`.toLowerCase()
  return (
    text.includes("timeout") ||
    text.includes("timed out") ||
    text.includes("aborterror") ||
    text.includes("fetch failed") ||
    text.includes("econnreset") ||
    text.includes("socket hang up") ||
    text.includes("network")
  )
}

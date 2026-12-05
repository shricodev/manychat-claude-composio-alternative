const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi
const BARE_DOMAIN_PATTERN =
  /\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|app|dev|ly|me|shop|store|link|xyz|info|biz|ai|gg|to)\b(?:\/[^\s<>"')\]]*)?/gi

export function extractUrls(text: string): string[] {
  const found = new Set<string>()
  const covered: Array<[number, number]> = []
  for (const match of text.matchAll(URL_PATTERN)) {
    found.add(trimTrailingPunctuation(match[0]))
    covered.push([match.index, match.index + match[0].length])
  }
  for (const match of text.matchAll(BARE_DOMAIN_PATTERN)) {
    // A bare domain inside a full URL is that same URL, not a second link.
    const insideUrl = covered.some(([start, end]) => match.index >= start && match.index < end)
    if (!insideUrl) found.add(trimTrailingPunctuation(match[0]))
  }
  return [...found]
}

function trimTrailingPunctuation(url: string): string {
  return url.replace(/[.,!?;:]+$/, "")
}

export function normalizeUrl(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "")
}

export interface LinkPolicyResult {
  text: string
  /** Links that were in the text but are not approved resources. */
  removed: string[]
}

/**
 * Removes every link that is not an approved resource URL. Generated text is never trusted to
 * carry a link: the only way a URL reaches a customer is by the application appending it.
 */
export function stripUnapprovedLinks(text: string, approvedUrls: string[]): LinkPolicyResult {
  const approved = new Set(approvedUrls.map(normalizeUrl))
  const removed: string[] = []
  let cleaned = text
  for (const url of extractUrls(text)) {
    if (approved.has(normalizeUrl(url))) continue
    removed.push(url)
    cleaned = cleaned.split(url).join("")
  }
  if (removed.length > 0) {
    cleaned = cleaned
      .replace(/[ \t]+([.,!?])/g, "$1")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s*:\s*$/, ".")
      .trim()
  }
  return { text: cleaned, removed }
}

export function appendResourceLink(text: string, url: string): string {
  const alreadyThere = extractUrls(text).some((found) => normalizeUrl(found) === normalizeUrl(url))
  if (alreadyThere) return text
  const base = text.trim()
  return base.length > 0 ? `${base}\n${url}` : url
}

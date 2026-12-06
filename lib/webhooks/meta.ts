import { createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"

export const MAX_WEBHOOK_BYTES = 256 * 1024

/**
 * Meta signs the exact request bytes with the app secret (`X-Hub-Signature-256: sha256=<hex>`).
 * The comparison is constant-time and the body must be the raw text, not re-serialized JSON.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false
  const received = Buffer.from(header.slice("sha256=".length), "hex")
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest()
  return received.length === expected.length && timingSafeEqual(received, expected)
}

export function verifyTokenMatches(received: string | null, expected: string): boolean {
  if (!received) return false
  const a = Buffer.from(received)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const payloadSchema = z.object({
  object: z.string(),
  entry: z.array(z.object({ id: z.union([z.string(), z.number()]).transform(String) })).max(100),
})

/**
 * The Instagram accounts a delivery is about. Nothing else in the payload is trusted or stored:
 * a delivery only tells us which account to sync, and the sync reads through Composio.
 */
export function instagramAccountIds(rawBody: string): string[] {
  let json: unknown
  try {
    json = JSON.parse(rawBody)
  } catch {
    return []
  }
  const parsed = payloadSchema.safeParse(json)
  if (!parsed.success || parsed.data.object !== "instagram") return []
  return [...new Set(parsed.data.entry.map((entry) => entry.id))]
}

import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { demoSessionSecret } from "@/lib/config/env"

export const DEMO_COOKIE = "mc_demo_session"
export const DEMO_COOKIE_MAX_AGE = 60 * 60 * 24 * 7

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function sign(userId: string): string {
  return createHmac("sha256", demoSessionSecret()).update(userId).digest("base64url")
}

export function createDemoToken(userId: string): string {
  return `${userId}.${sign(userId)}`
}

/** Returns the demo user id when the cookie carries a signature this server issued. */
export function verifyDemoToken(token: string | undefined): string | null {
  if (!token) return null
  const separator = token.indexOf(".")
  if (separator < 0) return null
  const userId = token.slice(0, separator)
  if (!UUID.test(userId)) return null
  const given = Buffer.from(token.slice(separator + 1))
  const expected = Buffer.from(sign(userId))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  return userId
}

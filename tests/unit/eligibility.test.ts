import { describe, expect, it } from "vitest"
import { dmWindow, privateReplyEligibility } from "@/lib/instagram/eligibility"

const now = new Date("2026-03-10T12:00:00Z")
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000)

describe("dmWindow", () => {
  it("is closed when the person has never written", () => {
    expect(dmWindow(null, now)).toEqual({ open: false, expiresAt: null })
  })

  it("is open within 24 hours of the last inbound message", () => {
    expect(dmWindow(hoursAgo(1), now).open).toBe(true)
    expect(dmWindow(hoursAgo(23), now).open).toBe(true)
  })

  it("closes at 24 hours, with a small safety margin before the deadline", () => {
    expect(dmWindow(hoursAgo(24), now).open).toBe(false)
    expect(dmWindow(hoursAgo(25), now).open).toBe(false)
    expect(dmWindow(new Date(now.getTime() - (24 * 60 - 2) * 60 * 1000), now).open).toBe(false)
  })
})

describe("privateReplyEligibility", () => {
  const base = { publishedAt: hoursAgo(2), privateReplyStatus: "none" as const, isOwn: false }

  it("allows a first private reply to a recent comment", () => {
    expect(privateReplyEligibility(base, now)).toMatchObject({ eligible: true, blockedBy: null })
  })

  it("blocks comments older than seven days", () => {
    const result = privateReplyEligibility({ ...base, publishedAt: hoursAgo(7 * 24 + 1) }, now)
    expect(result).toMatchObject({ eligible: false, blockedBy: "too_old" })
  })

  it("allows only one attempt per comment, whatever its result", () => {
    for (const status of ["claimed", "sent", "failed", "uncertain"] as const) {
      expect(privateReplyEligibility({ ...base, privateReplyStatus: status }, now).blockedBy).toBe("already_attempted")
    }
  })

  it("never targets the account's own comments", () => {
    expect(privateReplyEligibility({ ...base, isOwn: true }, now).blockedBy).toBe("own_comment")
  })
})

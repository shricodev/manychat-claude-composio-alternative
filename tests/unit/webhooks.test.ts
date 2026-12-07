import { createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"
import { instagramAccountIds, verifyMetaSignature, verifyTokenMatches } from "@/lib/webhooks/meta"

const secret = "app-secret"
const body = JSON.stringify({ object: "instagram", entry: [{ id: "17840000000000001", time: 1, changes: [] }] })
const sign = (text: string, key = secret) => `sha256=${createHmac("sha256", key).update(text).digest("hex")}`

describe("Meta webhook verification", () => {
  it("accepts a body signed with the app secret", () => {
    expect(verifyMetaSignature(body, sign(body), secret)).toBe(true)
  })

  it("rejects a missing, malformed, wrong-key or tampered signature", () => {
    expect(verifyMetaSignature(body, null, secret)).toBe(false)
    expect(verifyMetaSignature(body, "sha256=nothex", secret)).toBe(false)
    expect(verifyMetaSignature(body, sign(body, "other-secret"), secret)).toBe(false)
    expect(verifyMetaSignature(`${body} `, sign(body), secret)).toBe(false)
  })

  it("compares the subscription token exactly", () => {
    expect(verifyTokenMatches("token", "token")).toBe(true)
    expect(verifyTokenMatches("token2", "token")).toBe(false)
    expect(verifyTokenMatches(null, "token")).toBe(false)
  })

  it("only reads which Instagram accounts a delivery is about", () => {
    expect(instagramAccountIds(body)).toEqual(["17840000000000001"])
    expect(instagramAccountIds(JSON.stringify({ object: "page", entry: [{ id: "1" }] }))).toEqual([])
    expect(instagramAccountIds("not json")).toEqual([])
  })
})

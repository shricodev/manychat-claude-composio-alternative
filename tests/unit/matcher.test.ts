import { describe, expect, it } from "vitest"
import {
  exclusionFor,
  findCandidates,
  matchesKeywords,
  type Interaction,
  type MatchableAutomation,
} from "@/lib/automations/matcher"
import type { AutomationDefinition } from "@/lib/automations/schema"

const ACTIVATED = new Date("2026-01-10T00:00:00Z")

function definition(overrides: Partial<AutomationDefinition> = {}): AutomationDefinition {
  return {
    trigger: "comment",
    mediaScope: { type: "all" },
    keywords: null,
    intent: "People asking for the template",
    exclude: null,
    actions: [{ type: "public_comment_reply", instructions: "", requiresPrivateReply: false, fallbackIfPrivateReplyFails: null }],
    resourceIds: [],
    useKnowledge: true,
    replyInstructions: "",
    whenUnsure: "review",
    ...overrides,
  }
}

function automation(id: string, overrides: Partial<MatchableAutomation> = {}): MatchableAutomation {
  return {
    id,
    name: id,
    definition: definition(),
    mode: "auto",
    priority: 0,
    status: "active",
    activatedAt: ACTIVATED,
    version: 1,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  }
}

const comment: Interaction = {
  kind: "comment",
  text: "Can you send me the link?",
  occurredAt: new Date("2026-01-11T00:00:00Z"),
  mediaId: "media-1",
}

describe("matchesKeywords", () => {
  it("treats exact as the whole message, ignoring case and punctuation", () => {
    const rule = { terms: ["LINK"], match: "exact" as const }
    expect(matchesKeywords(rule, "link")).toBe(true)
    expect(matchesKeywords(rule, "  Link!! ")).toBe(true)
    expect(matchesKeywords(rule, "send me the link")).toBe(false)
  })

  it("matches contains on whole words only", () => {
    const rule = { terms: ["link"], match: "contains" as const }
    expect(matchesKeywords(rule, "send me the link please")).toBe(true)
    expect(matchesKeywords(rule, "I was blinking")).toBe(false)
    expect(matchesKeywords(rule, "LinkedIn is great")).toBe(false)
  })

  it("supports phrases and non-latin text", () => {
    expect(matchesKeywords({ terms: ["free template"], match: "contains" }, "Is the FREE   template still up?")).toBe(true)
    expect(matchesKeywords({ terms: ["ссылка"], match: "exact" }, "Ссылка")).toBe(true)
  })
})

describe("exclusionFor", () => {
  it("excludes automations that are not active", () => {
    expect(exclusionFor(automation("a", { status: "paused" }), comment)).toBe("not_active")
    expect(exclusionFor(automation("a", { status: "draft" }), comment)).toBe("not_active")
  })

  it("excludes the wrong trigger", () => {
    const dm = automation("a", { definition: definition({ trigger: "dm", actions: [{ type: "dm_reply", instructions: "" }] }) })
    expect(exclusionFor(dm, comment)).toBe("wrong_trigger")
  })

  it("never matches interactions from before activation", () => {
    const old = { ...comment, occurredAt: new Date("2026-01-09T23:59:59Z") }
    expect(exclusionFor(automation("a"), old)).toBe("before_activation")
    expect(exclusionFor(automation("a", { activatedAt: null }), comment)).toBe("before_activation")
    expect(exclusionFor(automation("a"), comment)).toBeNull()
  })

  it("respects post-specific targeting", () => {
    const scoped = automation("a", { definition: definition({ mediaScope: { type: "selected", mediaIds: ["media-2"] } }) })
    expect(exclusionFor(scoped, comment)).toBe("different_post")
    expect(exclusionFor(scoped, { ...comment, mediaId: "media-2" })).toBeNull()
  })

  it("treats a configured keyword as a hard requirement", () => {
    const keyword = automation("a", { definition: definition({ keywords: { terms: ["TEMPLATE"], match: "exact" } }) })
    expect(exclusionFor(keyword, comment)).toBe("keyword_not_matched")
    expect(exclusionFor(keyword, { ...comment, text: "template" })).toBeNull()
  })
})

describe("findCandidates", () => {
  it("puts handoff rules first, then post-specific, then priority", () => {
    const general = automation("general", { priority: 5 })
    const specific = automation("specific", {
      definition: definition({ mediaScope: { type: "selected", mediaIds: ["media-1"] } }),
    })
    const handoff = automation("handoff", {
      definition: definition({ actions: [{ type: "handoff", note: "Complaints" }] }),
    })
    const lowPriority = automation("low", { priority: 1 })
    const ordered = findCandidates([general, lowPriority, specific, handoff], comment).map((a) => a.id)
    expect(ordered).toEqual(["handoff", "specific", "general", "low"])
  })

  it("prefers keyword rules, then the oldest automation, on a tie", () => {
    const newer = automation("newer", { createdAt: new Date("2026-01-05T00:00:00Z") })
    const older = automation("older")
    const keyword = automation("keyword", {
      definition: definition({ keywords: { terms: ["link"], match: "contains" } }),
      createdAt: new Date("2026-01-06T00:00:00Z"),
    })
    expect(findCandidates([newer, older, keyword], comment).map((a) => a.id)).toEqual(["keyword", "older", "newer"])
  })

  it("returns nothing when no automation applies", () => {
    expect(findCandidates([automation("a", { status: "paused" })], comment)).toEqual([])
  })
})

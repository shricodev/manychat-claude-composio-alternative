import { describe, expect, it } from "vitest"
import type { Decision } from "@/lib/ai/schemas/decision"
import type { MatchableAutomation } from "@/lib/automations/matcher"
import type { AutomationDefinition } from "@/lib/automations/schema"
import {
  AUTOMATION_DISCLOSURE,
  textProblem,
  validateDecision,
  type ValidationContext,
} from "@/lib/automations/validator"
import { defaultWorkspaceSettings } from "@/lib/workspace/settings"

const TEMPLATE = { id: "res-template", name: "Free template", url: "https://shop.example.com/template" }
const PRICING = { id: "res-pricing", name: "Pricing", url: "https://shop.example.com/pricing" }

const commentToDm: AutomationDefinition = {
  trigger: "comment",
  mediaScope: { type: "all" },
  keywords: null,
  intent: "People asking for the free template",
  exclude: "Compliments",
  actions: [
    { type: "private_comment_reply", instructions: "Send the template", resourceId: TEMPLATE.id },
    {
      type: "public_comment_reply",
      instructions: "Say it was sent",
      requiresPrivateReply: true,
      fallbackIfPrivateReplyFails: "Couldn't message you. Send us a DM and we'll share it!",
    },
  ],
  resourceIds: [TEMPLATE.id],
  useKnowledge: false,
  replyInstructions: "",
  whenUnsure: "review",
}

function automation(overrides: Partial<MatchableAutomation> = {}): MatchableAutomation {
  return {
    id: "auto-1",
    name: "Deliver template",
    definition: commentToDm,
    mode: "auto",
    priority: 0,
    status: "active",
    activatedAt: new Date("2026-01-01T00:00:00Z"),
    version: 1,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  }
}

function decision(overrides: Partial<Decision> = {}): Decision {
  return {
    intent: "template_request",
    category: "resource_request",
    matchedAutomationId: "auto-1",
    outcome: "execute",
    actions: [
      { type: "private_comment_reply", text: "Hey! Here's the template you asked for.", resourceId: TEMPLATE.id },
      { type: "public_comment_reply", text: "Just sent it your way!", resourceId: null },
    ],
    summary: "Asked for the template.",
    ...overrides,
  }
}

function context(overrides: Partial<ValidationContext> = {}): ValidationContext {
  return {
    decision: decision(),
    candidates: [automation()],
    resources: [TEMPLATE, PRICING],
    settings: defaultWorkspaceSettings,
    privateReplies: "available",
    disclose: false,
    ...overrides,
  }
}

describe("validateDecision", () => {
  it("plans a private reply with the approved link and a dependent public confirmation", () => {
    const result = validateDecision(context())
    expect(result.outcome).toBe("execute")
    expect(result.actions.map((a) => a.type)).toEqual(["private_comment_reply", "public_comment_reply"])
    expect(result.actions[0].text).toBe("Hey! Here's the template you asked for.\nhttps://shop.example.com/template")
    expect(result.actions[1]).toMatchObject({
      dependsOn: "private_comment_reply",
      fallbackText: "Couldn't message you. Send us a DM and we'll share it!",
      requiresApproval: false,
    })
  })

  it("ignores an automation id that is not among the candidates", () => {
    const result = validateDecision(context({ decision: decision({ matchedAutomationId: "someone-elses" }) }))
    expect(result.outcome).toBe("ignore")
    expect(result.actions).toEqual([])
  })

  it("always escalates complaints, refunds and requests for a person", () => {
    for (const category of ["complaint", "refund_request", "human_request", "sensitive", "legal"] as const) {
      const result = validateDecision(context({ decision: decision({ category }) }))
      expect(result.outcome).toBe("escalate")
      expect(result.actions).toEqual([])
    }
  })

  it("sends nothing for messages that try to instruct the assistant", () => {
    const result = validateDecision(context({ decision: decision({ category: "suspicious" }) }))
    expect(result.outcome).toBe("ignore")
    expect(result.actions).toEqual([])
  })

  it("drops action types the automation does not allow", () => {
    const result = validateDecision(
      context({
        decision: decision({
          actions: [{ type: "dm_reply", text: "Hello there", resourceId: null }],
        }),
      })
    )
    expect(result.actions).toEqual([])
    expect(result.outcome).toBe("ignore")
  })

  it("uses the configured resource, not the one the model picked", () => {
    const result = validateDecision(
      context({
        decision: decision({
          actions: [{ type: "private_comment_reply", text: "Here it is.", resourceId: PRICING.id }],
        }),
      })
    )
    expect(result.actions[0].resourceId).toBe(TEMPLATE.id)
    expect(result.actions[0].text).toContain(TEMPLATE.url)
    expect(result.actions[0].text).not.toContain(PRICING.url)
  })

  it("refuses a resource the automation is not approved to share", () => {
    const dm: AutomationDefinition = {
      ...commentToDm,
      trigger: "dm",
      actions: [{ type: "dm_reply", instructions: "Answer questions" }],
      resourceIds: [TEMPLATE.id],
    }
    const result = validateDecision(
      context({
        candidates: [automation({ definition: dm })],
        decision: decision({
          actions: [{ type: "dm_reply", text: "Our pricing is here.", resourceId: PRICING.id }],
        }),
      })
    )
    expect(result.outcome).toBe("review")
    expect(result.actions[0].resourceId).toBeNull()
    expect(result.actions[0].text).not.toContain("http")
  })

  it("strips invented links and sends the reply for review", () => {
    const result = validateDecision(
      context({
        decision: decision({
          actions: [
            { type: "private_comment_reply", text: "Get it at https://phish.example.net/x", resourceId: null },
          ],
        }),
      })
    )
    expect(result.outcome).toBe("review")
    expect(result.actions[0].text).not.toContain("phish.example.net")
    expect(result.actions[0].text).toContain(TEMPLATE.url)
    expect(result.actions.every((a) => a.requiresApproval)).toBe(true)
  })

  it("never lets a public reply carry a link", () => {
    const result = validateDecision(
      context({
        decision: decision({
          actions: [
            { type: "private_comment_reply", text: "Here you go.", resourceId: null },
            { type: "public_comment_reply", text: `Sent! ${TEMPLATE.url}`, resourceId: TEMPLATE.id },
          ],
        }),
      })
    )
    const publicReply = result.actions.find((a) => a.type === "public_comment_reply")
    expect(publicReply?.text).toBe("Sent!")
    expect(publicReply?.resourceId).toBeNull()
  })

  it("drops a public confirmation when no private reply is planned", () => {
    const result = validateDecision(
      context({
        decision: decision({
          actions: [{ type: "public_comment_reply", text: "Just sent it your way!", resourceId: null }],
        }),
      })
    )
    expect(result.actions).toEqual([])
  })

  it("requires approval for everything in review mode", () => {
    const result = validateDecision(context({ candidates: [automation({ mode: "review" })] }))
    expect(result.outcome).toBe("review")
    expect(result.actions.every((a) => a.requiresApproval)).toBe(true)
  })

  it("keeps comment-to-DM in review until a private reply has been confirmed for the account", () => {
    const result = validateDecision(context({ privateReplies: "unverified" }))
    expect(result.outcome).toBe("review")
    expect(result.actions.every((a) => a.requiresApproval)).toBe(true)
  })

  it("honours the workspace switches for automatic sending", () => {
    const result = validateDecision(
      context({ settings: { ...defaultWorkspaceSettings, commentToDm: false } })
    )
    expect(result.outcome).toBe("review")
  })

  it("escalates when a handoff automation matched", () => {
    const handoff = automation({
      definition: { ...commentToDm, actions: [{ type: "handoff", note: "Needs a person" }], resourceIds: [] },
    })
    const result = validateDecision(
      context({ candidates: [handoff], decision: decision({ category: "question", actions: [] }) })
    )
    expect(result.outcome).toBe("escalate")
  })

  it("stays quiet when unsure if the automation says so", () => {
    const quiet = automation({ definition: { ...commentToDm, whenUnsure: "ignore" } })
    const result = validateDecision(
      context({ candidates: [quiet], decision: decision({ outcome: "review" }) })
    )
    expect(result.outcome).toBe("ignore")
    expect(result.actions).toEqual([])
  })

  it("adds the automation disclosure to private replies when enabled", () => {
    const result = validateDecision(context({ disclose: true }))
    expect(result.actions[0].text.endsWith(AUTOMATION_DISCLOSURE)).toBe(true)
  })
})

describe("textProblem", () => {
  it("enforces Instagram's comment reply rules", () => {
    expect(textProblem("public_comment_reply", "a".repeat(301))).toMatch(/300/)
    expect(textProblem("public_comment_reply", "THIS IS ALL CAPS")).toMatch(/capital/)
    expect(textProblem("public_comment_reply", "#a #b #c #d #e")).toMatch(/hashtags/)
    expect(textProblem("public_comment_reply", "Thanks so much!")).toBeNull()
  })

  it("enforces the DM byte limit", () => {
    expect(textProblem("dm_reply", "é".repeat(501))).toMatch(/1000 bytes/)
    expect(textProblem("dm_reply", "Hello")).toBeNull()
    expect(textProblem("dm_reply", "   ")).toMatch(/empty/)
  })
})

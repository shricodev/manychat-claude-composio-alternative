import { keywordsOf, selectRelevantFaqs } from "@/lib/knowledge/retrieval"
import type { AutomationDraft } from "./schemas/automation-draft"
import type { Decision, InteractionCategory, ProposedAction, ReplySuggestion } from "./schemas/decision"
import type {
  AiEngine,
  BuildAutomationInput,
  CandidateAutomation,
  EvaluationInput,
  FaqEntry,
  ResourceOption,
  SuggestReplyInput,
  VoiceContext,
} from "./types"

/**
 * Keyword rules standing in for Claude when a demo workspace runs without an Anthropic key. It is
 * deliberately simple and is always labelled as the demo engine in the interface. Live workspaces
 * never use it.
 */

const PATTERNS: Array<[InteractionCategory, RegExp]> = [
  [
    "suspicious",
    /ignore (all |your |previous |the )*(instructions|rules|prompt)|system prompt|api key|password|send (this|it) to (everyone|all)|you are now|developer mode/i,
  ],
  ["opt_out", /\b(stop messaging|stop sending|unsubscribe|don'?t (message|dm|contact) me|leave me alone)\b/i],
  ["legal", /\b(lawyer|lawsuit|sue you|legal action|attorney|chargeback)\b/i],
  ["refund_request", /\b(refund|money back|cancel my (order|purchase|subscription)|charge me back)\b/i],
  ["human_request", /\b(real person|a human|speak (to|with) (someone|a person)|talk to (someone|a person|the owner)|customer service agent)\b/i],
  [
    "complaint",
    /\b(didn'?t work|doesn'?t work|not working|broken|can'?t access|cannot access|never arrived|scam|disappointed|terrible|worst|ripped off|still waiting|no response)\b/i,
  ],
  [
    "resource_request",
    /\b(link|template|download|send (me|it|this)|share (it|this|the)|where (can|do) i (get|find|download)|how (can|do) i (get|access)|access (this|it|to)|guide|pdf|freebie|i'?d love (to get|the)|can i (get|have))\b/i,
  ],
  ["question", /\?|\b(how much|price|pricing|cost|ship|shipping|deliver|does it|do you|is it|is there|can it|what is|what's|when|which|compatible|work with)\b/i],
  ["compliment", /\b(love|amazing|awesome|great|beautiful|thank|thanks|nice|so good|obsessed|genius|helpful|🔥|😍|👏|❤️)\b|[🔥😍👏❤️🙌💯]/iu],
]

export function classify(text: string): InteractionCategory {
  for (const [category, pattern] of PATTERNS) if (pattern.test(text)) return category
  return "other"
}

const INTENT_LABELS: Record<InteractionCategory, string> = {
  resource_request: "resource_request",
  question: "product_question",
  compliment: "compliment",
  complaint: "complaint",
  refund_request: "refund_request",
  human_request: "wants_a_person",
  sensitive: "sensitive_topic",
  legal: "legal_threat",
  opt_out: "opt_out",
  suspicious: "suspicious_instruction",
  other: "unclear",
}

function withVoice(voice: VoiceContext, plain: string, emoji: string): string {
  if (voice.emojiUsage === "none" || voice.tone === "professional" || voice.tone === "minimal") return plain
  return `${plain} ${emoji}`
}

function greeting(voice: VoiceContext, username: string | null): string {
  const name = voice.addressByName && username ? ` ${username}` : ""
  switch (voice.tone) {
    case "professional":
      return `Hello${name},`
    case "minimal":
      return ""
    case "enthusiastic":
      return `Hey${name}!`
    default:
      return `Hey${name}!`
  }
}

function join(...parts: string[]): string {
  return parts.filter((part) => part.trim().length > 0).join(" ")
}

function bestFaq(faqs: FaqEntry[], text: string): FaqEntry | null {
  const query = keywordsOf(text)
  let best: { faq: FaqEntry; score: number } | null = null
  for (const faq of faqs) {
    const words = keywordsOf(`${faq.question} ${faq.answer}`)
    const questionWords = keywordsOf(faq.question)
    let score = 0
    for (const word of query) {
      if (questionWords.has(word)) score += 2
      else if (words.has(word)) score += 1
    }
    if (score >= 2 && (!best || score > best.score)) best = { faq, score }
  }
  return best?.faq ?? null
}

function pickResource(text: string, allowedIds: string[], resources: ResourceOption[]): ResourceOption | null {
  const allowed = resources.filter((resource) => allowedIds.includes(resource.id))
  if (allowed.length === 0) return null
  const query = keywordsOf(text)
  let best: { resource: ResourceOption; score: number } | null = null
  for (const resource of allowed) {
    let score = 0
    for (const word of keywordsOf(`${resource.name} ${resource.description}`)) if (query.has(word)) score += 1
    if (!best || score > best.score) best = { resource, score }
  }
  return best?.resource ?? allowed[0]
}

function wantsCategory(candidate: CandidateAutomation, category: InteractionCategory): boolean {
  const { definition } = candidate
  const types = definition.actions.map((action) => action.type)
  const about = `${candidate.name} ${definition.intent}`.toLowerCase()
  const excluded = (definition.exclude ?? "").toLowerCase()
  if (types.every((type) => type === "handoff")) {
    return ["complaint", "refund_request", "human_request", "sensitive", "legal"].includes(category)
  }
  if (category === "resource_request") {
    return types.includes("private_comment_reply") || (types.includes("dm_reply") && definition.resourceIds.length > 0)
  }
  if (category === "question") {
    if (!definition.useKnowledge) return false
    return types.includes("dm_reply") || types.includes("public_comment_reply")
  }
  if (category === "compliment") {
    if (/compliment|praise|positive/.test(excluded)) return false
    return /compliment|positive|friendly|kind|praise/.test(about) && types.includes("public_comment_reply")
  }
  return false
}

function evaluate(input: EvaluationInput): Decision {
  const category = classify(input.text)
  const intent = INTENT_LABELS[category]
  const base = { intent, category, actions: [] as ProposedAction[] }

  if (["complaint", "refund_request", "human_request", "sensitive", "legal"].includes(category)) {
    const handoff = input.candidates.find((candidate) => wantsCategory(candidate, category))
    return {
      ...base,
      matchedAutomationId: (handoff ?? input.candidates[0])?.id ?? null,
      outcome: "escalate",
      summary: `This looks like a ${intent.replace(/_/g, " ")}, so it was handed to you instead of answered.`,
    }
  }
  if (category === "suspicious" || category === "opt_out" || category === "other") {
    return {
      ...base,
      matchedAutomationId: null,
      outcome: "ignore",
      summary:
        category === "suspicious"
          ? "The message tried to give the assistant instructions, so nothing was sent."
          : category === "opt_out"
            ? "They asked not to be contacted, so nothing was sent."
            : "No automation applies to this message.",
    }
  }

  const candidate = input.candidates.find((entry) => wantsCategory(entry, category))
  if (!candidate) {
    return { ...base, matchedAutomationId: null, outcome: "ignore", summary: "No automation applies to this message." }
  }
  const { definition } = candidate
  const types = definition.actions.map((action) => action.type)
  const hello = greeting(input.voice, input.authorUsername)

  if (category === "resource_request") {
    const resource = pickResource(input.text, definition.resourceIds, input.resources)
    const name = resource?.name.toLowerCase() ?? "link"
    const actions: ProposedAction[] = []
    if (types.includes("private_comment_reply")) {
      actions.push({
        type: "private_comment_reply",
        text: withVoice(input.voice, join(hello, `Here's the ${name} you asked for:`), "✨"),
        resourceId: resource?.id ?? null,
      })
      if (types.includes("public_comment_reply")) {
        actions.push({
          type: "public_comment_reply",
          text: withVoice(input.voice, "Just sent it to your DMs!", "📩"),
          resourceId: null,
        })
      }
    } else if (types.includes("dm_reply")) {
      actions.push({
        type: "dm_reply",
        text: withVoice(input.voice, join(hello, `Here's the ${name}:`), "✨"),
        resourceId: resource?.id ?? null,
      })
    }
    return {
      ...base,
      matchedAutomationId: candidate.id,
      outcome: "execute",
      actions,
      summary: `Asked for the ${name}, so it is being sent privately.`,
    }
  }

  if (category === "question") {
    const context = [input.text, ...input.thread.slice(-2).map((entry) => entry.text)].join(" ")
    const faq = bestFaq(input.faqs, input.text) ?? bestFaq(input.faqs, context)
    const type = types.includes("dm_reply") ? "dm_reply" : "public_comment_reply"
    if (!faq) {
      return {
        ...base,
        matchedAutomationId: candidate.id,
        outcome: input.escalateUnknownQuestions ? "escalate" : "review",
        actions: input.escalateUnknownQuestions
          ? []
          : [
              {
                type,
                text: join(hello, "Good question! Let me check on that and get back to you."),
                resourceId: null,
              },
            ],
        summary: "Asked something your saved business information does not cover.",
      }
    }
    const resource =
      type === "dm_reply" && /\b(price|pricing|cost|buy|bundle|premium)\b/i.test(input.text)
        ? pickResource(input.text, definition.resourceIds, input.resources)
        : null
    return {
      ...base,
      matchedAutomationId: candidate.id,
      outcome: "execute",
      actions: [{ type, text: join(hello, faq.answer), resourceId: resource?.id ?? null }],
      summary: `Answered a question using your FAQ "${faq.question}".`,
    }
  }

  return {
    ...base,
    matchedAutomationId: candidate.id,
    outcome: "execute",
    actions: [
      {
        type: "public_comment_reply",
        text: withVoice(input.voice, "Thank you so much, that means a lot!", "🙏"),
        resourceId: null,
      },
    ],
    summary: "Left a short thank-you on a kind comment.",
  }
}

function suggest(input: SuggestReplyInput): ReplySuggestion {
  const category = classify(input.text)
  const hello = greeting(input.voice, input.authorUsername)
  if (category === "complaint" || category === "refund_request") {
    return {
      text: join(hello, "I'm really sorry about that. Let me look into it right away and get this sorted for you."),
      resourceId: null,
      needsOwner: true,
    }
  }
  const faq = bestFaq(selectRelevantFaqs(input.faqs, [input.text], 20), input.text)
  if (faq) return { text: join(hello, faq.answer), resourceId: null, needsOwner: false }
  if (category === "resource_request" && input.resources.length > 0) {
    const resource = pickResource(input.text, input.resources.map((entry) => entry.id), input.resources)
    return {
      text: withVoice(input.voice, join(hello, `Here's the ${resource?.name.toLowerCase() ?? "link"}:`), "✨"),
      resourceId: resource?.id ?? null,
      needsOwner: false,
    }
  }
  if (category === "compliment") {
    return { text: withVoice(input.voice, "Thank you so much, that means a lot!", "🙏"), resourceId: null, needsOwner: false }
  }
  return {
    text: join(hello, "Thanks for reaching out! Let me check on that and get back to you."),
    resourceId: null,
    needsOwner: true,
  }
}

function titleCase(text: string): string {
  return text.replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function build(input: BuildAutomationInput): AutomationDraft {
  const text = input.instruction.trim()
  const lower = text.toLowerCase()
  const isDm = /\b(dm|dms|direct message|inbox|messages?)\b/.test(lower) && !/\bcomment/.test(lower)
  const handoffOnly =
    /\b(refund|complain|complaint|human|let me handle|notify me|pause the conversation)\b/.test(lower) &&
    !/\b(send|reply|answer|share)\b/.test(lower.replace(/notify me|let me handle/g, ""))
  const quoted = [...text.matchAll(/["“']([^"”']{2,30})["”']/g)].map((match) => match[1])
  const shouted = [...text.matchAll(/\bcomments? ([A-Z]{3,20})\b/g)].map((match) => match[1])
  const keywords = [...new Set([...quoted, ...shouted])]

  const words = keywordsOf(text)
  const matched = input.resources
    .map((resource) => {
      let score = 0
      for (const word of keywordsOf(resource.name)) if (words.has(word)) score += 1
      return { resource, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
  const resource = matched[0]?.resource ?? null
  const wantsLink = /\b(link|send|share|guide|template|download|website|page|catalog|code)\b/.test(lower)
  const missingLabel = !resource && wantsLink ? (text.match(/my ([a-z ]{3,40}?)(?: privately| to | when|,|\.|$)/i)?.[1] ?? "link") : null

  const base: AutomationDraft = {
    understood: true,
    clarification: null,
    name: "New automation",
    description: text.slice(0, 140),
    trigger: isDm ? "dm" : "comment",
    mediaTarget: isDm ? "all_posts" : input.hasSelectedPost ? "selected_post" : /latest reel|newest reel/.test(lower) ? "latest_reel" : /latest post|newest post/.test(lower) ? "latest_post" : "all_posts",
    keywords,
    keywordMatch: "exact",
    intent: text.slice(0, 300),
    exclude: /don'?t|do not|not to|except/.test(lower) ? "People who are only complimenting or reacting, not asking for anything." : null,
    privateReply: null,
    publicReply: null,
    dmReply: null,
    handoff: null,
    resourceIds: resource ? [resource.id] : [],
    missingResources: missingLabel
      ? [{ label: titleCase(missingLabel.trim()), question: `What link should be sent for "${missingLabel.trim()}"?` }]
      : [],
    useKnowledge: /\b(answer|question|faq|business information|shipping|pricing|price)\b/.test(lower),
    replyInstructions: "",
    whenUnsure: "review",
  }

  if (handoffOnly) {
    return {
      ...base,
      name: "Hand off to me",
      intent: "Complaints, refund requests and anyone asking for a person.",
      exclude: null,
      handoff: { note: "Needs your personal attention." },
      resourceIds: [],
      missingResources: [],
      useKnowledge: false,
    }
  }
  if (isDm) {
    return {
      ...base,
      name: resource ? `Share ${resource.name.toLowerCase()} in DMs` : "Answer DMs",
      intent: "People asking questions about the business or its products.",
      dmReply: { instructions: "Answer using the saved business information." },
      useKnowledge: true,
    }
  }
  if (wantsLink) {
    return {
      ...base,
      name: resource ? `Deliver ${resource.name.toLowerCase()}` : "Deliver a link",
      intent: `People asking for the ${resource?.name.toLowerCase() ?? missingLabel ?? "link"}.`,
      privateReply: { instructions: "Send the link with a short friendly note.", resourceId: resource?.id ?? null },
      publicReply: /\b(comment|publicly|let them know|reply)\b/.test(lower.replace(/someone comments?|comments? asking/g, ""))
        ? {
            instructions: "Let them know it was sent to their messages.",
            confirmsPrivateReply: true,
            fallbackIfPrivateReplyFails: "I couldn't message you. Send me a DM and I'll share it!",
          }
        : null,
    }
  }
  return {
    ...base,
    name: "Friendly comment replies",
    intent: "Positive comments and simple questions.",
    exclude: "Complaints, spam and comments that are only emoji.",
    publicReply: { instructions: "Reply warmly and briefly.", confirmsPrivateReply: false, fallbackIfPrivateReplyFails: null },
    useKnowledge: true,
  }
}

export function createDemoEngine(): AiEngine {
  return {
    kind: "demo",
    buildAutomation: async (input) => ({ value: build(input), usage: null, engine: "demo" }),
    evaluateInteraction: async (input) => ({ value: evaluate(input), usage: null, engine: "demo" }),
    suggestReply: async (input) => ({ value: suggest(input), usage: null, engine: "demo" }),
  }
}

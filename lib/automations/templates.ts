import type { AutomationDefinition } from "./schema"

export interface AutomationTemplate {
  key: string
  name: string
  summary: string
  /** Lucide icon name, resolved in the UI. */
  icon: "send" | "message-circle-heart" | "bot" | "tag" | "life-buoy"
  /** What the owner still needs to choose in the editor. */
  asks: string[]
  automationName: string
  description: string
  definition: AutomationDefinition
}

/**
 * Starting points, nothing more: each is an ordinary definition that opens in the same editor and
 * runs on the same engine as an automation described in plain language.
 */
export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    key: "comment-to-dm",
    name: "Comment-to-DM",
    summary: "Send a link privately when someone asks for it in the comments.",
    icon: "send",
    asks: ["Which post or reel", "What people will ask for", "The link to send"],
    automationName: "Deliver my link",
    description: "Sends an approved link privately to people who ask for it in the comments.",
    definition: {
      trigger: "comment",
      mediaScope: { type: "all" },
      keywords: null,
      intent: "People asking for the link, guide, template or resource mentioned in the post.",
      exclude: "People who are only complimenting or reacting without asking for anything.",
      actions: [
        {
          type: "private_comment_reply",
          instructions: "Send the link with a short, friendly note.",
          resourceId: null,
        },
        {
          type: "public_comment_reply",
          instructions: "Let them know it was sent to their messages.",
          requiresPrivateReply: true,
          fallbackIfPrivateReplyFails: "I couldn't message you. Send me a DM and I'll share it!",
        },
      ],
      resourceIds: [],
      useKnowledge: false,
      replyInstructions: "",
      whenUnsure: "review",
    },
  },
  {
    key: "friendly-replies",
    name: "Friendly comment replies",
    summary: "Reply to kind comments and simple questions, not to everything.",
    icon: "message-circle-heart",
    asks: ["Topics to stay away from"],
    automationName: "Friendly comment replies",
    description: "Replies to positive comments and straightforward questions in your voice.",
    definition: {
      trigger: "comment",
      mediaScope: { type: "all" },
      keywords: null,
      intent: "Genuinely positive comments and simple questions that the saved business information answers.",
      exclude: "Emoji-only reactions, people tagging friends, spam, and anything negative or sensitive.",
      actions: [
        {
          type: "public_comment_reply",
          instructions: "Reply warmly and briefly. Vary the wording so replies do not look copied.",
          requiresPrivateReply: false,
          fallbackIfPrivateReplyFails: null,
        },
      ],
      resourceIds: [],
      useKnowledge: true,
      replyInstructions: "",
      whenUnsure: "ignore",
    },
  },
  {
    key: "dm-assistant",
    name: "AI DM assistant",
    summary: "Answer incoming DMs from your business information.",
    icon: "bot",
    asks: ["Links it may share"],
    automationName: "Answer my DMs",
    description: "Answers direct messages using your business details and FAQs, and hands over what it can't answer.",
    definition: {
      trigger: "dm",
      mediaScope: { type: "all" },
      keywords: null,
      intent: "People asking questions about the business, its products, or how to buy.",
      exclude: null,
      actions: [
        {
          type: "dm_reply",
          instructions: "Answer the question using the saved business information and the conversation so far.",
        },
      ],
      resourceIds: [],
      useKnowledge: true,
      replyInstructions: "",
      whenUnsure: "review",
    },
  },
  {
    key: "pricing-inquiries",
    name: "Product and pricing inquiries",
    summary: "Answer pricing questions and share your pricing page.",
    icon: "tag",
    asks: ["Your pricing or product link"],
    automationName: "Pricing questions",
    description: "Answers product and pricing questions in DMs using only approved information.",
    definition: {
      trigger: "dm",
      mediaScope: { type: "all" },
      keywords: null,
      intent: "People asking what something costs, what is included, or how to buy.",
      exclude: null,
      actions: [
        {
          type: "dm_reply",
          instructions:
            "Answer from the saved pricing and product information and share the pricing link when it helps. Never state a price, discount or delivery promise that is not saved.",
        },
      ],
      resourceIds: [],
      useKnowledge: true,
      replyInstructions: "",
      whenUnsure: "review",
    },
  },
  {
    key: "human-handoff",
    name: "Human handoff",
    summary: "Send complaints, refunds and requests for a person to you.",
    icon: "life-buoy",
    asks: [],
    automationName: "Hand off to me",
    description: "Routes complaints, refund requests and anyone asking for a person to your attention queue.",
    definition: {
      trigger: "dm",
      mediaScope: { type: "all" },
      keywords: null,
      intent: "Complaints, refund requests, sensitive situations, and anyone asking to speak to a person.",
      exclude: null,
      actions: [{ type: "handoff", note: "Needs your personal attention." }],
      resourceIds: [],
      useKnowledge: false,
      replyInstructions: "",
      whenUnsure: "review",
    },
  },
]

export function getTemplate(key: string): AutomationTemplate | undefined {
  return AUTOMATION_TEMPLATES.find((template) => template.key === key)
}

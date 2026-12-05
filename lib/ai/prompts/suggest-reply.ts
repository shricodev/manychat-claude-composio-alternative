import type { SuggestReplyInput } from "../types"
import {
  GROUNDING_RULES,
  UNTRUSTED_NOTICE,
  businessBlock,
  escapeForPrompt,
  faqBlock,
  postBlock,
  resourceBlock,
  threadBlock,
  truncate,
  voiceBlock,
} from "./shared"

export const SUGGEST_REPLY_SYSTEM = `You draft a reply for a business owner to an Instagram comment or direct message. The owner will read your draft, edit it if they wish, and send it themselves, so write exactly what should be sent, in their voice, with no preamble or explanation.

${UNTRUSTED_NOTICE}

${GROUNDING_RULES}

If the approved information does not cover what the person is asking, set needsOwner to true and write a short, honest holding reply (for example that the owner will check and get back to them) rather than a guess. For a complaint or refund request, acknowledge it warmly without promising any outcome, and set needsOwner to true.

A reply to a comment is public: keep it under 250 characters. A direct message may be a little longer but should still read like a message, not an email.`

export function buildSuggestReplyPrompt(input: SuggestReplyInput): string {
  const sections = [
    businessBlock(input.business),
    faqBlock(input.faqs),
    resourceBlock(input.resources),
    voiceBlock(input.voice),
    input.ownerHint?.trim() ? `The owner asked for this in the draft: ${truncate(input.ownerHint.trim(), 300)}` : "",
    postBlock(input.post),
    threadBlock(input.thread),
    `<new_message kind="${input.kind === "comment" ? "comment" : "direct message"}"${
      input.authorUsername ? ` from="@${escapeForPrompt(input.authorUsername)}"` : ""
    }>\n${escapeForPrompt(truncate(input.text, 2000))}\n</new_message>`,
  ]
  return sections.filter((section) => section.length > 0).join("\n\n")
}

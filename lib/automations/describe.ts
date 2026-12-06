import type { AutomationDefinition, ExecutionMode } from "./schema"

export interface DescribeLookups {
  /** Resource names by id. */
  resources: Map<string, string>
  /** Short post labels by media id. */
  posts: Map<string, string>
}

export interface AutomationSummary {
  when: string
  condition: string
  exclude: string | null
  then: string[]
  unsure: string
  mode: string
}

export function triggerSummary(definition: AutomationDefinition): string {
  if (definition.trigger === "dm") return "New direct message"
  if (definition.mediaScope.type === "all") return "New comment on any post"
  const count = definition.mediaScope.mediaIds.length
  return count === 1 ? "New comment on one selected post" : `New comment on ${count} selected posts`
}

export const MODE_LABELS: Record<ExecutionMode, string> = {
  review: "Review first",
  auto: "Automatic",
}

export const MODE_DESCRIPTIONS: Record<ExecutionMode, string> = {
  review: "The assistant drafts each reply and waits for you to approve it.",
  auto: "Replies that pass every check are sent without waiting for you.",
}

/** The plain-language reading of a definition that owners review before saving. */
export function summarizeAutomation(
  definition: AutomationDefinition,
  mode: ExecutionMode,
  lookups: DescribeLookups
): AutomationSummary {
  const when =
    definition.trigger === "dm"
      ? "Someone sends you a direct message."
      : definition.mediaScope.type === "all"
        ? "A new comment appears on any of your posts or reels."
        : `A new comment appears on ${definition.mediaScope.mediaIds
            .map((id) => lookups.posts.get(id) ?? "a selected post")
            .join(", ")}.`

  const keyword = definition.keywords
    ? definition.keywords.match === "exact"
      ? `The ${definition.trigger === "dm" ? "message" : "comment"} is exactly ${definition.keywords.terms.map((term) => `"${term}"`).join(" or ")}, and: `
      : `The ${definition.trigger === "dm" ? "message" : "comment"} contains ${definition.keywords.terms.map((term) => `"${term}"`).join(" or ")}, and: `
    : ""
  const condition = `${keyword}${definition.intent}`

  const then = definition.actions.map((action) => {
    if (action.type === "private_comment_reply") {
      const name = action.resourceId ? lookups.resources.get(action.resourceId) : null
      return name
        ? `Send "${name}" to the commenter in a private message, when Instagram permits it.`
        : "Send the commenter a private message, when Instagram permits it."
    }
    if (action.type === "public_comment_reply") {
      if (!action.requiresPrivateReply) return "Publish a public reply to the comment."
      return action.fallbackIfPrivateReplyFails
        ? "Publish a public reply confirming it was sent, only after the private message succeeds. If it fails, publish your fallback reply instead."
        : "Publish a public reply confirming it was sent, only after the private message succeeds."
    }
    if (action.type === "dm_reply") {
      return definition.useKnowledge
        ? "Reply in the conversation using your business information."
        : "Reply in the conversation."
    }
    return "Hand the conversation to you and stop automated replies for it."
  })

  return {
    when,
    condition,
    exclude: definition.exclude,
    then,
    unsure: definition.whenUnsure === "review" ? "Ask you to review." : "Do nothing.",
    mode: MODE_DESCRIPTIONS[mode],
  }
}

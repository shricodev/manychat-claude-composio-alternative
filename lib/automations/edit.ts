import type { AutomationAction, AutomationDefinition, MissingRequirement } from "./schema"
import type { AutomationTemplate } from "./templates"

/** What an automation does, as the single choice owners make in the editor. */
export type Behavior = "private" | "private_public" | "public" | "dm_reply" | "handoff"

export const BEHAVIOR_OPTIONS: Record<"comment" | "dm", Array<{ value: Behavior; label: string; description: string }>> = {
  comment: [
    {
      value: "private_public",
      label: "Send privately, then confirm in the comments",
      description: "Sends a private message to the commenter, then replies publicly once it has been delivered.",
    },
    { value: "private", label: "Send privately only", description: "Sends a private message to the commenter and leaves the comment alone." },
    { value: "public", label: "Reply in the comments", description: "Publishes a public reply under the comment." },
    { value: "handoff", label: "Hand it to me", description: "Puts the comment in your attention queue without replying." },
  ],
  dm: [
    { value: "dm_reply", label: "Reply in the conversation", description: "Answers the message in the same DM conversation." },
    { value: "handoff", label: "Hand it to me", description: "Stops automated replies for the conversation and puts it in your attention queue." },
  ],
}

type ActionOf<T extends AutomationAction["type"]> = Extract<AutomationAction, { type: T }>

function find<T extends AutomationAction["type"]>(definition: AutomationDefinition, type: T): ActionOf<T> | undefined {
  return definition.actions.find((action): action is ActionOf<T> => action.type === type)
}

export function behaviorOf(definition: AutomationDefinition): Behavior {
  const privateReply = find(definition, "private_comment_reply")
  const publicReply = find(definition, "public_comment_reply")
  if (privateReply) return publicReply ? "private_public" : "private"
  if (publicReply) return "public"
  if (find(definition, "dm_reply")) return "dm_reply"
  return "handoff"
}

/** Switches what the automation does, keeping any wording the owner already wrote. */
export function withBehavior(definition: AutomationDefinition, behavior: Behavior): AutomationDefinition {
  const privateReply: ActionOf<"private_comment_reply"> = find(definition, "private_comment_reply") ?? {
    type: "private_comment_reply",
    instructions: "",
    resourceId: null,
  }
  const publicReply = find(definition, "public_comment_reply")
  const handoff: ActionOf<"handoff"> = find(definition, "handoff") ?? { type: "handoff", note: "Needs your personal attention." }
  const dmReply: ActionOf<"dm_reply"> = find(definition, "dm_reply") ?? { type: "dm_reply", instructions: "" }

  let actions: AutomationAction[]
  if (behavior === "private_public") {
    actions = [
      privateReply,
      {
        type: "public_comment_reply",
        instructions: publicReply?.instructions ?? "Let them know it was sent to their messages.",
        requiresPrivateReply: true,
        fallbackIfPrivateReplyFails: publicReply?.fallbackIfPrivateReplyFails ?? null,
      },
    ]
  } else if (behavior === "private") {
    actions = [privateReply]
  } else if (behavior === "public") {
    actions = [
      {
        type: "public_comment_reply",
        instructions: publicReply?.instructions ?? "",
        requiresPrivateReply: false,
        fallbackIfPrivateReplyFails: null,
      },
    ]
  } else if (behavior === "dm_reply") {
    actions = [dmReply]
  } else {
    actions = [handoff]
  }
  return { ...definition, actions }
}

export function updateAction<T extends AutomationAction["type"]>(
  definition: AutomationDefinition,
  type: T,
  patch: Partial<ActionOf<T>>
): AutomationDefinition {
  return {
    ...definition,
    actions: definition.actions.map((action) => (action.type === type ? ({ ...action, ...patch } as AutomationAction) : action)),
  }
}

/** Sets the link the private reply delivers, keeping it in the automation's approved list. */
export function withDeliveredResource(definition: AutomationDefinition, resourceId: string | null): AutomationDefinition {
  const resourceIds =
    resourceId && !definition.resourceIds.includes(resourceId) ? [...definition.resourceIds, resourceId] : definition.resourceIds
  return updateAction({ ...definition, resourceIds }, "private_comment_reply", { resourceId })
}

export function withResourceToggled(definition: AutomationDefinition, resourceId: string, on: boolean): AutomationDefinition {
  if (on) {
    return definition.resourceIds.includes(resourceId)
      ? definition
      : { ...definition, resourceIds: [...definition.resourceIds, resourceId] }
  }
  const next = { ...definition, resourceIds: definition.resourceIds.filter((id) => id !== resourceId) }
  // A delivered link that is no longer approved cannot stay on the private reply.
  return find(next, "private_comment_reply")?.resourceId === resourceId
    ? updateAction(next, "private_comment_reply", { resourceId: null })
    : next
}

/** What a template still needs from the owner before it can be saved. */
export function templateRequirements(template: AutomationTemplate): MissingRequirement[] {
  if (template.key === "comment-to-dm") {
    return [{ kind: "resource", key: "resource:0", label: "The link to send", question: "Which link should people receive when they ask?" }]
  }
  if (template.key === "pricing-inquiries") {
    return [{ kind: "resource", key: "resource:0", label: "Pricing page", question: "Which link has your pricing or product details?" }]
  }
  return []
}

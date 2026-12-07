import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import type { Database } from "@/db"
import {
  activity,
  automations,
  comments,
  contacts,
  conversations,
  executionActions,
  executions,
  incomingEvents,
  instagramConnections,
  media,
  messages,
  resources,
  users,
  workspaces,
} from "@/db/schema"
import type { ConnectionRow } from "@/db/types"
import type { Decision } from "@/lib/ai/schemas/decision"
import type { AiEngine, EvaluationInput } from "@/lib/ai/types"
import type { EngineDeps } from "@/lib/automations/deps"
import type { AutomationDefinition, ExecutionMode } from "@/lib/automations/schema"
import { allCapabilitiesAvailable, type Capabilities } from "@/lib/instagram/capabilities"
import type { InstagramGateway } from "@/lib/instagram/types"
import { createTestDb } from "./db"

export interface GatewayCall {
  method: "replyToComment" | "sendDirectMessage" | "sendPrivateCommentReply"
  target: string
  text: string
}

/** Records every write and can be told to fail the next call of a given kind. */
export class FakeGateway implements InstagramGateway {
  readonly kind = "composio" as const
  calls: GatewayCall[] = []
  failures = new Map<GatewayCall["method"], unknown[]>()
  threadReplies: Array<{ id: string; text: string; username: string; timestamp: Date }> = []

  failNext(method: GatewayCall["method"], error: unknown) {
    this.failures.set(method, [...(this.failures.get(method) ?? []), error])
  }

  private async write(method: GatewayCall["method"], target: string, text: string) {
    this.calls.push({ method, target, text })
    const failure = this.failures.get(method)?.shift()
    if (failure) throw failure
    return { externalId: `ig_${method}_${this.calls.length}`, logId: `log_${this.calls.length}` }
  }

  replyToComment = (commentId: string, message: string) => this.write("replyToComment", commentId, message)
  sendDirectMessage = (recipientId: string, text: string) => this.write("sendDirectMessage", recipientId, text)
  sendPrivateCommentReply = async (commentId: string, text: string) => ({
    ...(await this.write("sendPrivateCommentReply", commentId, text)),
    recipientId: "igsid_commenter",
  })

  getProfile = async () => {
    throw new Error("not used")
  }
  messageDeliveryEnabled = 0
  enableMessageDelivery = async () => void (this.messageDeliveryEnabled += 1)
  listMedia: InstagramGateway["listMedia"] = async () => ({ items: [], nextCursor: null })
  getMediaComments: InstagramGateway["getMediaComments"] = async () => ({ items: [], nextCursor: null })
  getCommentReplies = async () => ({
    items: this.threadReplies.map((reply) => ({
      id: reply.id,
      text: reply.text,
      username: reply.username,
      fromId: null,
      timestamp: reply.timestamp,
      parentId: null,
      hidden: false,
      likeCount: null,
      replies: [],
    })),
    nextCursor: null,
  })
  listConversations: InstagramGateway["listConversations"] = async () => ({ items: [], nextCursor: null })
  getConversationMessages: InstagramGateway["getConversationMessages"] = async () => ({ items: [], nextCursor: null })
  getConnectionStatus = async () => ({ state: "active" as const, reason: null })
}

/** Returns whatever decision the test queued, and records what the model was shown. */
export class ScriptedAi implements AiEngine {
  readonly kind = "claude" as const
  inputs: EvaluationInput[] = []
  private queue: Array<Decision | Error> = []

  next(decision: Decision | Error) {
    this.queue.push(decision)
  }

  async evaluateInteraction(input: EvaluationInput) {
    this.inputs.push(input)
    const decision = this.queue.shift()
    if (!decision) throw new Error("ScriptedAi: no decision queued")
    if (decision instanceof Error) throw decision
    return { value: decision, usage: null, engine: this.kind }
  }
  async buildAutomation(): Promise<never> {
    throw new Error("not used")
  }
  async suggestReply() {
    return { value: { text: "Rewritten reply.", resourceId: null, needsOwner: false }, usage: null, engine: this.kind }
  }
}

export interface World {
  db: Database
  close: () => Promise<void>
  deps: EngineDeps
  gateway: FakeGateway
  ai: ScriptedAi
  clock: { now: Date }
  retries: { actions: string[]; events: string[] }
  workspaceId: string
  connectionId: string
  mediaId: string
  templateId: string
  pricingId: string
  connection: () => Promise<ConnectionRow>
  addAutomation: (
    definition: AutomationDefinition,
    options?: { mode?: ExecutionMode; activatedAt?: Date | null; status?: "draft" | "active" | "paused"; name?: string; priority?: number }
  ) => Promise<string>
  addComment: (text: string, options?: { publishedAt?: Date; username?: string; isOwn?: boolean }) => Promise<{ eventId: string; commentId: string; externalId: string }>
  addMessage: (text: string, options?: { sentAt?: Date; conversationId?: string }) => Promise<{ eventId: string; messageId: string; conversationId: string }>
  actions: (executionId?: string) => Promise<(typeof executionActions.$inferSelect)[]>
  activityTitles: () => Promise<string[]>
}

export const T0 = new Date("2026-03-10T12:00:00Z")

export async function createWorld(options: { capabilities?: Capabilities } = {}): Promise<World> {
  const { db, close } = await createTestDb()
  const clock = { now: new Date(T0) }
  const gateway = new FakeGateway()
  const ai = new ScriptedAi()
  const retries = { actions: [] as string[], events: [] as string[] }

  const userId = randomUUID()
  await db.insert(users).values({ id: userId, email: "owner@example.com" })
  const [workspace] = await db.insert(workspaces).values({ ownerId: userId, name: "Test workspace" }).returning()
  const [connection] = await db
    .insert(instagramConnections)
    .values({
      workspaceId: workspace.id,
      provider: "composio",
      composioUserId: `workspace_${workspace.id}`,
      composioConnectedAccountId: `ca_${randomUUID().slice(0, 8)}`,
      igAccountId: "17840000000000001",
      username: "studio",
      status: "active",
      capabilities: options.capabilities ?? allCapabilitiesAvailable,
      initialSyncCompletedAt: new Date("2026-01-01T00:00:00Z"),
    })
    .returning()
  const [post] = await db
    .insert(media)
    .values({
      workspaceId: workspace.id,
      connectionId: connection.id,
      externalId: "media_1",
      caption: "My free productivity template is live!",
      mediaType: "VIDEO",
      mediaProductType: "REELS",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
    })
    .returning()
  const [template] = await db
    .insert(resources)
    .values({ workspaceId: workspace.id, name: "Free template", url: "https://shop.example.com/template" })
    .returning()
  const [pricing] = await db
    .insert(resources)
    .values({ workspaceId: workspace.id, name: "Pricing", url: "https://shop.example.com/pricing" })
    .returning()

  const deps: EngineDeps = {
    db,
    now: () => new Date(clock.now),
    resolveAi: () => ai,
    resolveGateway: () => gateway,
    scheduleActionRetry: async (actionId) => void retries.actions.push(actionId),
    scheduleEventRetry: async (eventId) => void retries.events.push(eventId),
  }

  let counter = 0
  return {
    db,
    close,
    deps,
    gateway,
    ai,
    clock,
    retries,
    workspaceId: workspace.id,
    connectionId: connection.id,
    mediaId: post.id,
    templateId: template.id,
    pricingId: pricing.id,
    connection: async () => (await db.select().from(instagramConnections).where(eq(instagramConnections.id, connection.id)))[0],
    async addAutomation(definition, opts = {}) {
      const [row] = await db
        .insert(automations)
        .values({
          workspaceId: workspace.id,
          name: opts.name ?? "Automation",
          triggerType: definition.trigger,
          definition,
          mode: opts.mode ?? "auto",
          priority: opts.priority ?? 0,
          status: opts.status ?? "active",
          activatedAt: opts.activatedAt === undefined ? new Date("2026-03-01T00:00:00Z") : opts.activatedAt,
        })
        .returning()
      return row.id
    },
    async addComment(text, opts = {}) {
      counter += 1
      const username = opts.username ?? `fan${counter}`
      const [contact] = await db
        .insert(contacts)
        .values({ workspaceId: workspace.id, connectionId: connection.id, externalId: `username:${username}`, username })
        .onConflictDoUpdate({ target: [contacts.connectionId, contacts.externalId], set: { username } })
        .returning()
      const externalId = `comment_${counter}`
      const publishedAt = opts.publishedAt ?? new Date(clock.now.getTime() - 60_000)
      const [comment] = await db
        .insert(comments)
        .values({
          workspaceId: workspace.id,
          connectionId: connection.id,
          mediaId: post.id,
          externalId,
          contactId: contact.id,
          authorUsername: username,
          text,
          isOwn: opts.isOwn ?? false,
          publishedAt,
        })
        .returning()
      const [event] = await db
        .insert(incomingEvents)
        .values({
          workspaceId: workspace.id,
          connectionId: connection.id,
          kind: "comment",
          source: "sync",
          externalId,
          commentId: comment.id,
          occurredAt: publishedAt,
        })
        .returning()
      return { eventId: event.id, commentId: comment.id, externalId }
    },
    async addMessage(text, opts = {}) {
      counter += 1
      const sentAt = opts.sentAt ?? new Date(clock.now.getTime() - 60_000)
      let conversationId = opts.conversationId
      if (!conversationId) {
        const [contact] = await db
          .insert(contacts)
          .values({ workspaceId: workspace.id, connectionId: connection.id, externalId: `igsid_${counter}`, username: `dm${counter}` })
          .returning()
        const [conversation] = await db
          .insert(conversations)
          .values({
            workspaceId: workspace.id,
            connectionId: connection.id,
            externalId: `conversation_${counter}`,
            contactId: contact.id,
            lastInboundAt: sentAt,
            lastMessageAt: sentAt,
          })
          .returning()
        conversationId = conversation.id
      } else {
        await db.update(conversations).set({ lastInboundAt: sentAt, lastMessageAt: sentAt }).where(eq(conversations.id, conversationId))
      }
      const externalId = `message_${counter}`
      const [message] = await db
        .insert(messages)
        .values({ workspaceId: workspace.id, conversationId, externalId, direction: "inbound", senderType: "customer", text, sentAt })
        .returning()
      const [event] = await db
        .insert(incomingEvents)
        .values({
          workspaceId: workspace.id,
          connectionId: connection.id,
          kind: "message",
          source: "sync",
          externalId,
          messageId: message.id,
          conversationId,
          occurredAt: sentAt,
        })
        .returning()
      return { eventId: event.id, messageId: message.id, conversationId }
    },
    async actions(executionId) {
      const rows = executionId
        ? await db.select().from(executionActions).where(eq(executionActions.executionId, executionId))
        : await db.select().from(executionActions)
      return rows.sort((a, b) => a.sequence - b.sequence)
    },
    async activityTitles() {
      const rows = await db.select().from(activity)
      return rows.map((row) => row.title)
    },
  }
}

export { executions }

export const commentToDm = (templateId: string, overrides: Partial<AutomationDefinition> = {}): AutomationDefinition => ({
  trigger: "comment",
  mediaScope: { type: "all" },
  keywords: null,
  intent: "People asking for the free template",
  exclude: "Compliments",
  actions: [
    { type: "private_comment_reply", instructions: "Send the template", resourceId: templateId },
    {
      type: "public_comment_reply",
      instructions: "Say it was sent",
      requiresPrivateReply: true,
      fallbackIfPrivateReplyFails: "Couldn't message you. Send us a DM and we'll share it!",
    },
  ],
  resourceIds: [templateId],
  useKnowledge: false,
  replyInstructions: "",
  whenUnsure: "review",
  ...overrides,
})

export const dmAssistant = (overrides: Partial<AutomationDefinition> = {}): AutomationDefinition => ({
  trigger: "dm",
  mediaScope: { type: "all" },
  keywords: null,
  intent: "Questions about the business",
  exclude: null,
  actions: [{ type: "dm_reply", instructions: "Answer from the saved information" }],
  resourceIds: [],
  useKnowledge: true,
  replyInstructions: "",
  whenUnsure: "review",
  ...overrides,
})

export const templateRequest = (automationId: string, overrides: Partial<Decision> = {}): Decision => ({
  intent: "template_request",
  category: "resource_request",
  matchedAutomationId: automationId,
  outcome: "execute",
  actions: [
    { type: "private_comment_reply", text: "Hey! Here's the template you asked for.", resourceId: null },
    { type: "public_comment_reply", text: "Just sent it your way!", resourceId: null },
  ],
  summary: "Asked for the template.",
  ...overrides,
})

export const dmAnswer = (automationId: string, text = "We ship to the US, Canada and the UK.", overrides: Partial<Decision> = {}): Decision => ({
  intent: "shipping_question",
  category: "question",
  matchedAutomationId: automationId,
  outcome: "execute",
  actions: [{ type: "dm_reply", text, resourceId: null }],
  summary: "Asked about shipping.",
  ...overrides,
})

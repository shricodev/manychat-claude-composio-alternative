import { and, eq, gte, inArray } from "drizzle-orm"
import type { Database } from "@/db"
import {
  activity,
  automationVersions,
  automations,
  brandVoices,
  businessProfiles,
  comments,
  contacts,
  conversations,
  drafts,
  executionActions,
  executions,
  faqs,
  instagramConnections,
  media,
  messages,
  resources,
} from "@/db/schema"
import { createDemoEngine } from "@/lib/ai/demo-engine"
import { approveExecution } from "@/lib/automations/approvals"
import type { EngineDeps } from "@/lib/automations/deps"
import { processEvent } from "@/lib/automations/engine"
import type { AutomationDefinition, ExecutionMode } from "@/lib/automations/schema"
import { AUTOMATION_TEMPLATES } from "@/lib/automations/templates"
import { allCapabilitiesAvailable } from "@/lib/instagram/capabilities"
import { defaultWorkspaceSettings } from "@/lib/workspace/settings"
import { createDemoGateway } from "./gateway"
import { simulateInteraction } from "./simulate"

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export const DEMO_ACCOUNT = {
  username: "notionwithmaya",
  displayName: "Maya Chen",
  businessName: "Notion with Maya",
}

const POSTS = [
  { key: "reel-template", daysAgo: 4, type: "VIDEO", product: "REELS", likes: 1284, caption: "My free productivity template is finally here! One dashboard for tasks, habits and weekly reviews. Comment TEMPLATE and I'll send it over. ✨" },
  { key: "post-bundle", daysAgo: 9, type: "CAROUSEL_ALBUM", product: "FEED", likes: 902, caption: "What's inside the Premium Template Bundle: 12 templates I use every single week, from content planning to finances. Swipe to see them all." },
  { key: "reel-weekly", daysAgo: 15, type: "VIDEO", product: "REELS", likes: 2310, caption: "How I plan my whole week in 20 minutes on Sunday. Save this for later!" },
  { key: "post-desk", daysAgo: 22, type: "IMAGE", product: "FEED", likes: 640, caption: "A tidy workspace starts with a tidy system. This is the dashboard I open every morning." },
  { key: "reel-habits", daysAgo: 30, type: "VIDEO", product: "REELS", likes: 1755, caption: "3 habit tracker mistakes that make people quit by February (and what to do instead)." },
  { key: "post-notes", daysAgo: 41, type: "IMAGE", product: "FEED", likes: 518, caption: "Meeting notes that actually get used. The trick is one template and a single inbox." },
] as const

const FAQS = [
  { question: "Is there a premium version?", answer: "Yes! The Premium Template Bundle has 12 templates, including the content planner, finance tracker and weekly review. It's a one-time purchase of $29." },
  { question: "Does it work with the free version of Notion?", answer: "Yes, every template works on Notion's free plan. No paid Notion features are needed." },
  { question: "What is the price of the bundle?", answer: "The Premium Template Bundle is $29, paid once. There's no subscription." },
  { question: "What's included in the premium bundle?", answer: "The bundle includes 12 templates: weekly planner, content planner, finance tracker, habit tracker, reading list, meeting notes and six more." },
  { question: "How do I get a template after buying?", answer: "You get an email straight away with a link to duplicate the template into your own Notion workspace." },
  { question: "Do you make custom templates?", answer: "Not at the moment. I'm focused on the free template and the bundle, but I share new ideas here every week." },
  { question: "Can I use the templates with my team?", answer: "Yes, you can duplicate them into a personal or a team workspace." },
]

interface Step {
  hoursAgo: number
  kind: "comment" | "dm"
  post?: (typeof POSTS)[number]["key"]
  username: string
  text: string
  /** Approve the resulting draft, as the owner would have. */
  approve?: boolean
  /** The owner replied by hand and took the conversation over. */
  ownerReply?: string
}

const SCRIPT: Step[] = [
  { hoursAgo: 62, kind: "comment", post: "reel-template", username: "jordan.designs", text: "TEMPLATE" },
  { hoursAgo: 60, kind: "comment", post: "reel-template", username: "samira.k", text: "Can you send me the Notion link?" },
  { hoursAgo: 58, kind: "comment", post: "reel-template", username: "the.daily.planner", text: "Love this reel! 😍", approve: true },
  { hoursAgo: 50, kind: "dm", username: "lena.creates", text: "I purchased your premium bundle yesterday, but I can't access it. I want a refund." },
  { hoursAgo: 47, kind: "comment", post: "reel-template", username: "marcus.r", text: "The last template I downloaded didn't work." },
  { hoursAgo: 30, kind: "comment", post: "reel-template", username: "priya.codes", text: "Where can I download this?" },
  { hoursAgo: 26, kind: "dm", username: "nina.studio", text: "Hey Maya! Are you open to a collab on a reel next month?", ownerReply: "Hi Nina! I'd love that. Send me your idea and a couple of dates and we'll make it happen." },
  { hoursAgo: 20, kind: "dm", username: "tomasz.w", text: "Do you make custom templates for teams?" },
  { hoursAgo: 6, kind: "dm", username: "jordan.designs", text: "Thanks! Is there a premium version?" },
  { hoursAgo: 3, kind: "comment", post: "reel-template", username: "kevin_builds", text: "Does it work with the free version of Notion?" },
  { hoursAgo: 0.7, kind: "comment", post: "post-bundle", username: "ava.makes", text: "Is the weekly planner included in the bundle?" },
  { hoursAgo: 0.25, kind: "dm", username: "sofia.plans", text: "hi! what's the price of the bundle?" },
]

function template(key: string): AutomationDefinition {
  const found = AUTOMATION_TEMPLATES.find((entry) => entry.key === key)
  if (!found) throw new Error(`Unknown template ${key}`)
  return structuredClone(found.definition)
}

/**
 * Fills a demo workspace with a consistent fictional business. Only the starting state (account,
 * posts, knowledge, automations) is written directly; the history is produced by running the real
 * engine over scripted interactions against the simulated gateway, so every number and activity
 * line in the demo corresponds to an execution that actually ran, with nothing sent anywhere.
 */
export async function seedDemoWorkspace(db: Database, workspaceId: string, now = new Date()): Promise<void> {
  const seedStartedAt = new Date()
  const [connection] = await db
    .insert(instagramConnections)
    .values({
      workspaceId,
      provider: "demo",
      igAccountId: "demo_account",
      igAppScopedId: "demo_app_scoped",
      username: DEMO_ACCOUNT.username,
      displayName: DEMO_ACCOUNT.displayName,
      profilePictureUrl: "/demo/avatar.svg",
      accountType: "MEDIA_CREATOR",
      status: "active",
      capabilities: allCapabilitiesAvailable,
      initialSyncCompletedAt: new Date(now.getTime() - 5 * DAY),
    })
    .returning()

  const posts = await db
    .insert(media)
    .values(
      POSTS.map((post) => ({
        workspaceId,
        connectionId: connection.id,
        externalId: `demo_media_${post.key}`,
        caption: post.caption,
        mediaType: post.type,
        mediaProductType: post.product,
        mediaUrl: `/demo/${post.key}.svg`,
        thumbnailUrl: `/demo/${post.key}.svg`,
        permalink: null,
        publishedAt: new Date(now.getTime() - post.daysAgo * DAY),
        commentsCount: 0,
        likeCount: post.likes,
      }))
    )
    .returning()
  const postId = (key: string) => posts.find((post) => post.externalId === `demo_media_${key}`)!.id

  await db.insert(businessProfiles).values({
    workspaceId,
    name: DEMO_ACCOUNT.businessName,
    description: "Notion templates and simple productivity systems for creators and freelancers.",
    website: "https://notionwithmaya.example.com",
    contact: "hello@notionwithmaya.example.com",
    hours: "Replies Monday to Friday, 9am to 5pm PT",
    offerings: "Free Productivity Template (free). Premium Template Bundle: 12 templates, $29 one-time.",
    policies: "Refund requests and complaints are handled personally by Maya. Never promise a refund or compensation.",
  })
  await db.insert(brandVoices).values({
    workspaceId,
    tone: "friendly",
    emojiUsage: "sparingly",
    responseLength: "short",
    language: "English",
    customInstructions: "Sound like Maya: warm, a little playful, never salesy.",
    exampleReplies: ["So glad it helped! Let me know how your first week goes ✨", "Great question! It works on the free plan too."],
  })
  await db.insert(faqs).values(FAQS.map((faq) => ({ workspaceId, ...faq })))
  const [freeTemplate, bundle, pricing] = await db
    .insert(resources)
    .values([
      { workspaceId, name: "Free Productivity Template", url: "https://notionwithmaya.example.com/free-template", description: "The free Notion dashboard from the latest reel." },
      { workspaceId, name: "Premium Template Bundle", url: "https://notionwithmaya.example.com/bundle", description: "12 premium templates, $29 one-time." },
      { workspaceId, name: "Pricing page", url: "https://notionwithmaya.example.com/pricing", description: "Current prices for everything." },
    ])
    .returning()

  const activatedAt = new Date(now.getTime() - 3 * DAY)
  const deliver = template("comment-to-dm")
  deliver.mediaScope = { type: "selected", mediaIds: [postId("reel-template")] }
  deliver.intent = "People asking for the free productivity template, the link, or how to download it."
  deliver.resourceIds = [freeTemplate.id]
  deliver.actions[0] = { type: "private_comment_reply", instructions: "Send the free template link with a short friendly note.", resourceId: freeTemplate.id }
  const dms = template("dm-assistant")
  dms.resourceIds = [bundle.id, pricing.id]
  const pricingDraft = template("pricing-inquiries")
  pricingDraft.trigger = "comment"
  pricingDraft.actions = [{ type: "public_comment_reply", instructions: "Answer briefly and invite them to DM for the link.", requiresPrivateReply: false, fallbackIfPrivateReplyFails: null }]

  const plan: Array<{ name: string; description: string; instruction: string | null; templateKey: string; definition: AutomationDefinition; mode: ExecutionMode; status: "active" | "draft"; priority: number }> = [
    {
      name: "Deliver my free template",
      description: "Sends the free template privately to people who ask for it on the latest reel, then confirms in the comments.",
      instruction: "Whenever someone asks for my free productivity template on my latest reel, send them the download link privately and leave a friendly comment letting them know. Don't message people who are just complimenting the reel.",
      templateKey: "comment-to-dm",
      definition: deliver,
      mode: "auto",
      status: "active",
      priority: 2,
    },
    { name: "Friendly comment replies", description: "Replies to kind comments and simple questions in Maya's voice.", instruction: null, templateKey: "friendly-replies", definition: template("friendly-replies"), mode: "review", status: "active", priority: 0 },
    { name: "Answer my DMs", description: "Answers direct messages from the saved business information.", instruction: null, templateKey: "dm-assistant", definition: dms, mode: "auto", status: "active", priority: 1 },
    { name: "Hand off to me", description: "Sends complaints, refund requests and requests for a person to the attention queue.", instruction: "Whenever someone asks for a refund or has a complaint, pause the conversation and notify me.", templateKey: "human-handoff", definition: template("human-handoff"), mode: "review", status: "active", priority: 3 },
    { name: "Pricing questions in comments", description: "Answers pricing questions under posts. Still a draft.", instruction: null, templateKey: "pricing-inquiries", definition: pricingDraft, mode: "review", status: "draft", priority: 0 },
  ]
  for (const entry of plan) {
    const [row] = await db
      .insert(automations)
      .values({
        workspaceId,
        name: entry.name,
        description: entry.description,
        instruction: entry.instruction,
        templateKey: entry.templateKey,
        triggerType: entry.definition.trigger,
        definition: entry.definition,
        mode: entry.mode,
        priority: entry.priority,
        status: entry.status,
        activatedAt: entry.status === "active" ? activatedAt : null,
        createdAt: new Date(activatedAt.getTime() - HOUR),
      })
      .returning()
    await db.insert(automationVersions).values({ automationId: row.id, version: 1, name: row.name, mode: row.mode, definition: row.definition })
  }

  // The history always uses the keyword engine so seeding is instant and identical every time.
  const clock = { now }
  const ai = createDemoEngine()
  const gateway = createDemoGateway(db, connection)
  const deps: EngineDeps = {
    db,
    now: () => clock.now,
    resolveAi: () => ai,
    resolveGateway: () => gateway,
    scheduleActionRetry: async () => undefined,
    scheduleEventRetry: async () => undefined,
  }
  const backdate = async (to: Date) => {
    const fresh = gte(activity.createdAt, seedStartedAt)
    await db.update(activity).set({ createdAt: to }).where(and(eq(activity.workspaceId, workspaceId), fresh))
    await db.update(executions).set({ createdAt: to }).where(and(eq(executions.workspaceId, workspaceId), gte(executions.createdAt, seedStartedAt)))
    await db.update(executionActions).set({ createdAt: to }).where(and(eq(executionActions.workspaceId, workspaceId), gte(executionActions.createdAt, seedStartedAt)))
    await db.update(drafts).set({ createdAt: to }).where(and(eq(drafts.workspaceId, workspaceId), gte(drafts.createdAt, seedStartedAt)))
  }

  for (const step of SCRIPT) {
    const at = new Date(now.getTime() - step.hoursAgo * HOUR)
    clock.now = new Date(at.getTime() + 20_000)
    const eventId = await simulateInteraction(
      db,
      connection,
      step.kind === "comment"
        ? { kind: "comment", mediaId: postId(step.post!), username: step.username, text: step.text, at }
        : { kind: "dm", username: step.username, text: step.text, at }
    )
    const result = await processEvent(deps, eventId)
    await backdate(clock.now)
    if (step.approve && result.status === "decided") {
      clock.now = new Date(at.getTime() + 40 * 60_000)
      await approveExecution(deps, { workspaceId, executionId: result.executionId })
      await backdate(clock.now)
    }
    if (step.ownerReply) {
      const repliedAt = new Date(at.getTime() + 50 * 60_000)
      const [conversation] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.connectionId, connection.id), eq(conversations.externalId, `demo_conversation_${step.username}`)))
      await db.insert(messages).values({
        workspaceId,
        conversationId: conversation.id,
        externalId: `demo_owner_${step.username}`,
        direction: "outbound",
        senderType: "owner",
        text: step.ownerReply,
        sentAt: repliedAt,
      })
      await db
        .update(conversations)
        .set({ status: "human_takeover", statusReason: "owner", handledBy: "human", unread: false, lastMessageAt: repliedAt, lastMessagePreview: step.ownerReply.slice(0, 140) })
        .where(eq(conversations.id, conversation.id))
      await db.insert(activity).values({
        workspaceId,
        title: `You replied to @${step.username} and took over the conversation`,
        status: "completed",
        kind: "dm",
        actionType: "manual_reply",
        contactUsername: step.username,
        detail: { responseText: step.ownerReply, simulated: true },
        createdAt: repliedAt,
      })
    }
  }

  // Older threads read as already seen; anything still waiting on the owner stays unread.
  const recent = new Date(now.getTime() - 4 * HOUR)
  const seen = await db.select({ id: comments.id, needsAttention: comments.needsAttention, publishedAt: comments.publishedAt }).from(comments).where(eq(comments.workspaceId, workspaceId))
  const readComments = seen.filter((row) => !row.needsAttention && row.publishedAt < recent).map((row) => row.id)
  if (readComments.length > 0) await db.update(comments).set({ unread: false }).where(inArray(comments.id, readComments))
  const threads = await db.select().from(conversations).where(eq(conversations.workspaceId, workspaceId))
  const readThreads = threads.filter((row) => row.status !== "needs_review" && row.lastMessageAt < recent).map((row) => row.id)
  if (readThreads.length > 0) await db.update(conversations).set({ unread: false }).where(inArray(conversations.id, readThreads))
  await db.update(contacts).set({ firstSeenAt: activatedAt }).where(eq(contacts.workspaceId, workspaceId))
}

export const demoWorkspaceDefaults = {
  name: DEMO_ACCOUNT.businessName,
  settings: defaultWorkspaceSettings,
}

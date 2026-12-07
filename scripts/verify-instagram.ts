/**
 * Live verification of the Composio Instagram integration.
 *
 * Read checks run against an authorized account. Write checks only run with --write and an
 * explicit target you supply, so nothing is ever sent to someone who did not ask for it.
 *
 *   pnpm verify:instagram                       # read checks against the connected account
 *   pnpm verify:instagram --connect             # print a Composio connect link and wait
 *   pnpm verify:instagram --account ca_xxx      # use a specific connected account
 *   pnpm verify:instagram --write --reply-comment-id <id> --text "Thanks!"
 *   pnpm verify:instagram --enable-messaging    # subscribe the account to message delivery (needed before DM replies)
 *   pnpm verify:instagram --write --dm-recipient-id <igsid> --text "Hello"
 *   pnpm verify:instagram --write --private-reply-comment-id <id> --text "Here you go"
 */
import { parseArgs } from "node:util"
import { getComposio } from "@/lib/composio/client"
import { createInstagramConnectLink, getConnectedAccount } from "@/lib/composio/connections"
import { createComposioInstagramGateway } from "@/lib/composio/instagram/gateway"
import { isProfessionalAccount } from "@/lib/composio/instagram/profile"
import { INSTAGRAM_TOOLKIT, INSTAGRAM_TOOLS } from "@/lib/composio/sessions"
import { env } from "@/lib/config/env"
import { InstagramError } from "@/lib/instagram/errors"
import type { InstagramGateway } from "@/lib/instagram/types"

type Outcome = "pass" | "fail" | "skipped" | "info"

interface CheckResult {
  number: number
  name: string
  outcome: Outcome
  detail: string
}

const results: CheckResult[] = []

function record(number: number, name: string, outcome: Outcome, detail: string) {
  results.push({ number, name, outcome, detail })
  const label = { pass: "PASS", fail: "FAIL", skipped: "SKIP", info: "INFO" }[outcome]
  console.log(`[${label}] ${number}. ${name} — ${detail}`)
}

function describeError(error: unknown): string {
  if (error instanceof InstagramError) {
    const codes = [error.providerCode, error.providerSubcode].filter((code) => code !== null)
    const suffix = [
      codes.length > 0 ? `code ${codes.join("/")}` : null,
      error.logId ? `log ${error.logId}` : null,
    ]
      .filter(Boolean)
      .join(", ")
    return `${error.category}: ${error.message.slice(0, 240)}${suffix ? ` (${suffix})` : ""}`
  }
  return error instanceof Error ? error.message.slice(0, 300) : String(error)
}

const { values: args } = parseArgs({
  options: {
    user: { type: "string", default: "manychat-composio-verify" },
    account: { type: "string" },
    connect: { type: "boolean", default: false },
    write: { type: "boolean", default: false },
    "enable-messaging": { type: "boolean", default: false },
    verbose: { type: "boolean", default: false },
    "reply-comment-id": { type: "string" },
    "dm-recipient-id": { type: "string" },
    "private-reply-comment-id": { type: "string" },
    text: { type: "string" },
  },
})

async function findAccount(composio: ReturnType<typeof getComposio>, userId: string) {
  if (args.account) return args.account
  const accounts = await composio.connectedAccounts.list({
    userIds: [userId],
    toolkitSlugs: [INSTAGRAM_TOOLKIT],
    statuses: ["ACTIVE"],
  })
  return accounts.items[0]?.id ?? null
}

async function connect(composio: ReturnType<typeof getComposio>, userId: string) {
  const link = await createInstagramConnectLink(composio, {
    composioUserId: userId,
    callbackUrl: `${env().NEXT_PUBLIC_APP_URL}/`,
  })
  console.log("\nOpen this link and authorize a Business or Creator account:\n")
  console.log(`  ${link.redirectUrl}\n`)
  console.log("Waiting up to 5 minutes for the authorization to complete...")
  const deadline = Date.now() + 5 * 60_000
  while (Date.now() < deadline) {
    const account = await getConnectedAccount(composio, link.connectionRequestId)
    if (account.state === "active") return account.id
    if (account.state !== "pending") {
      throw new Error(`Authorization ended as ${account.state}: ${account.reason ?? "no reason given"}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  throw new Error("Timed out waiting for the Instagram authorization.")
}

async function checkToolkit(composio: ReturnType<typeof getComposio>) {
  try {
    const triggerTypes = await composio.triggers.listTypes({ toolkits: [INSTAGRAM_TOOLKIT] })
    const slugs = triggerTypes.items.map((type) => type.slug)
    record(
      10,
      "Native Composio triggers for comments and DMs",
      "info",
      slugs.length > 0
        ? `available: ${slugs.join(", ")}`
        : "none exposed by the Instagram toolkit; the app polls with read tools instead"
    )
  } catch (error) {
    record(10, "Native Composio triggers for comments and DMs", "fail", describeError(error))
  }

  const authConfigId = env().COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID
  try {
    if (authConfigId) {
      const config = await composio.authConfigs.get(authConfigId)
      record(
        11,
        "OAuth configuration",
        "info",
        `custom auth config ${config.id} (${config.isComposioManaged ? "Composio-managed" : "your Meta app"}); scopes are set on the auth config and must include instagram_business_basic, instagram_business_manage_comments, instagram_business_manage_messages`
      )
    } else {
      record(
        11,
        "OAuth configuration",
        "info",
        "Composio-managed Instagram login (Instagram Login scopes). Comment and messaging permissions may be missing; set COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID to use your own Meta app"
      )
    }
  } catch (error) {
    record(11, "OAuth configuration", "fail", describeError(error))
  }
}

async function runReads(gateway: InstagramGateway) {
  let firstMediaWithComments: string | null = null
  let firstCommentId: string | null = null
  let firstConversationId: string | null = null

  try {
    const profile = await gateway.getProfile()
    const supported = isProfessionalAccount(profile.accountType)
    record(
      2,
      "Retrieve the connected account's profile",
      supported ? "pass" : "fail",
      `@${profile.username} (${profile.accountType ?? "account type not returned"}), account id ${profile.userId}${supported ? "" : " — personal accounts are not supported"}`
    )
  } catch (error) {
    record(2, "Retrieve the connected account's profile", "fail", describeError(error))
  }

  try {
    const media = await gateway.listMedia({ limit: 25 })
    firstMediaWithComments =
      media.items.find((item) => (item.commentsCount ?? 0) > 0)?.id ?? media.items[0]?.id ?? null
    const types = [...new Set(media.items.map((item) => item.mediaProductType ?? item.mediaType))]
    record(
      3,
      "List posts and reels",
      "pass",
      `${media.items.length} item(s)${types.length ? ` [${types.join(", ")}]` : ""}${media.nextCursor ? ", more pages available" : ""}`
    )
    if (args.verbose) console.dir(media.items.slice(0, 2), { depth: 3 })
  } catch (error) {
    record(3, "List posts and reels", "fail", describeError(error))
  }

  if (!firstMediaWithComments) {
    record(4, "Retrieve comments", "skipped", "the account has no posts to read comments from")
  } else {
    try {
      const comments = await gateway.getMediaComments(firstMediaWithComments)
      firstCommentId = comments.items[0]?.id ?? null
      const withReplies = comments.items.filter((comment) => comment.replies.length > 0).length
      record(
        4,
        "Retrieve comments",
        "pass",
        `${comments.items.length} comment(s) on media ${firstMediaWithComments}, ${withReplies} with inline replies`
      )
      if (args.verbose) console.dir(comments.items.slice(0, 2), { depth: 4 })
      if (firstCommentId) {
        const replies = await gateway.getCommentReplies(firstCommentId)
        console.log(`       replies to comment ${firstCommentId}: ${replies.items.length}`)
      }
    } catch (error) {
      record(4, "Retrieve comments", "fail", describeError(error))
    }
  }

  try {
    const conversations = await gateway.listConversations({ limit: 10 })
    firstConversationId = conversations.items[0]?.id ?? null
    record(6, "Retrieve existing DM conversations", "pass", `${conversations.items.length} conversation(s)`)
    if (args.verbose) console.dir(conversations.items.slice(0, 2), { depth: 4 })
  } catch (error) {
    record(6, "Retrieve existing DM conversations", "fail", describeError(error))
  }

  if (!firstConversationId) {
    record(7, "Retrieve conversation messages", "skipped", "no conversations on this account yet")
  } else {
    try {
      const messages = await gateway.getConversationMessages(firstConversationId)
      record(7, "Retrieve conversation messages", "pass", `${messages.items.length} message(s) in the most recent conversation`)
      if (args.verbose) {
        console.dir(
          messages.items.slice(0, 3).map((message) => ({ ...message, text: message.text ? "(redacted)" : null })),
          { depth: 3 }
        )
      }
    } catch (error) {
      record(7, "Retrieve conversation messages", "fail", describeError(error))
    }
  }
}

async function runMessagingSetup(gateway: InstagramGateway) {
  const name = "Subscribe the account to message delivery"
  if (!args["enable-messaging"]) {
    record(12, name, "skipped", "not run; needs --enable-messaging. Instagram only allows replies to DMs received after this is on")
    return
  }
  try {
    await gateway.enableMessageDelivery()
    record(12, name, "pass", "enabled; DMs received from now on can be answered for 24 hours")
  } catch (error) {
    record(12, name, "fail", describeError(error))
  }
}

async function runWrites(gateway: InstagramGateway) {
  const text = args.text
  const replyCommentId = args["reply-comment-id"]
  const dmRecipientId = args["dm-recipient-id"]
  const privateReplyCommentId = args["private-reply-comment-id"]
  const writeHint = "not run; needs --write, an explicit target id and --text"

  if (!args.write || !text || !replyCommentId) {
    record(5, "Publish a reply to a comment", "skipped", `${writeHint} (--reply-comment-id)`)
  } else {
    try {
      const result = await gateway.replyToComment(replyCommentId, text)
      record(5, "Publish a reply to a comment", "pass", `created reply ${result.externalId} (log ${result.logId ?? "n/a"})`)
    } catch (error) {
      record(5, "Publish a reply to a comment", "fail", describeError(error))
    }
  }

  if (!args.write || !text || !dmRecipientId) {
    record(8, "Reply to an eligible DM conversation", "skipped", `${writeHint} (--dm-recipient-id)`)
  } else {
    try {
      const result = await gateway.sendDirectMessage(dmRecipientId, text)
      record(8, "Reply to an eligible DM conversation", "pass", `sent message ${result.externalId} (log ${result.logId ?? "n/a"})`)
    } catch (error) {
      record(8, "Reply to an eligible DM conversation", "fail", describeError(error))
    }
  }

  if (!args.write || !text || !privateReplyCommentId) {
    record(
      9,
      "Send a private reply to a comment",
      "skipped",
      `${writeHint} (--private-reply-comment-id). ${INSTAGRAM_TOOLS.sendTextMessage} has no comment recipient, so this goes through Composio's proxy`
    )
  } else {
    try {
      const result = await gateway.sendPrivateCommentReply(privateReplyCommentId, text)
      record(9, "Send a private reply to a comment", "pass", `sent message ${result.externalId} to ${result.recipientId ?? "commenter"}`)
    } catch (error) {
      record(9, "Send a private reply to a comment", "fail", describeError(error))
    }
  }
}

async function main() {
  const composio = getComposio()
  const userId = args.user

  console.log(`Composio user: ${userId}`)
  await checkToolkit(composio)

  let accountId: string | null = null
  try {
    accountId = await findAccount(composio, userId)
    if (!accountId && args.connect) accountId = await connect(composio, userId)
  } catch (error) {
    record(1, "Connect an Instagram professional account", "fail", describeError(error))
  }

  if (!accountId) {
    if (!results.some((result) => result.number === 1)) {
      record(
        1,
        "Connect an Instagram professional account",
        "skipped",
        "no active Instagram connection for this user; run again with --connect"
      )
    }
    printSummary()
    return
  }

  const account = await getConnectedAccount(composio, accountId)
  record(
    1,
    "Connect an Instagram professional account",
    account.state === "active" && account.toolkit === INSTAGRAM_TOOLKIT ? "pass" : "fail",
    `connected account ${account.id} is ${account.state}${account.reason ? ` (${account.reason})` : ""}, ${account.isComposioManaged ? "Composio-managed auth" : "custom auth config"}`
  )
  if (account.state !== "active") {
    printSummary()
    return
  }

  const gateway = createComposioInstagramGateway(composio, {
    composioUserId: userId,
    connectedAccountId: accountId,
  })
  await runReads(gateway)
  await runMessagingSetup(gateway)
  await runWrites(gateway)
  printSummary()
}

function printSummary() {
  const ordered = [...results].sort((a, b) => a.number - b.number)
  console.log("\nSummary")
  for (const result of ordered) {
    console.log(`  ${String(result.number).padStart(2)}. ${result.outcome.toUpperCase().padEnd(7)} ${result.name}`)
  }
  const failed = ordered.filter((result) => result.outcome === "fail").length
  const skipped = ordered.filter((result) => result.outcome === "skipped").length
  console.log(`\n${failed} failed, ${skipped} skipped. Skipped checks are unverified, not passing.`)
  if (failed > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(describeError(error))
  process.exitCode = 1
})

import { randomUUID } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import type { ComposioClient } from "@/lib/composio/client"
import { createComposioInstagramGateway } from "@/lib/composio/instagram/gateway"
import { INSTAGRAM_TOOLS } from "@/lib/composio/sessions"
import { InstagramError } from "@/lib/instagram/errors"

type Execute = (slug: string, args: Record<string, unknown>) => Promise<unknown>

/** A stand-in for the Composio SDK at its boundary, returning the result shapes the SDK documents. */
function setup(execute: Execute = async () => ({ resultType: "completed", data: {}, error: null, logId: "log_1" })) {
  const sessionExecute = vi.fn(execute)
  const create = vi.fn(async () => ({ sessionId: "sess_1", execute: sessionExecute }))
  const proxyExecute = vi.fn(async (): Promise<{ status: number; data: unknown }> => ({
    status: 200,
    data: { recipient_id: "178900000000000099", message_id: "mid_private_1" },
  }))
  const client = {
    sessions: { create, use: vi.fn() },
    tools: { proxyExecute },
    connectedAccounts: { get: vi.fn() },
  } as unknown as ComposioClient
  const target = { composioUserId: `workspace_${randomUUID()}`, connectedAccountId: "ca_owner" }
  return { gateway: createComposioInstagramGateway(client, target), sessionExecute, create, proxyExecute, target }
}

async function failure(run: () => Promise<unknown>): Promise<InstagramError> {
  try {
    await run()
  } catch (error) {
    if (error instanceof InstagramError) return error
    throw error
  }
  throw new Error("Expected the call to fail")
}

describe("Composio Instagram gateway", () => {
  it("opens a session pinned to one account with only the allowed Instagram tools", async () => {
    const { gateway, create, target } = setup(async () => ({
      resultType: "completed",
      data: { data: [], paging: null },
      error: null,
      logId: "log_1",
    }))
    await gateway.listMedia()

    expect(create).toHaveBeenCalledWith(target.composioUserId, {
      toolkits: ["instagram"],
      tools: { instagram: { enable: Object.values(INSTAGRAM_TOOLS) } },
      connectedAccounts: { instagram: ["ca_owner"] },
      manageConnections: false,
    })
  })

  it("keeps Instagram ids as strings and stops paging when there is no next page", async () => {
    const { gateway } = setup(async () => ({
      resultType: "completed",
      data: {
        successful: true,
        data: {
          data: [{ id: 17900000000000123456, text: "LINK", username: "alex", timestamp: "2026-03-10T11:00:00+0000" }],
          paging: { cursors: { after: "cursor_1" } },
        },
      },
      error: null,
      logId: "log_1",
    }))
    const page = await gateway.getMediaComments("media_1")

    expect(typeof page.items[0].id).toBe("string")
    expect(page.items[0].timestamp.toISOString()).toBe("2026-03-10T11:00:00.000Z")
    expect(page.nextCursor).toBeNull()
  })

  it("replies to the given comment and returns ids for tracing", async () => {
    const { gateway, sessionExecute } = setup(async () => ({
      resultType: "completed",
      data: { id: "17900000000000999" },
      error: null,
      logId: "log_reply",
    }))
    const result = await gateway.replyToComment("c_1", "Sent it your way!")

    expect(sessionExecute).toHaveBeenCalledWith(INSTAGRAM_TOOLS.postCommentReply, { ig_comment_id: "c_1", message: "Sent it your way!" })
    expect(result).toEqual({ externalId: "17900000000000999", logId: "log_reply" })
  })

  it("treats a result that is not completed as a failure, even without an error message", async () => {
    const { gateway } = setup(async () => ({ resultType: "failed", data: null, error: null, logId: "log_2" }))
    const error = await failure(() => gateway.sendDirectMessage("igsid_1", "Hi"))

    expect(error.logId).toBe("log_2")
  })

  it.each([
    ["(#10) Application does not have permission for this action", "missing_permission", false],
    ['{"code":190,"message":"Error validating access token"}', "expired_connection", false],
    ['{"code":10,"error_subcode":2534022,"message":"outside of allowed window"}', "window_closed", false],
    ["(#4) Application request limit reached", "rate_limited", true],
  ])("classifies %s as %s", async (message, category, retryable) => {
    const { gateway } = setup(async () => ({ resultType: "failed", data: null, error: message, logId: "log_3" }))
    const error = await failure(() => gateway.sendDirectMessage("igsid_1", "Hi"))

    expect(error.category).toBe(category)
    expect(error.retryable).toBe(retryable)
  })

  it("marks a send that timed out as uncertain instead of retryable", async () => {
    const { gateway } = setup(async () => {
      throw Object.assign(new Error("fetch failed"), { code: "ETIMEDOUT" })
    })
    const error = await failure(() => gateway.sendDirectMessage("igsid_1", "Hi"))

    expect(error.uncertain).toBe(true)
    expect(error.retryable).toBe(false)
  })

  it("sends a private reply through the proxy, addressed by comment id and pinned to the account", async () => {
    const { gateway, proxyExecute, sessionExecute } = setup()
    const result = await gateway.sendPrivateCommentReply("c_42", "Here's the template: https://shop.example.com/template")

    expect(proxyExecute).toHaveBeenCalledWith({
      endpoint: "https://graph.instagram.com/v21.0/me/messages",
      method: "POST",
      connectedAccountId: "ca_owner",
      body: { recipient: { comment_id: "c_42" }, message: { text: "Here's the template: https://shop.example.com/template" } },
    })
    expect(sessionExecute).not.toHaveBeenCalled()
    expect(result).toEqual({ externalId: "mid_private_1", recipientId: "178900000000000099", logId: null })
  })

  it("reports a refused private reply as a permanent failure", async () => {
    const { gateway, proxyExecute } = setup()
    proxyExecute.mockResolvedValueOnce({
      status: 400,
      data: { error: { message: "This comment is invalid for a private reply", code: 10, error_subcode: 2534025 } },
    })
    const error = await failure(() => gateway.sendPrivateCommentReply("c_42", "Hi"))

    expect(error.category).toBe("private_reply_not_allowed")
    expect(error.retryable).toBe(false)
  })
})

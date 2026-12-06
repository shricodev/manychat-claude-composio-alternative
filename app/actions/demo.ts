"use server"

import { refresh } from "next/cache"
import { z } from "zod"
import { processEvent } from "@/lib/automations/engine"
import { SKIP_EXPLANATIONS } from "@/lib/automations/policies"
import { requireWorkspace } from "@/lib/auth/workspace"
import { simulateInteraction } from "@/lib/demo/simulate"
import { getWorkspaceConnection } from "@/lib/instagram/connection-service"
import { createInlineEngineDeps } from "@/lib/jobs/deps"
import { failed, ok, type ActionResult } from "./result"

const input = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("comment"),
    mediaId: z.uuid(),
    username: z.string().trim().max(30),
    text: z.string().trim().min(1, "Type the comment to simulate.").max(500),
  }),
  z.object({
    kind: z.literal("dm"),
    username: z.string().trim().max(30),
    text: z.string().trim().min(1, "Type the message to simulate.").max(500),
  }),
])

/**
 * Demo only: pretends a comment or DM just arrived and runs it through the real engine with the
 * simulated gateway. Refused outside the demo workspace.
 */
export async function simulateIncoming(raw: unknown): Promise<ActionResult<{ message: string }>> {
  const { db, workspace, isDemo } = await requireWorkspace()
  if (!isDemo) return failed("Simulated interactions are only available in the demo.")
  const parsed = input.safeParse(raw)
  if (!parsed.success) return failed(parsed.error.issues[0].message)
  const connection = await getWorkspaceConnection(db, workspace.id)
  if (!connection || connection.provider !== "demo" || connection.status !== "active") {
    return failed("Reconnect the demo account in Settings first.")
  }
  const eventId = await simulateInteraction(db, connection, { ...parsed.data, at: new Date() })
  const result = await processEvent(createInlineEngineDeps(db), eventId)
  refresh()
  if (result.status === "skipped") {
    return ok({ message: `Received. No reply was made: ${SKIP_EXPLANATIONS[result.reason].toLowerCase()}` })
  }
  if (result.status === "decided") {
    const message =
      result.outcome === "execute"
        ? "Received and answered automatically (simulated send)."
        : result.outcome === "review"
          ? "Received. A draft is waiting for your approval in the inbox."
          : result.outcome === "escalate"
            ? "Received and handed to you. It's in the inbox under Needs attention."
            : "Received. The assistant decided no reply was needed."
    return ok({ message })
  }
  return ok({ message: "Received." })
}

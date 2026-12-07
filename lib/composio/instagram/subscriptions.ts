import type { ComposioExecutor } from "../executor"
import { INSTAGRAM_TOOLS } from "../sessions"

/**
 * Subscribes the account to message delivery for the connected app. Instagram only opens the
 * 24-hour reply window for DMs that arrive while this subscription is on; without it every DM
 * reply is refused as "outside the allowed window". Safe to call again.
 */
export async function enableMessageDelivery(executor: ComposioExecutor): Promise<void> {
  await executor.execute(
    INSTAGRAM_TOOLS.enableWebhookSubscriptions,
    { subscribed_fields: ["messages"] },
    { write: true }
  )
}

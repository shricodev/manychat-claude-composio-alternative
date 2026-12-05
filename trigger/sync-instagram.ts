import { schedules, task } from "@trigger.dev/sdk"
import { handleSyncAll, handleSyncConnection } from "@/lib/jobs/handlers"
import { TASK_IDS } from "@/lib/jobs/queue"

const interval = Math.min(59, Math.max(1, Number(process.env.INSTAGRAM_SYNC_INTERVAL_MINUTES ?? 5) || 5))

export const syncInstagramConnection = task({
  id: TASK_IDS.syncConnection,
  retry: { maxAttempts: 2 },
  // Keeps the app well inside Instagram's per-account request limits.
  queue: { concurrencyLimit: 3 },
  run: async (payload: { connectionId: string }) => handleSyncConnection(payload.connectionId),
})

/** Instagram has no Composio triggers, so new comments and DMs are found by polling. */
export const syncInstagram = schedules.task({
  id: TASK_IDS.syncAll,
  cron: `*/${interval} * * * *`,
  run: async () => ({ connections: await handleSyncAll() }),
})

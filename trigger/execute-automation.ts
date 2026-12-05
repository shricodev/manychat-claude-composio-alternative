import { task } from "@trigger.dev/sdk"
import { handleExecuteAction } from "@/lib/jobs/handlers"
import { TASK_IDS } from "@/lib/jobs/queue"

export const executeAutomationAction = task({
  id: TASK_IDS.executeAction,
  // Never retried by the platform: a send whose outcome is unknown must not be repeated blindly.
  retry: { maxAttempts: 1 },
  queue: { concurrencyLimit: 5 },
  run: async (payload: { actionId: string }) => handleExecuteAction(payload.actionId),
})

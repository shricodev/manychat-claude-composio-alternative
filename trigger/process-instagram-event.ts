import { task } from "@trigger.dev/sdk"
import { handleProcessEvent } from "@/lib/jobs/handlers"
import { TASK_IDS } from "@/lib/jobs/queue"

export const processInstagramEvent = task({
  id: TASK_IDS.processEvent,
  // The engine schedules its own retries for temporary failures; a crashed run may be re-run
  // safely because the event is claimed with a conditional update.
  retry: { maxAttempts: 2 },
  queue: { concurrencyLimit: 5 },
  run: async (payload: { eventId: string }) => handleProcessEvent(payload.eventId),
})

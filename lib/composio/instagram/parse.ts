import type { z } from "zod"
import { InstagramError } from "@/lib/instagram/errors"

export function parseToolData<T extends z.ZodType>(
  schema: T,
  data: unknown,
  context: { tool: string; logId: string | null }
): z.infer<T> {
  const parsed = schema.safeParse(data)
  if (parsed.success) return parsed.data
  const issues = parsed.error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ")
  throw new InstagramError({
    category: "unknown",
    message: `Unexpected response from ${context.tool}: ${issues}`,
    logId: context.logId,
  })
}

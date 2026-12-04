import { Composio } from "@composio/core"
import { requireEnv } from "@/lib/config/env"

export type ComposioClient = Composio

let client: ComposioClient | undefined

export function getComposio(): ComposioClient {
  if (!client) {
    client = new Composio({ apiKey: requireEnv.composioApiKey() })
  }
  return client
}

/** Composio user ids are app-generated and stable; one per workspace. */
export function composioUserIdForWorkspace(workspaceId: string): string {
  return `workspace_${workspaceId}`
}

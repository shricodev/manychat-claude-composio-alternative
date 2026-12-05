import { ConfigError, features } from "@/lib/config/env"
import { createClaudeEngine } from "./claude"
import { createDemoEngine } from "./demo-engine"
import type { AiEngine } from "./types"

let claude: AiEngine | undefined
let demo: AiEngine | undefined

/**
 * Claude whenever an Anthropic key is configured. Without one, demo workspaces fall back to the
 * labelled keyword engine; live workspaces get a configuration error instead of pretend AI.
 */
export function resolveAiEngine(workspaceMode: "live" | "demo"): AiEngine {
  if (features().anthropic) {
    claude ??= createClaudeEngine()
    return claude
  }
  if (workspaceMode === "demo") {
    demo ??= createDemoEngine()
    return demo
  }
  throw new ConfigError("ANTHROPIC_API_KEY is not set. Add your Anthropic API key to enable Claude.")
}

export type { AiEngine } from "./types"

import "server-only"
import type { BuilderDraft, BuilderPost, BuilderResource, TemplateCard } from "@/components/automations/types"
import type { Database } from "@/db"
import type { ConnectionRow, WorkspaceRow } from "@/db/types"
import { listPostOptions } from "@/lib/instagram/media-queries"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { templateRequirements } from "./edit"
import type { ExecutionMode } from "./schema"
import { checkActivation } from "./service"
import { AUTOMATION_TEMPLATES, getTemplate } from "./templates"

export const TEMPLATE_CARDS: TemplateCard[] = AUTOMATION_TEMPLATES.map(({ key, name, summary, icon, asks }) => ({
  key,
  name,
  summary,
  icon,
  asks,
}))

export async function loadBuilderOptions(
  db: Database,
  workspaceId: string
): Promise<{ posts: BuilderPost[]; resources: BuilderResource[] }> {
  const [posts, knowledge] = await Promise.all([listPostOptions(db, workspaceId), loadKnowledge(db, workspaceId)])
  return {
    posts: posts.map((post) => ({ ...post, publishedAt: post.publishedAt.toISOString() })),
    resources: knowledge.resources.map(({ id, name, url }) => ({ id, name, url })),
  }
}

/** A template opened in the editor: an ordinary unsaved draft plus what it still needs. */
export function draftFromTemplate(key: string, selectedPostId: string | null, mode: ExecutionMode): BuilderDraft | null {
  const template = getTemplate(key)
  if (!template) return null
  const definition = structuredClone(template.definition)
  if (selectedPostId && definition.trigger === "comment") {
    definition.mediaScope = { type: "selected", mediaIds: [selectedPostId] }
  }
  return {
    id: null,
    name: template.automationName,
    description: template.description,
    instruction: null,
    templateKey: template.key,
    definition,
    mode,
    priority: 0,
    missing: templateRequirements(template),
  }
}

export function activationNotices(
  workspace: WorkspaceRow,
  connection: ConnectionRow | null,
  draft: BuilderDraft | null
): string[] {
  if (!draft) return []
  const { blockers, notices } = checkActivation(workspace, connection, draft.definition, draft.mode)
  return [...blockers, ...notices]
}

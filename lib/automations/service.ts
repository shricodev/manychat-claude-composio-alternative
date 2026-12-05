import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import type { Database } from "@/db"
import { automationVersions, automations, executions, media, resources } from "@/db/schema"
import type { AutomationRow, ConnectionRow, WorkspaceRow } from "@/db/types"
import { features } from "@/lib/config/env"
import { parseCapabilities } from "@/lib/instagram/capabilities"
import {
  automationDefinitionSchema,
  definitionSendsPrivateReplies,
  type AutomationDefinition,
  type ExecutionMode,
} from "./schema"

export interface AutomationInput {
  name: string
  description: string
  instruction?: string | null
  templateKey?: string | null
  definition: AutomationDefinition
  mode: ExecutionMode
  priority?: number
}

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: string }

export interface AutomationListItem extends AutomationRow {
  executionCount: number
  lastRunAt: Date | null
}

export async function listAutomations(db: Database, workspaceId: string): Promise<AutomationListItem[]> {
  const rows = await db
    .select()
    .from(automations)
    .where(and(eq(automations.workspaceId, workspaceId), isNull(automations.deletedAt)))
    .orderBy(desc(automations.priority), desc(automations.createdAt))
  if (rows.length === 0) return []
  const counts = await db
    .select({
      automationId: executions.automationId,
      count: sql<number>`count(*)::int`,
      last: sql<string | null>`max(${executions.createdAt})`,
    })
    .from(executions)
    .where(and(eq(executions.workspaceId, workspaceId), inArray(executions.outcome, ["execute", "review", "escalate"])))
    .groupBy(executions.automationId)
  const byId = new Map(counts.map((row) => [row.automationId, row]))
  return rows.map((row) => ({
    ...row,
    executionCount: byId.get(row.id)?.count ?? 0,
    lastRunAt: byId.get(row.id)?.last ? new Date(byId.get(row.id)!.last!) : null,
  }))
}

export async function getAutomation(db: Database, workspaceId: string, id: string): Promise<AutomationRow | null> {
  const [row] = await db
    .select()
    .from(automations)
    .where(and(eq(automations.id, id), eq(automations.workspaceId, workspaceId), isNull(automations.deletedAt)))
  return row ?? null
}

/** Checks the definition's shape and that every post and link it names belongs to this workspace. */
async function validateInput(db: Database, workspaceId: string, input: AutomationInput): Promise<ServiceResult<AutomationDefinition>> {
  const name = input.name.trim()
  if (name.length === 0) return { ok: false, error: "Give the automation a name." }
  const parsed = automationDefinitionSchema.safeParse(input.definition)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "This automation is not valid." }
  const definition = parsed.data

  if (definition.resourceIds.length > 0) {
    const owned = await db
      .select({ id: resources.id })
      .from(resources)
      .where(and(eq(resources.workspaceId, workspaceId), inArray(resources.id, definition.resourceIds)))
    if (owned.length !== new Set(definition.resourceIds).size) {
      return { ok: false, error: "One of the links this automation shares no longer exists. Choose another." }
    }
  }
  if (definition.mediaScope.type === "selected") {
    const owned = await db
      .select({ id: media.id })
      .from(media)
      .where(and(eq(media.workspaceId, workspaceId), inArray(media.id, definition.mediaScope.mediaIds)))
    if (owned.length !== new Set(definition.mediaScope.mediaIds).size) {
      return { ok: false, error: "One of the selected posts could not be found. Choose it again." }
    }
  }
  return { ok: true, value: definition }
}

export async function createAutomation(db: Database, workspaceId: string, input: AutomationInput): Promise<ServiceResult<AutomationRow>> {
  const validated = await validateInput(db, workspaceId, input)
  if (!validated.ok) return validated
  const [row] = await db
    .insert(automations)
    .values({
      workspaceId,
      name: input.name.trim().slice(0, 80),
      description: input.description.trim().slice(0, 300),
      instruction: input.instruction?.trim() || null,
      templateKey: input.templateKey ?? null,
      triggerType: validated.value.trigger,
      definition: validated.value,
      mode: input.mode,
      priority: input.priority ?? 0,
      status: "draft",
    })
    .returning()
  await snapshot(db, row)
  return { ok: true, value: row }
}

/**
 * Saves edits. Anything that changes behaviour (the definition or the mode) publishes a new
 * version, so earlier executions still point at the configuration they actually ran with.
 */
export async function updateAutomation(
  db: Database,
  workspaceId: string,
  id: string,
  input: AutomationInput
): Promise<ServiceResult<AutomationRow>> {
  const existing = await getAutomation(db, workspaceId, id)
  if (!existing) return { ok: false, error: "This automation no longer exists." }
  const validated = await validateInput(db, workspaceId, input)
  if (!validated.ok) return validated
  const behaviourChanged =
    JSON.stringify(existing.definition) !== JSON.stringify(validated.value) || existing.mode !== input.mode
  const [row] = await db
    .update(automations)
    .set({
      name: input.name.trim().slice(0, 80),
      description: input.description.trim().slice(0, 300),
      triggerType: validated.value.trigger,
      definition: validated.value,
      mode: input.mode,
      priority: input.priority ?? existing.priority,
      version: behaviourChanged ? existing.version + 1 : existing.version,
    })
    .where(eq(automations.id, existing.id))
    .returning()
  if (behaviourChanged) await snapshot(db, row)
  return { ok: true, value: row }
}

async function snapshot(db: Database, row: AutomationRow) {
  await db
    .insert(automationVersions)
    .values({ automationId: row.id, version: row.version, name: row.name, mode: row.mode, definition: row.definition })
    .onConflictDoNothing()
}

export interface ActivationCheck {
  /** Reasons the automation cannot be switched on. */
  blockers: string[]
  /** Things worth knowing that do not prevent activation. */
  notices: string[]
}

export function checkActivation(
  workspace: WorkspaceRow,
  connection: ConnectionRow | null,
  definition: AutomationDefinition,
  mode: ExecutionMode
): ActivationCheck {
  const blockers: string[] = []
  const notices: string[] = []
  if (!connection || connection.status === "disconnected" || connection.status === "pending") {
    blockers.push("Connect Instagram before switching this on.")
    return { blockers, notices }
  }
  if (connection.status !== "active") {
    blockers.push("Your Instagram connection needs attention. Reconnect it before switching this on.")
    return { blockers, notices }
  }
  if (workspace.mode === "live" && !features().anthropic) {
    blockers.push("Claude is not configured for this deployment, so replies cannot be generated yet.")
  }
  const capabilities = parseCapabilities(connection.capabilities)
  const types = new Set(definition.actions.map((action) => action.type))
  if (definition.trigger === "comment") {
    if (capabilities.readComments === "missing") {
      blockers.push("This connection doesn't have permission to read your Instagram comments.")
    }
    if (types.has("public_comment_reply") && capabilities.replyToComments === "missing") {
      blockers.push("This connection doesn't have permission to reply to Instagram comments.")
    }
    if (definitionSendsPrivateReplies(definition)) {
      if (capabilities.privateReplies === "missing") {
        blockers.push(
          "Sending a private reply to a commenter is not available for this Instagram connection. It needs Instagram's messaging permission, which the application administrator has to enable."
        )
      } else if (capabilities.privateReplies === "unverified" && mode === "auto") {
        notices.push(
          "Private replies haven't been confirmed for this account yet, so the first one will wait for your approval. After it sends successfully, they go out automatically."
        )
      }
    }
  } else {
    if (capabilities.readMessages === "missing") {
      blockers.push("This connection doesn't have permission to read your Instagram messages.")
    }
    if (types.has("dm_reply") && capabilities.sendMessages === "missing") {
      blockers.push("This connection doesn't have permission to send Instagram messages.")
    }
  }
  if (workspace.automationPaused) notices.push("Automations are paused, so nothing will be sent until you resume them.")
  return { blockers, notices }
}

export async function activateAutomation(
  db: Database,
  workspace: WorkspaceRow,
  connection: ConnectionRow | null,
  id: string
): Promise<ServiceResult<AutomationRow>> {
  const existing = await getAutomation(db, workspace.id, id)
  if (!existing) return { ok: false, error: "This automation no longer exists." }
  const { blockers } = checkActivation(workspace, connection, existing.definition, existing.mode)
  if (blockers.length > 0) return { ok: false, error: blockers[0] }
  // The boundary moves to now on every activation, so nothing received while it was off is replayed.
  const [row] = await db
    .update(automations)
    .set({ status: "active", activatedAt: new Date() })
    .where(eq(automations.id, existing.id))
    .returning()
  return { ok: true, value: row }
}

export async function pauseAutomation(db: Database, workspaceId: string, id: string): Promise<ServiceResult<AutomationRow>> {
  const [row] = await db
    .update(automations)
    .set({ status: "paused" })
    .where(and(eq(automations.id, id), eq(automations.workspaceId, workspaceId), isNull(automations.deletedAt)))
    .returning()
  return row ? { ok: true, value: row } : { ok: false, error: "This automation no longer exists." }
}

export async function setAutomationMode(
  db: Database,
  workspaceId: string,
  id: string,
  mode: ExecutionMode
): Promise<ServiceResult<AutomationRow>> {
  const existing = await getAutomation(db, workspaceId, id)
  if (!existing) return { ok: false, error: "This automation no longer exists." }
  if (existing.mode === mode) return { ok: true, value: existing }
  const [row] = await db
    .update(automations)
    .set({ mode, version: existing.version + 1 })
    .where(eq(automations.id, existing.id))
    .returning()
  await snapshot(db, row)
  return { ok: true, value: row }
}

/** Soft delete: the row stays so past executions still show which automation ran. */
export async function deleteAutomation(db: Database, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(automations)
    .set({ status: "paused", deletedAt: new Date() })
    .where(and(eq(automations.id, id), eq(automations.workspaceId, workspaceId), isNull(automations.deletedAt)))
    .returning({ id: automations.id })
  return rows.length > 0
}

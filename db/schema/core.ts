import { boolean, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core"
import type { WorkspaceSettings } from "@/lib/workspace/settings"

export const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
export const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

/** Application users. `id` is the Supabase auth user id for real accounts. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
})

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull().default("My workspace"),
    mode: text("mode").$type<"live" | "demo">().notNull().default("live"),
    /** Global AI switch. Checked again immediately before every automated Instagram write. */
    automationPaused: boolean("automation_paused").notNull().default(false),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
    settings: jsonb("settings").$type<WorkspaceSettings>().notNull().default({} as WorkspaceSettings),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("workspaces_owner_idx").on(table.ownerId)]
)

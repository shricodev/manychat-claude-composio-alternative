import { boolean, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core"
import { createdAt, updatedAt, workspaces } from "./core"

export const businessProfiles = pgTable("business_profiles", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull().default(""),
  description: text("description").notNull().default(""),
  website: text("website").notNull().default(""),
  contact: text("contact").notNull().default(""),
  hours: text("hours").notNull().default(""),
  offerings: text("offerings").notNull().default(""),
  policies: text("policies").notNull().default(""),
  updatedAt: updatedAt(),
})

export const faqs = pgTable(
  "faqs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("faqs_workspace_idx").on(table.workspaceId)]
)

/** Approved links. Automations reference these by id; the assistant never writes a URL itself. */
export const resources = pgTable(
  "resources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("resources_workspace_idx").on(table.workspaceId)]
)

export type VoiceTone = "friendly" | "casual" | "professional" | "enthusiastic" | "minimal"
export type EmojiUsage = "none" | "sparingly" | "often"
export type ResponseLength = "short" | "medium" | "detailed"

export const brandVoices = pgTable("brand_voices", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  tone: text("tone").$type<VoiceTone>().notNull().default("friendly"),
  customInstructions: text("custom_instructions").notNull().default(""),
  exampleReplies: jsonb("example_replies").$type<string[]>().notNull().default([]),
  emojiUsage: text("emoji_usage").$type<EmojiUsage>().notNull().default("sparingly"),
  responseLength: text("response_length").$type<ResponseLength>().notNull().default("short"),
  language: text("language").notNull().default("English"),
  addressByName: boolean("address_by_name").notNull().default(false),
  updatedAt: updatedAt(),
})

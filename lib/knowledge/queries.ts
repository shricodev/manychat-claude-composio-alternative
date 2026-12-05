import { asc, eq } from "drizzle-orm"
import type { Executor } from "@/db"
import { brandVoices, businessProfiles, faqs, resources } from "@/db/schema"

export type BusinessProfile = typeof businessProfiles.$inferSelect
export type Faq = typeof faqs.$inferSelect
export type Resource = typeof resources.$inferSelect
export type BrandVoice = typeof brandVoices.$inferSelect

export interface KnowledgeBase {
  profile: BusinessProfile
  faqs: Faq[]
  resources: Resource[]
  voice: BrandVoice
}

function emptyProfile(workspaceId: string): BusinessProfile {
  return {
    workspaceId,
    name: "",
    description: "",
    website: "",
    contact: "",
    hours: "",
    offerings: "",
    policies: "",
    updatedAt: new Date(),
  }
}

function defaultVoice(workspaceId: string): BrandVoice {
  return {
    workspaceId,
    tone: "friendly",
    customInstructions: "",
    exampleReplies: [],
    emojiUsage: "sparingly",
    responseLength: "short",
    language: "English",
    addressByName: false,
    updatedAt: new Date(),
  }
}

export async function loadKnowledge(db: Executor, workspaceId: string): Promise<KnowledgeBase> {
  const [profileRows, faqRows, resourceRows, voiceRows] = await Promise.all([
    db.select().from(businessProfiles).where(eq(businessProfiles.workspaceId, workspaceId)),
    db.select().from(faqs).where(eq(faqs.workspaceId, workspaceId)).orderBy(asc(faqs.createdAt)),
    db.select().from(resources).where(eq(resources.workspaceId, workspaceId)).orderBy(asc(resources.createdAt)),
    db.select().from(brandVoices).where(eq(brandVoices.workspaceId, workspaceId)),
  ])
  return {
    profile: profileRows[0] ?? emptyProfile(workspaceId),
    faqs: faqRows,
    resources: resourceRows,
    voice: voiceRows[0] ?? defaultVoice(workspaceId),
  }
}

export type BusinessProfileInput = Pick<
  BusinessProfile,
  "name" | "description" | "website" | "contact" | "hours" | "offerings" | "policies"
>

export async function saveBusinessProfile(
  db: Executor,
  workspaceId: string,
  input: Partial<BusinessProfileInput>
) {
  await db
    .insert(businessProfiles)
    .values({ workspaceId, ...input })
    .onConflictDoUpdate({ target: businessProfiles.workspaceId, set: { ...input, updatedAt: new Date() } })
}

export type BrandVoiceInput = Pick<
  BrandVoice,
  | "tone"
  | "customInstructions"
  | "exampleReplies"
  | "emojiUsage"
  | "responseLength"
  | "language"
  | "addressByName"
>

export async function saveBrandVoice(db: Executor, workspaceId: string, input: Partial<BrandVoiceInput>) {
  await db
    .insert(brandVoices)
    .values({ workspaceId, ...input })
    .onConflictDoUpdate({ target: brandVoices.workspaceId, set: { ...input, updatedAt: new Date() } })
}

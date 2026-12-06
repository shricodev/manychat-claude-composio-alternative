import type { Metadata } from "next"
import { Suspense } from "react"
import { FaqList, ResourceList } from "@/components/knowledge/entry-lists"
import { ProfileForm } from "@/components/knowledge/profile-form"
import { VoiceForm } from "@/components/knowledge/voice-form"
import { PageBody, PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { loadKnowledge } from "@/lib/knowledge/queries"
import { loadShell } from "@/lib/workspace/shell"

export const metadata: Metadata = { title: "Knowledge" }

const TABS = ["business", "questions", "links", "voice"] as const

async function Knowledge({ searchParams }: { searchParams: PageProps<"/knowledge">["searchParams"] }) {
  const { db, workspace } = await loadShell()
  const params = await searchParams
  const requested = typeof params.tab === "string" ? params.tab : ""
  const tab = TABS.includes(requested as (typeof TABS)[number]) ? requested : "business"
  const { profile, faqs, resources, voice } = await loadKnowledge(db, workspace.id)
  return (
    <Tabs defaultValue={tab} className="gap-6">
      <TabsList>
        <TabsTrigger value="business">Business profile</TabsTrigger>
        <TabsTrigger value="questions">
          Questions <span className="text-muted-foreground tabular-nums">{faqs.length}</span>
        </TabsTrigger>
        <TabsTrigger value="links">
          Links <span className="text-muted-foreground tabular-nums">{resources.length}</span>
        </TabsTrigger>
        <TabsTrigger value="voice">Brand voice</TabsTrigger>
      </TabsList>
      <TabsContent value="business">
        <ProfileForm
          key={profile.updatedAt.getTime()}
          initial={{
            name: profile.name,
            description: profile.description,
            website: profile.website,
            contact: profile.contact,
            hours: profile.hours,
            offerings: profile.offerings,
            policies: profile.policies,
          }}
        />
      </TabsContent>
      <TabsContent value="questions">
        <FaqList faqs={faqs.map(({ id, question, answer }) => ({ id, question, answer }))} />
      </TabsContent>
      <TabsContent value="links">
        <ResourceList resources={resources.map(({ id, name, url, description }) => ({ id, name, url, description }))} />
      </TabsContent>
      <TabsContent value="voice">
        <VoiceForm
          initial={{
            tone: voice.tone,
            customInstructions: voice.customInstructions,
            exampleReplies: voice.exampleReplies,
            emojiUsage: voice.emojiUsage,
            responseLength: voice.responseLength,
            language: voice.language,
            addressByName: voice.addressByName,
          }}
        />
      </TabsContent>
    </Tabs>
  )
}

export default function KnowledgePage({ searchParams }: PageProps<"/knowledge">) {
  return (
    <PageBody>
      <PageHeader
        title="Knowledge"
        description="What the assistant knows about your business and how it should sound. It only uses what you save here."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <Knowledge searchParams={searchParams} />
      </Suspense>
    </PageBody>
  )
}

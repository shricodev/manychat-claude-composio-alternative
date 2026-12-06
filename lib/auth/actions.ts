"use server"

import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"
import { getDb } from "@/db"
import { users, workspaces } from "@/db/schema"
import { features } from "@/lib/config/env"
import { DEMO_ACCOUNT, seedDemoWorkspace } from "@/lib/demo/seed"
import { log } from "@/lib/log"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { DEMO_COOKIE, DEMO_COOKIE_MAX_AGE, createDemoToken, verifyDemoToken } from "./demo-session"
import { getSession } from "./session"

export interface AuthFormState {
  error?: string
  notice?: string
}

const credentials = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Use a password with at least 8 characters."),
})

export async function signIn(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  if (!features().supabase) return { error: "Sign-in is not configured for this deployment." }
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") })
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error) return { error: "That email and password don't match an account." }
  await clearDemoCookie()
  redirect("/overview")
}

export async function signUp(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  if (!features().supabase) return { error: "Sign-up is not configured for this deployment." }
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") })
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.auth.signUp(parsed.data)
  if (error) {
    log.warn("auth.sign_up_failed", { code: error.code ?? null })
    return { error: "We couldn't create that account. Try a different email or password." }
  }
  if (!data.session) return { notice: "Check your inbox to confirm your email, then sign in." }
  await clearDemoCookie()
  redirect("/onboarding")
}

export async function signOut(): Promise<void> {
  const session = await getSession()
  if (session && !session.isDemo && features().supabase) {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut()
  }
  await clearDemoCookie()
  redirect("/")
}

async function clearDemoCookie() {
  const cookieStore = await cookies()
  cookieStore.delete(DEMO_COOKIE)
}

/**
 * Opens the demo: a private, seeded workspace for this visitor with a simulated Instagram account.
 * Returning visitors go back to the workspace they already have.
 */
export async function startDemo(): Promise<void> {
  if (!features().demo) redirect("/sign-in")
  const cookieStore = await cookies()
  const db = await getDb()
  const existing = verifyDemoToken(cookieStore.get(DEMO_COOKIE)?.value)
  if (existing) {
    const [workspace] = await db.select().from(workspaces).where(eq(workspaces.ownerId, existing))
    if (workspace) redirect(workspace.onboardingCompletedAt ? "/overview" : "/onboarding")
  }

  const userId = randomUUID()
  await db.insert(users).values({ id: userId, isDemo: true })
  const [workspace] = await db
    .insert(workspaces)
    .values({ ownerId: userId, mode: "demo", name: DEMO_ACCOUNT.businessName })
    .returning()
  await seedDemoWorkspace(db, workspace.id)
  cookieStore.set(DEMO_COOKIE, createDemoToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DEMO_COOKIE_MAX_AGE,
  })
  log.info("demo.started", { workspaceId: workspace.id })
  redirect("/onboarding")
}

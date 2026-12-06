import "server-only"
import { cache } from "react"
import { io } from "next/cache"
import { cookies } from "next/headers"
import { features } from "@/lib/config/env"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { DEMO_COOKIE, verifyDemoToken } from "./demo-session"

export interface Session {
  userId: string
  email: string | null
  isDemo: boolean
}

/** The signed-in user for this request: a Supabase account, or a visitor exploring the demo. */
export const getSession = cache(async (): Promise<Session | null> => {
  // Everything behind a session is per-request: keep it out of every prerender, including
  // the runtime prerenders that partial prefetching runs with cookies available.
  await io()
  const enabled = features()
  if (enabled.supabase) {
    const supabase = await createSupabaseServerClient()
    const { data } = await supabase.auth.getUser()
    if (data.user) return { userId: data.user.id, email: data.user.email ?? null, isDemo: false }
  }
  if (enabled.demo) {
    const cookieStore = await cookies()
    const userId = verifyDemoToken(cookieStore.get(DEMO_COOKIE)?.value)
    if (userId) return { userId, email: null, isDemo: true }
  }
  return null
})

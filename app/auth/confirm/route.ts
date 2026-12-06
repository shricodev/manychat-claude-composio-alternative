import type { EmailOtpType } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"
import { features } from "@/lib/config/env"
import { createSupabaseServerClient } from "@/lib/supabase/server"

const TYPES: ReadonlySet<string> = new Set(["signup", "email", "magiclink", "recovery", "invite", "email_change"])

/** Completes the email confirmation link Supabase sends after sign-up. */
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash")
  const type = request.nextUrl.searchParams.get("type")
  const failed = new URL("/sign-in?error=confirm", request.nextUrl.origin)
  if (!features().supabase || !tokenHash || !type || !TYPES.has(type)) return NextResponse.redirect(failed)
  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash })
  if (error) return NextResponse.redirect(failed)
  // Always lands on a fixed in-app page: the link never decides where the user is sent.
  return NextResponse.redirect(new URL("/onboarding", request.nextUrl.origin))
}

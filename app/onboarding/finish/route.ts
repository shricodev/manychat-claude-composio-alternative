import { eq } from "drizzle-orm"
import { NextResponse, type NextRequest } from "next/server"
import { workspaces } from "@/db/schema"
import { getWorkspaceContext } from "@/lib/auth/workspace"

/** Marks setup as finished for the signed-in owner and opens the dashboard. */
export async function GET(request: NextRequest) {
  const context = await getWorkspaceContext()
  if (!context) return NextResponse.redirect(new URL("/sign-in", request.nextUrl.origin))
  if (!context.workspace.onboardingCompletedAt) {
    await context.db
      .update(workspaces)
      .set({ onboardingCompletedAt: new Date() })
      .where(eq(workspaces.id, context.workspace.id))
  }
  return NextResponse.redirect(new URL("/overview", request.nextUrl.origin))
}

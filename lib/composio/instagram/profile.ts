import type { IgProfile } from "@/lib/instagram/types"
import type { ComposioExecutor } from "../executor"
import { INSTAGRAM_TOOLS } from "../sessions"
import { parseToolData } from "./parse"
import { profileSchema } from "./schemas"

const PROFILE_FIELDS =
  "id,user_id,username,name,account_type,profile_picture_url,followers_count,media_count"

export async function getInstagramProfile(executor: ComposioExecutor): Promise<IgProfile> {
  const tool = INSTAGRAM_TOOLS.getUserInfo
  const { data, logId } = await executor.execute(tool, { fields: PROFILE_FIELDS }, { write: false })
  const profile = parseToolData(profileSchema, data, { tool, logId })
  const appScopedId = profile.id ?? profile.user_id
  const userId = profile.user_id ?? profile.id
  if (!appScopedId || !userId) {
    throw new Error("Instagram did not return an account id for the connected profile.")
  }
  return {
    id: appScopedId,
    userId,
    username: profile.username,
    name: profile.name ?? null,
    accountType: profile.account_type ?? null,
    profilePictureUrl: profile.profile_picture_url ?? null,
    followersCount: profile.followers_count ?? null,
    mediaCount: profile.media_count ?? null,
  }
}

const PROFESSIONAL_ACCOUNT_TYPES = new Set(["BUSINESS", "MEDIA_CREATOR", "CREATOR"])

/** Instagram's API only serves Business and Creator accounts. */
export function isProfessionalAccount(accountType: string | null): boolean {
  if (!accountType) return true
  return PROFESSIONAL_ACCOUNT_TYPES.has(accountType.toUpperCase())
}

"use client"

import { ChevronsUpDown, Link2, RefreshCw } from "lucide-react"
import Link from "next/link"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { LogoMark } from "@/components/shared/logo"
import { StatusPill, type Tone } from "@/components/shared/status-pill"
import { UserAvatar } from "@/components/shared/user-avatar"

export interface AccountSummary {
  username: string | null
  displayName: string | null
  pictureUrl: string | null
  statusLabel: string
  statusDescription: string
  tone: Tone
  needsReconnect: boolean
  connected: boolean
}

export function AccountMenu({ account }: { account: AccountSummary }) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" aria-label="Instagram account">
              {account.connected ? (
                <UserAvatar name={account.username} src={account.pictureUrl} className="size-8 rounded-lg" />
              ) : (
                <LogoMark className="size-8" />
              )}
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-medium">
                  {account.connected ? `@${account.username}` : "No Instagram account"}
                </span>
                <StatusPill tone={account.tone} className="font-normal text-muted-foreground">
                  {account.statusLabel}
                </StatusPill>
              </div>
              <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" aria-hidden />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel className="font-normal">
              <p className="text-sm font-medium">
                {account.connected ? (account.displayName ?? `@${account.username}`) : "Instagram"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{account.statusDescription}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings#instagram">
                <Link2 aria-hidden />
                Connection details
              </Link>
            </DropdownMenuItem>
            {account.needsReconnect || !account.connected ? (
              <DropdownMenuItem asChild>
                <Link href="/settings#instagram">
                  <RefreshCw aria-hidden />
                  {account.connected ? "Reconnect Instagram" : "Connect Instagram"}
                </Link>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

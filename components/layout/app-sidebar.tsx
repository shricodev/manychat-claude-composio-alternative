"use client"

import {
  BookOpen,
  Clapperboard,
  History,
  Inbox,
  LayoutDashboard,
  Settings,
  Zap,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Suspense, type ReactNode } from "react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
}

const NAV: NavItem[] = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/automations", label: "Automations", icon: Zap },
  { href: "/posts", label: "Posts & Reels", icon: Clapperboard },
  { href: "/knowledge", label: "Knowledge", icon: BookOpen },
  { href: "/activity", label: "Activity", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
]

function NavList({ pathname, inboxBadge }: { pathname: string | null; inboxBadge: ReactNode }) {
  const { isMobile, setOpenMobile } = useSidebar()
  return (
    <SidebarMenu>
      {NAV.map((item) => {
        const active = pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`))
        return (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  if (isMobile) setOpenMobile(false)
                }}
              >
                <item.icon aria-hidden />
                <span>{item.label}</span>
              </Link>
            </SidebarMenuButton>
            {item.href === "/inbox" ? inboxBadge : null}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

function ActiveNavList({ inboxBadge }: { inboxBadge: ReactNode }) {
  return <NavList pathname={usePathname()} inboxBadge={inboxBadge} />
}

export function AppSidebar({
  account,
  inboxBadge,
  footer,
}: {
  account: ReactNode
  inboxBadge: ReactNode
  footer: ReactNode
}) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>{account}</SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            {/* The pathname is unknown while a page with a dynamic segment prerenders. */}
            <Suspense fallback={<NavList pathname={null} inboxBadge={inboxBadge} />}>
              <ActiveNavList inboxBadge={inboxBadge} />
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>{footer}</SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export function InboxBadge({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <SidebarMenuBadge aria-label={`${count} need your attention`}>{count > 99 ? "99+" : count}</SidebarMenuBadge>
  )
}

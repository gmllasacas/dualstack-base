"use client";

import * as React from "react";
import Link from "next/link";
import {
  BarChart3Icon,
  BriefcaseIcon,
  GalleryVerticalEndIcon,
  LayoutDashboardIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { NavMain, type NavItem } from "@/components/nav-main";
import { NavUser } from "@/components/nav-user";
import { useAuth } from "@/components/providers/auth-provider";
import { messages } from "@/lib/i18n/messages";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";

const ALL_NAV_ITEMS: NavItem[] = [
  {
    title: messages.nav.dashboard,
    url: "/dashboard",
    icon: <LayoutDashboardIcon />,
  },
  {
    title: messages.nav.clients,
    url: "/clients",
    icon: <BriefcaseIcon />,
    permission: "clients:read",
  },
  {
    title: messages.nav.users,
    url: "/users",
    icon: <UsersIcon />,
    permission: "users:read",
  },
  {
    title: messages.nav.roles,
    url: "/roles",
    icon: <ShieldCheckIcon />,
    permission: "roles:read",
  },
  {
    title: messages.nav.auditLogs,
    url: "/audit-logs",
    icon: <ScrollTextIcon />,
    permission: "audit:read",
  },
  {
    title: messages.nav.reports,
    url: "/reports",
    icon: <BarChart3Icon />,
    permission: "reports:read",
  },
];

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { hasPermission } = useAuth();

  const visibleItems = React.useMemo(
    () =>
      ALL_NAV_ITEMS.filter(
        (item) => !item.permission || hasPermission(item.permission)
      ),
    [hasPermission]
  );

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/dashboard" />}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <GalleryVerticalEndIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">
                  {messages.appName}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {messages.adminConsole}
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain label={messages.nav.platform} items={visibleItems} />
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

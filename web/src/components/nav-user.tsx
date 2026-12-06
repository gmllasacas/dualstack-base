"use client";

import Link from "next/link";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  ChevronsUpDownIcon,
  LogOutIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldCheckIcon,
  UserIcon,
  UsersIcon,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { resolveApiAssetUrl } from "@/lib/api/client";
import { messages } from "@/lib/i18n/messages";

export function NavUser() {
  const { isMobile } = useSidebar();
  const { user, logout, hasPermission } = useAuth();

  if (!user) return null;

  const canUsers = hasPermission("users:read");
  const canRoles = hasPermission("roles:read");
  const canAudit = hasPermission("audit:read");
  const canConfig = hasPermission("configuration:read");
  const hasAdminItems = canUsers || canRoles || canAudit || canConfig;

  const fullName = `${user.firstName} ${user.lastName}`.trim() || user.email;
  const initials = `${user.firstName?.[0] ?? ""}${user.lastName?.[0] ?? ""}`
    .toUpperCase() || user.email[0]?.toUpperCase() || "U";
  const avatarSrc = resolveApiAssetUrl(user.avatarUrl) ?? undefined;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton size="lg" className="aria-expanded:bg-muted" />
            }
          >
            <Avatar className="size-8 rounded-lg">
              {avatarSrc ? <AvatarImage src={avatarSrc} alt={fullName} /> : null}
              <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{fullName}</span>
              <span className="truncate text-xs text-muted-foreground">
                {user.email}
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <Avatar className="size-8 rounded-lg">
                    {avatarSrc ? (
                      <AvatarImage src={avatarSrc} alt={fullName} />
                    ) : null}
                    <AvatarFallback className="rounded-lg">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{fullName}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </span>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem render={<Link href="/profile" />}>
                <UserIcon />
                {messages.nav.profile}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {hasAdminItems ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {canUsers ? (
                    <DropdownMenuItem render={<Link href="/users" />}>
                      <UsersIcon />
                      {messages.nav.users}
                    </DropdownMenuItem>
                  ) : null}
                  {canRoles ? (
                    <DropdownMenuItem render={<Link href="/roles" />}>
                      <ShieldCheckIcon />
                      {messages.nav.roles}
                    </DropdownMenuItem>
                  ) : null}
                  {canAudit ? (
                    <DropdownMenuItem render={<Link href="/audit-logs" />}>
                      <ScrollTextIcon />
                      {messages.nav.auditLogs}
                    </DropdownMenuItem>
                  ) : null}
                  {canConfig ? (
                    <DropdownMenuItem render={<Link href="/configuration" />}>
                      <SettingsIcon />
                      {messages.nav.configuration}
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuGroup>
              </>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void logout()}>
              <LogOutIcon />
              {messages.nav.logout}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangleIcon } from "lucide-react";
import { AppSidebar } from "@/components/app-sidebar";
import { useAuth } from "@/components/providers/auth-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { usePublicConfiguration } from "@/hooks/use-public-configuration";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { messages } from "@/lib/i18n/messages";

const ROUTE_TITLES: Record<string, string> = {
  "/dashboard": messages.nav.dashboard,
  "/users": messages.nav.users,
  "/roles": messages.nav.roles,
  "/clients": messages.nav.clients,
  "/audit-logs": messages.nav.auditLogs,
  "/reports": messages.nav.reports,
  "/configuration": messages.nav.configuration,
  "/profile": messages.nav.profile,
};

export default function AppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { isLoading, isAuthenticated } = useAuth();
  const { config } = usePublicConfiguration();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen w-full">
        <div className="hidden w-64 shrink-0 border-r p-4 md:flex md:flex-col md:gap-4">
          <Skeleton className="h-10 w-full" />
          <div className="space-y-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        </div>
        <div className="flex flex-1 flex-col">
          <div className="flex h-14 items-center justify-between border-b px-4">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
          <div className="flex-1 space-y-4 p-6">
            <Skeleton className="h-8 w-48" />
            <div className="grid gap-4 md:grid-cols-4">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
            <Skeleton className="h-64 w-full" />
          </div>
        </div>
      </div>
    );
  }

  const pageTitle = ROUTE_TITLES[pathname] ?? (config.siteTitle || messages.appName);

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
          <div className="flex items-center gap-2">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-auto"
            />
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbPage>{pageTitle}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
          <ThemeToggle />
        </header>
        {config.systemMaintenanceMode === "true" &&
        config.systemMaintenanceMessage ? (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-800 dark:text-amber-200"
          >
            <AlertTriangleIcon className="size-4 shrink-0" />
            <span>{config.systemMaintenanceMessage}</span>
          </div>
        ) : null}
        <main className="flex flex-1 flex-col gap-4 p-4 md:p-6">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}

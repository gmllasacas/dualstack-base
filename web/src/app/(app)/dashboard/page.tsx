"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ActivityIcon,
  ArrowRightIcon,
  BarChart3Icon,
  BriefcaseIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { Can } from "@/components/auth/can";
import { useAuth } from "@/components/providers/auth-provider";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { useDateFormatter } from "@/hooks/use-date-formatter";
import { apiPaginatedRequest, apiRequest } from "@/lib/api/client";
import type {
  AuditLogItem,
  ClientItem,
  ReportSummary,
  RoleItem,
} from "@/lib/api/types";
import { formatMessage, messages } from "@/lib/i18n/messages";

const chartConfig = {
  count: {
    label: messages.reports.eventsLabel,
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { formatDateTime } = useDateFormatter();

  const dateRange = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    return {
      from: from.toISOString(),
      to: to.toISOString(),
    };
  }, []);

  const canReports = hasPermission("reports:read");
  const canClients = hasPermission("clients:read");
  const canAudit = hasPermission("audit:read");
  const canRoles = hasPermission("roles:read");

  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: async () => {
      const res = await apiRequest<ReportSummary>("/reports/summary", {
        method: "GET",
        query: dateRange,
      });
      return res.data;
    },
    enabled: canReports,
  });

  const clientsQuery = useQuery({
    queryKey: ["dashboard-clients"],
    queryFn: () =>
      apiPaginatedRequest<ClientItem>("/clients", {
        method: "GET",
        query: { page: 1, limit: 5, sortBy: "createdAt", sortOrder: "desc" },
      }),
    enabled: canClients,
  });

  const auditQuery = useQuery({
    queryKey: ["dashboard-audit"],
    queryFn: () =>
      apiPaginatedRequest<AuditLogItem>("/audit-logs", {
        method: "GET",
        query: { page: 1, limit: 5, sortOrder: "desc" },
      }),
    enabled: canAudit,
  });

  const rolesQuery = useQuery({
    queryKey: ["dashboard-roles"],
    queryFn: () =>
      apiPaginatedRequest<RoleItem>("/roles", {
        method: "GET",
        query: { page: 1, limit: 1 },
      }),
    enabled: canRoles,
  });

  const displayName = user
    ? `${user.firstName} ${user.lastName}`.trim() || user.email
    : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {formatMessage(messages.dashboard.welcome, { name: displayName })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.dashboard.overview}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(user?.roles ?? []).map((role) => (
            <Badge key={role} variant="secondary">
              {role}
            </Badge>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Can permission="reports:read">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription>{messages.reports.totalUsers}</CardDescription>
              <UsersIcon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                <div className="text-2xl font-bold">
                  {summaryQuery.data?.users.total ?? 0}
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {messages.reports.activeUsers}:{" "}
                {summaryQuery.isLoading
                  ? "..."
                  : summaryQuery.data?.users.active ?? 0}
              </p>
            </CardContent>
          </Card>
        </Can>

        <Can permission="clients:read">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription>
                {messages.dashboard.totalClients}
              </CardDescription>
              <BriefcaseIcon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {clientsQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                <div className="text-2xl font-bold">
                  {clientsQuery.data?.meta.total ?? 0}
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {messages.clients.title}
              </p>
            </CardContent>
          </Card>
        </Can>

        <Can permission="roles:read">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription>{messages.users.roles}</CardDescription>
              <ShieldCheckIcon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {rolesQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                <div className="text-2xl font-bold">
                  {rolesQuery.data?.meta.total ?? 0}
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {messages.roles.title}
              </p>
            </CardContent>
          </Card>
        </Can>

        <Can permission="reports:read">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardDescription>{messages.reports.auditEvents}</CardDescription>
              <ActivityIcon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                <div className="text-2xl font-bold">
                  {summaryQuery.data?.audit.totalEvents ?? 0}
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {messages.audit.title}
              </p>
            </CardContent>
          </Card>
        </Can>
      </div>

      {/* Activity Chart + Recent Clients / Audit */}
      <div className="grid gap-4 lg:grid-cols-7">
        <Can permission="reports:read">
          <Card className="lg:col-span-4">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{messages.reports.activityByDay}</CardTitle>
                <CardDescription>{messages.reports.title}</CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                nativeButton={false}
                render={<Link href="/reports" />}
              >
                {messages.dashboard.viewAll}
                <ArrowRightIcon className="ml-1 size-3.5" />
              </Button>
            </CardHeader>
            <CardContent>
              {summaryQuery.isLoading ? (
                <Skeleton className="h-64 w-full" />
              ) : (
                <ChartContainer config={chartConfig} className="h-64 w-full">
                  <BarChart data={summaryQuery.data?.audit.byDay ?? []}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="date" tickLine={false} axisLine={false} />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="count" fill="var(--color-count)" radius={4} />
                  </BarChart>
                </ChartContainer>
              )}
            </CardContent>
          </Card>
        </Can>

        <Can permission="clients:read">
          <Card className={canReports ? "lg:col-span-3" : "lg:col-span-7"}>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{messages.dashboard.recentClients}</CardTitle>
                <CardDescription>{messages.clients.description}</CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                nativeButton={false}
                render={<Link href="/clients" />}
              >
                {messages.dashboard.viewAll}
                <ArrowRightIcon className="ml-1 size-3.5" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {clientsQuery.isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))
              ) : (clientsQuery.data?.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {messages.common.noResults}
                </p>
              ) : (
                (clientsQuery.data?.data ?? []).map((client) => (
                  <div
                    key={client.id}
                    className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{client.name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {client.email}
                      </div>
                    </div>
                    <StatusBadge entityType="client" code={client.status} />
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </Can>
      </div>

      {/* Recent Audit Activity */}
      <Can permission="audit:read">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>{messages.dashboard.recentActivity}</CardTitle>
              <CardDescription>{messages.audit.description}</CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={<Link href="/audit-logs" />}
            >
              {messages.dashboard.viewAll}
              <ArrowRightIcon className="ml-1 size-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {auditQuery.isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))
            ) : (auditQuery.data?.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {messages.common.noResults}
              </p>
            ) : (
              (auditQuery.data?.data ?? []).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{log.action}</Badge>
                    <span className="text-muted-foreground">
                      {log.actor ? log.actor.email : messages.audit.systemActor}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </Can>

      {/* Quick Module Links */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {messages.dashboard.quickModules}
        </h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Can permission="clients:read">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BriefcaseIcon className="size-4" />
                  {messages.clients.title}
                </CardTitle>
                <CardDescription>
                  {messages.clients.description}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href="/clients" />}
                >
                  {messages.clients.title}
                </Button>
              </CardContent>
            </Card>
          </Can>

          <Can permission="users:read">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <UsersIcon className="size-4" />
                  {messages.users.title}
                </CardTitle>
                <CardDescription>{messages.users.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href="/users" />}
                >
                  {messages.users.title}
                </Button>
              </CardContent>
            </Card>
          </Can>

          <Can permission="roles:read">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheckIcon className="size-4" />
                  {messages.roles.title}
                </CardTitle>
                <CardDescription>{messages.roles.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href="/roles" />}
                >
                  {messages.roles.title}
                </Button>
              </CardContent>
            </Card>
          </Can>

          <Can permission="audit:read">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ScrollTextIcon className="size-4" />
                  {messages.audit.title}
                </CardTitle>
                <CardDescription>{messages.audit.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href="/audit-logs" />}
                >
                  {messages.audit.title}
                </Button>
              </CardContent>
            </Card>
          </Can>

          <Can permission="reports:read">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3Icon className="size-4" />
                  {messages.reports.title}
                </CardTitle>
                <CardDescription>
                  {messages.reports.description}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href="/reports" />}
                >
                  {messages.reports.title}
                </Button>
              </CardContent>
            </Card>
          </Can>
        </div>
      </div>
    </div>
  );
}

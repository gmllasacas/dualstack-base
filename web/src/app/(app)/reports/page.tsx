"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  AlertCircleIcon,
  DownloadIcon,
  Loader2Icon,
  RefreshCwIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Can } from "@/components/auth/can";
import { PermissionGuard } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/data-table/data-table";
import { DatePicker } from "@/components/date-picker";
import { useAuth } from "@/components/providers/auth-provider";
import { StatusBadge } from "@/components/status-badge";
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
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDateFormatter } from "@/hooks/use-date-formatter";
import { useTableQuery } from "@/hooks/use-table-query";
import {
  apiDownloadBlob,
  apiPaginatedRequest,
  apiRequest,
} from "@/lib/api/client";
import { ApiClientError } from "@/lib/api/errors";
import type { ReportExportItem, ReportSummary } from "@/lib/api/types";
import { messages } from "@/lib/i18n/messages";

function defaultDateRange() {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

const chartConfig = {
  count: {
    label: messages.reports.eventsLabel,
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

function ReportsContent() {
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const { formatDateTime, toBoundaryIso } = useDateFormatter();
  const defaults = useMemo(() => defaultDateRange(), []);
  const [fromDate, setFromDate] = useState(defaults.from);
  const [toDate, setToDate] = useState(defaults.to);
  const [exportType, setExportType] = useState<"users_summary" | "audit_logs">(
    hasPermission("users:read") ? "users_summary" : "audit_logs"
  );
  const [exportFormat, setExportFormat] = useState<"csv" | "xlsx" | "pdf">(
    "csv"
  );

  const { state, updateQuery } = useTableQuery({ sortOrder: "desc" });

  const summaryQuery = useQuery({
    queryKey: ["reports-summary", fromDate, toDate, toBoundaryIso],
    queryFn: async () => {
      const res = await apiRequest<ReportSummary>("/reports/summary", {
        method: "GET",
        query: {
          from: toBoundaryIso(fromDate, "start"),
          to: toBoundaryIso(toDate, "end"),
        },
      });
      return res.data;
    },
  });

  const exportsQuery = useQuery({
    queryKey: ["reports-exports", state.page, state.limit],
    queryFn: () =>
      apiPaginatedRequest<ReportExportItem>("/reports/exports", {
        method: "GET",
        query: {
          page: state.page,
          limit: state.limit,
          sortOrder: "desc",
        },
      }),
    refetchInterval: (query) => {
      const rows = query.state.data?.data ?? [];
      const hasPending = rows.some(
        (r) => r.status === "pending" || r.status === "processing"
      );
      return hasPending ? 3000 : false;
    },
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      apiRequest<ReportExportItem>("/reports/exports", {
        method: "POST",
        body: {
          type: exportType,
          format: exportFormat,
          filters: {
            from: toBoundaryIso(fromDate, "start"),
            to: toBoundaryIso(toDate, "end"),
          },
        },
      }),
    onSuccess: () => {
      toast.success(messages.reports.exportRequested);
      void queryClient.invalidateQueries({ queryKey: ["reports-exports"] });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiClientError
          ? error.details?.[0]?.message || error.message
          : messages.common.requestFailed
      );
    },
  });

  const handleDownload = async (item: ReportExportItem) => {
    try {
      await apiDownloadBlob(
        `/reports/exports/${item.id}/download`,
        item.fileName || `export-${item.id}.${item.format}`
      );
    } catch (error) {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.downloadFailed
      );
    }
  };

  const columns = useMemo<ColumnDef<ReportExportItem, unknown>[]>(
    () => [
      { accessorKey: "type", header: messages.reports.exportType },
      {
        accessorKey: "format",
        header: messages.reports.exportFormat,
        cell: ({ row }) => row.original.format.toUpperCase(),
      },
      {
        accessorKey: "status",
        header: messages.common.status,
        cell: ({ row }) => (
          <StatusBadge entityType="report_export" code={row.original.status} />
        ),
      },
      {
        accessorKey: "createdAt",
        header: messages.users.createdAt,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
      {
        id: "actions",
        header: messages.common.actions,
        cell: ({ row }) => (
          <Can permission="reports:export">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={row.original.status !== "completed"}
              onClick={() => void handleDownload(row.original)}
            >
              <DownloadIcon className="mr-1 size-3.5" />
              {messages.reports.download}
            </Button>
          </Can>
        ),
      },
    ],
    [formatDateTime]
  );

  const summary = summaryQuery.data;

  const summaryErrorMessage = useMemo(() => {
    if (!summaryQuery.isError) return null;
    const err = summaryQuery.error;
    if (err instanceof ApiClientError) {
      return err.details?.[0]?.message || err.message;
    }
    return messages.common.requestFailed;
  }, [summaryQuery.isError, summaryQuery.error]);

  useEffect(() => {
    if (summaryErrorMessage) {
      toast.error(summaryErrorMessage);
    }
  }, [summaryErrorMessage]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {messages.reports.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.reports.description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DatePicker
            ariaLabel={messages.reports.fromDate}
            placeholder={messages.reports.fromDate}
            value={fromDate}
            maxDate={toDate}
            onChange={(val) => {
              if (val) setFromDate(val);
            }}
          />
          <DatePicker
            ariaLabel={messages.reports.toDate}
            placeholder={messages.reports.toDate}
            value={toDate}
            minDate={fromDate}
            onChange={(val) => {
              if (val) setToDate(val);
            }}
          />
        </div>
      </div>

      {summaryErrorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertCircleIcon className="size-4 shrink-0" />
          <span>{summaryErrorMessage}</span>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{messages.reports.totalUsers}</CardDescription>
            <CardTitle className="text-2xl">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                summary?.users.total ?? "—"
              )}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{messages.reports.activeUsers}</CardDescription>
            <CardTitle className="text-2xl">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                summary?.users.active ?? "—"
              )}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{messages.reports.inactiveUsers}</CardDescription>
            <CardTitle className="text-2xl">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                summary?.users.inactive ?? "—"
              )}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{messages.reports.suspendedUsers}</CardDescription>
            <CardTitle className="text-2xl">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                summary?.users.suspended ?? "—"
              )}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{messages.reports.auditEvents}</CardDescription>
            <CardTitle className="text-2xl">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                summary?.audit.totalEvents ?? "—"
              )}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{messages.reports.activityByDay}</CardTitle>
        </CardHeader>
        <CardContent>
          {summaryQuery.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <ChartContainer config={chartConfig} className="h-64 w-full">
              <BarChart data={summary?.audit.byDay ?? []}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="date" tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="count" fill="var(--color-count)" radius={4} />
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      <Can permission="reports:export">
        <Card>
          <CardHeader>
            <CardTitle>{messages.reports.requestExport}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-4">
            <Field className="w-52">
              <FieldLabel>{messages.reports.exportType}</FieldLabel>
              <Select
                value={exportType}
                items={{
                  users_summary: messages.reports.exportTypeUsers,
                  audit_logs: messages.reports.exportTypeAudit,
                }}
                onValueChange={(val) => {
                  if (val === "users_summary" || val === "audit_logs") {
                    setExportType(val);
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {exportType === "users_summary"
                      ? messages.reports.exportTypeUsers
                      : messages.reports.exportTypeAudit}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {hasPermission("users:read") ? (
                    <SelectItem value="users_summary">
                      {messages.reports.exportTypeUsers}
                    </SelectItem>
                  ) : null}
                  {hasPermission("audit:read") ? (
                    <SelectItem value="audit_logs">
                      {messages.reports.exportTypeAudit}
                    </SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </Field>

            <Field className="w-36">
              <FieldLabel>{messages.reports.exportFormat}</FieldLabel>
              <Select
                value={exportFormat}
                items={{ csv: "CSV", xlsx: "XLSX", pdf: "PDF" }}
                onValueChange={(val) => {
                  if (val === "csv" || val === "xlsx" || val === "pdf") {
                    setExportFormat(val);
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{exportFormat.toUpperCase()}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="csv">CSV</SelectItem>
                  <SelectItem value="xlsx">XLSX</SelectItem>
                  <SelectItem value="pdf">PDF</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Button
              type="button"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate()}
            >
              {exportMutation.isPending ? (
                <Loader2Icon className="mr-1.5 size-4 animate-spin" />
              ) : null}
              {messages.reports.requestExport}
            </Button>
          </CardContent>
        </Card>
      </Can>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {messages.reports.exportsHistory}
          </h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void queryClient.invalidateQueries({
                queryKey: ["reports-exports"],
              })
            }
          >
            <RefreshCwIcon
              className={`mr-1 size-3.5 ${
                exportsQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            {messages.reports.refresh}
          </Button>
        </div>

        <DataTable
          columns={columns}
          data={exportsQuery.data?.data ?? []}
          meta={exportsQuery.data?.meta}
          isLoading={exportsQuery.isLoading}
          ariaLabel={messages.reports.exportsHistory}
          onPageChange={(page) => updateQuery({ page })}
        />
      </div>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <PermissionGuard permission="reports:read">
      <ReportsContent />
    </PermissionGuard>
  );
}

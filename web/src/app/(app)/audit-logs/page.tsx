"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { EyeIcon } from "lucide-react";
import { PermissionGuard } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/data-table/data-table";
import { DatePicker } from "@/components/date-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDateFormatter } from "@/hooks/use-date-formatter";
import { useTableQuery } from "@/hooks/use-table-query";
import { apiPaginatedRequest } from "@/lib/api/client";
import type { AuditLogItem } from "@/lib/api/types";
import { messages } from "@/lib/i18n/messages";

function AuditLogsContent() {
  const { formatDateTime } = useDateFormatter();
  const { state, updateQuery, getParam } = useTableQuery({
    sortOrder: "desc",
  });
  const actionFilter = getParam("action");
  const resourceTypeFilter = getParam("resourceType");
  const fromFilter = getParam("from");
  const toFilter = getParam("to");

  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const auditQuery = useQuery({
    queryKey: [
      "audit-logs",
      state.page,
      state.limit,
      state.sortOrder,
      actionFilter,
      resourceTypeFilter,
      fromFilter,
      toFilter,
    ],
    queryFn: () =>
      apiPaginatedRequest<AuditLogItem>("/audit-logs", {
        method: "GET",
        query: {
          page: state.page,
          limit: state.limit,
          sortOrder: state.sortOrder,
          action: actionFilter || undefined,
          resourceType: resourceTypeFilter || undefined,
          from: fromFilter ? new Date(fromFilter).toISOString() : undefined,
          to: toFilter ? new Date(toFilter).toISOString() : undefined,
        },
      }),
  });

  const columns = useMemo<ColumnDef<AuditLogItem, unknown>[]>(
    () => [
      {
        accessorKey: "action",
        header: messages.audit.action,
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.action}</Badge>
        ),
      },
      {
        accessorKey: "resourceType",
        header: messages.audit.resource,
        cell: ({ row }) => (
          <span className="text-sm">
            {row.original.resourceType}
            {row.original.resourceId
              ? ` (${row.original.resourceId.slice(0, 8)}...)`
              : ""}
          </span>
        ),
      },
      {
        id: "actor",
        header: messages.audit.actor,
        cell: ({ row }) =>
          row.original.actor ? row.original.actor.email : messages.audit.systemActor,
      },
      {
        accessorKey: "ipAddress",
        header: messages.audit.ipAddress,
        cell: ({ row }) => row.original.ipAddress || "—",
      },
      {
        accessorKey: "createdAt",
        header: messages.audit.timestamp,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
      {
        id: "details",
        header: messages.common.actions,
        cell: ({ row }) => (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={messages.audit.details}
            onClick={() => setSelectedLog(row.original)}
          >
            <EyeIcon className="size-4" />
          </Button>
        ),
      },
    ],
    [formatDateTime]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {messages.audit.title}
        </h1>
        <p className="text-sm text-muted-foreground">
          {messages.audit.description}
        </p>
      </div>

      <DataTable
        columns={columns}
        data={auditQuery.data?.data ?? []}
        meta={auditQuery.data?.meta}
        isLoading={auditQuery.isLoading}
        ariaLabel={messages.audit.title}
        onPageChange={(page) => updateQuery({ page })}
        toolbarSlot={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder={messages.audit.action}
              value={actionFilter}
              onChange={(e) =>
                updateQuery({ action: e.target.value, page: 1 })
              }
              className="w-44"
            />
            <Input
              placeholder={messages.audit.resource}
              value={resourceTypeFilter}
              onChange={(e) =>
                updateQuery({ resourceType: e.target.value, page: 1 })
              }
              className="w-36"
            />
            <DatePicker
              ariaLabel={messages.audit.fromDate}
              placeholder={messages.audit.fromDate}
              value={fromFilter}
              maxDate={toFilter || undefined}
              allowClear
              onChange={(val) => updateQuery({ from: val || undefined, page: 1 })}
            />
            <DatePicker
              ariaLabel={messages.audit.toDate}
              placeholder={messages.audit.toDate}
              value={toFilter}
              minDate={fromFilter || undefined}
              allowClear
              onChange={(val) => updateQuery({ to: val || undefined, page: 1 })}
            />
          </div>
        }
      />

      <Sheet
        open={Boolean(selectedLog)}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(null);
        }}
      >
        <SheetContent className="sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{messages.audit.details}</SheetTitle>
            <SheetDescription>
              {selectedLog?.action} —{" "}
              {selectedLog ? formatDateTime(selectedLog.createdAt) : ""}
            </SheetDescription>
          </SheetHeader>
          {selectedLog ? (
            <div className="space-y-4 p-4 text-sm">
              <div>
                <div className="font-medium text-muted-foreground">
                  {messages.audit.requestId}
                </div>
                <div className="font-mono text-xs">
                  {selectedLog.requestId || "—"}
                </div>
              </div>
              {selectedLog.changes?.before ? (
                <div>
                  <div className="mb-1 font-medium text-muted-foreground">
                    {messages.audit.before}
                  </div>
                  <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
                    {JSON.stringify(selectedLog.changes.before, null, 2)}
                  </pre>
                </div>
              ) : null}
              {selectedLog.changes?.after ? (
                <div>
                  <div className="mb-1 font-medium text-muted-foreground">
                    {messages.audit.after}
                  </div>
                  <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
                    {JSON.stringify(selectedLog.changes.after, null, 2)}
                  </pre>
                </div>
              ) : null}
              {selectedLog.metadata ? (
                <div>
                  <div className="mb-1 font-medium text-muted-foreground">
                    {messages.audit.metadata}
                  </div>
                  <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
                    {JSON.stringify(selectedLog.metadata, null, 2)}
                  </pre>
                </div>
              ) : null}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

export default function AuditLogsPage() {
  return (
    <PermissionGuard permission="audit:read">
      <AuditLogsContent />
    </PermissionGuard>
  );
}

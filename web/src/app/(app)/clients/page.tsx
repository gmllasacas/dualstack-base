"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Can } from "@/components/auth/can";
import { PermissionGuard } from "@/components/auth/permission-guard";
import {
  DataTable,
  type SortableColumnMeta,
} from "@/components/data-table/data-table";
import { StatusBadge } from "@/components/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStatuses } from "@/hooks/use-statuses";
import { useTableQuery } from "@/hooks/use-table-query";
import { apiPaginatedRequest, apiRequest } from "@/lib/api/client";
import { ApiClientError, mapApiValidationErrors } from "@/lib/api/errors";
import type { ClientItem } from "@/lib/api/types";
import { formatMessage, messages } from "@/lib/i18n/messages";

const clientSchema = z.object({
  name: z.string().min(1, messages.validation.required).max(150),
  email: z.string().email(messages.validation.invalidEmail).max(255),
  phone: z.string().max(30).optional().or(z.literal("")),
  company: z.string().max(150).optional().or(z.literal("")),
  status: z.string().min(1, messages.validation.required),
  notes: z.string().optional().or(z.literal("")),
});

type ClientFormValues = z.infer<typeof clientSchema>;

function ClientsContent() {
  const queryClient = useQueryClient();
  const { state, updateQuery, getParam } = useTableQuery({
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  const statusFilter = getParam("status");
  const { statuses } = useStatuses("client");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientItem | null>(null);
  const [deletingClient, setDeletingClient] = useState<ClientItem | null>(null);

  const form = useForm<ClientFormValues>({
    resolver: zodResolver(clientSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      company: "",
      status: "active",
      notes: "",
    },
  });

  const clientsQuery = useQuery({
    queryKey: ["clients", state, statusFilter],
    queryFn: () =>
      apiPaginatedRequest<ClientItem>("/clients", {
        method: "GET",
        query: {
          page: state.page,
          limit: state.limit,
          search: state.search,
          status: statusFilter || undefined,
          sortBy: state.sortBy,
          sortOrder: state.sortOrder,
        },
      }),
  });

  const saveMutation = useMutation({
    mutationFn: async (values: ClientFormValues) => {
      const payload = {
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        company: values.company || undefined,
        status: values.status,
        notes: values.notes || undefined,
      };
      if (editingClient) {
        return apiRequest<ClientItem>(`/clients/${editingClient.id}`, {
          method: "PATCH",
          body: payload,
        });
      }
      return apiRequest<ClientItem>("/clients", {
        method: "POST",
        body: payload,
      });
    },
    onSuccess: () => {
      toast.success(
        editingClient
          ? messages.clients.clientUpdated
          : messages.clients.clientCreated
      );
      setDialogOpen(false);
      setEditingClient(null);
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
    },
    onError: (error) => {
      if (!mapApiValidationErrors(error, form.setError)) {
        toast.error(
          error instanceof ApiClientError
            ? error.message
            : messages.common.requestFailed
        );
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ success: boolean }>(`/clients/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success(messages.clients.clientDeleted);
      setDeletingClient(null);
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed
      );
    },
  });

  const openCreate = () => {
    setEditingClient(null);
    form.reset({
      name: "",
      email: "",
      phone: "",
      company: "",
      status: "active",
      notes: "",
    });
    setDialogOpen(true);
  };

  const openEdit = (client: ClientItem) => {
    setEditingClient(client);
    form.reset({
      name: client.name,
      email: client.email,
      phone: client.phone ?? "",
      company: client.company ?? "",
      status: client.status,
      notes: client.notes ?? "",
    });
    setDialogOpen(true);
  };

  const columns = useMemo<ColumnDef<ClientItem, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: messages.clients.name,
        meta: { sortKey: "name" } satisfies SortableColumnMeta,
      },
      {
        accessorKey: "email",
        header: messages.clients.email,
        meta: { sortKey: "email" } satisfies SortableColumnMeta,
      },
      {
        accessorKey: "company",
        header: messages.clients.company,
        meta: { sortKey: "company" } satisfies SortableColumnMeta,
        cell: ({ row }) => row.original.company || "—",
      },
      {
        accessorKey: "status",
        header: messages.common.status,
        meta: { sortKey: "status" } satisfies SortableColumnMeta,
        cell: ({ row }) => (
          <StatusBadge entityType="client" code={row.original.status} />
        ),
      },
      {
        id: "createdBy",
        header: messages.clients.createdBy,
        cell: ({ row }) =>
          row.original.createdBy
            ? `${row.original.createdBy.firstName} ${row.original.createdBy.lastName}`
            : "—",
      },
      {
        id: "actions",
        header: messages.common.actions,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Can permission="clients:update">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={messages.common.edit}
                onClick={() => openEdit(row.original)}
              >
                <PencilIcon className="size-4" />
              </Button>
            </Can>
            <Can permission="clients:delete">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={messages.common.delete}
                onClick={() => setDeletingClient(row.original)}
              >
                <Trash2Icon className="size-4 text-destructive" />
              </Button>
            </Can>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {messages.clients.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.clients.description}
          </p>
        </div>
        <Can permission="clients:create">
          <Button type="button" onClick={openCreate}>
            <PlusIcon className="mr-1 size-4" />
            {messages.clients.newClient}
          </Button>
        </Can>
      </div>

      <DataTable
        columns={columns}
        data={clientsQuery.data?.data ?? []}
        meta={clientsQuery.data?.meta}
        isLoading={clientsQuery.isLoading}
        ariaLabel={messages.clients.title}
        searchValue={state.search}
        onSearchChange={(search) => updateQuery({ search, page: 1 })}
        sortBy={state.sortBy}
        sortOrder={state.sortOrder}
        onSortChange={(sortBy, sortOrder) =>
          updateQuery({ sortBy, sortOrder, page: 1 })
        }
        onPageChange={(page) => updateQuery({ page })}
        toolbarSlot={
          <Select
            value={statusFilter || "__all__"}
            onValueChange={(val) =>
              updateQuery({
                status: !val || val === "__all__" ? undefined : val,
                page: 1,
              })
            }
          >
            <SelectTrigger className="w-40" aria-label={messages.common.status}>
              <SelectValue placeholder={messages.common.allStatuses} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">
                {messages.common.allStatuses}
              </SelectItem>
              {statuses.map((s) => (
                <SelectItem key={s.id} value={s.code}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingClient
                ? messages.clients.editClient
                : messages.clients.newClient}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
            noValidate
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="client-name">
                  {messages.clients.name}
                </FieldLabel>
                <Input
                  id="client-name"
                  aria-invalid={Boolean(form.formState.errors.name)}
                  {...form.register("name")}
                />
                <FieldError errors={[form.formState.errors.name]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="client-email">
                  {messages.clients.email}
                </FieldLabel>
                <Input
                  id="client-email"
                  type="email"
                  spellCheck={false}
                  aria-invalid={Boolean(form.formState.errors.email)}
                  {...form.register("email")}
                />
                <FieldError errors={[form.formState.errors.email]} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="client-phone">
                    {messages.clients.phone}
                  </FieldLabel>
                  <Input id="client-phone" {...form.register("phone")} />
                  <FieldError errors={[form.formState.errors.phone]} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-company">
                    {messages.clients.company}
                  </FieldLabel>
                  <Input id="client-company" {...form.register("company")} />
                  <FieldError errors={[form.formState.errors.company]} />
                </Field>
              </div>
              <Field>
                <FieldLabel>{messages.common.status}</FieldLabel>
                <Select
                  value={form.watch("status")}
                  onValueChange={(val) => {
                    if (val) form.setValue("status", val);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statuses.map((s) => (
                      <SelectItem key={s.id} value={s.code}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError errors={[form.formState.errors.status]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="client-notes">
                  {messages.clients.notes}
                </FieldLabel>
                <Textarea id="client-notes" {...form.register("notes")} />
                <FieldError errors={[form.formState.errors.notes]} />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                {messages.common.cancel}
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending
                  ? messages.common.saving
                  : messages.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingClient)}
        onOpenChange={(open) => {
          if (!open) setDeletingClient(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{messages.clients.deleteClient}</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingClient
                ? formatMessage(messages.clients.deleteConfirm, {
                    name: deletingClient.name,
                  })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{messages.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deletingClient) {
                  deleteMutation.mutate(deletingClient.id);
                }
              }}
            >
              {messages.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function ClientsPage() {
  return (
    <PermissionGuard permission="clients:read">
      <ClientsContent />
    </PermissionGuard>
  );
}

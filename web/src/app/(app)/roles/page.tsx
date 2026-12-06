"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Can } from "@/components/auth/can";
import { PermissionGuard } from "@/components/auth/permission-guard";
import {
  DataTable,
  type SortableColumnMeta,
} from "@/components/data-table/data-table";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useTableQuery } from "@/hooks/use-table-query";
import { apiPaginatedRequest, apiRequest } from "@/lib/api/client";
import { ApiClientError, mapApiValidationErrors } from "@/lib/api/errors";
import type { PermissionItem, RoleItem } from "@/lib/api/types";
import { formatMessage, messages } from "@/lib/i18n/messages";

const roleSchema = z.object({
  name: z
    .string()
    .min(2, messages.validation.required)
    .max(64)
    .regex(/^[a-z0-9_]+$/, messages.validation.roleKeyFormat),
  displayName: z.string().min(1, messages.validation.required).max(100),
  description: z.string().max(255).optional().or(z.literal("")),
});

type RoleFormValues = z.infer<typeof roleSchema>;

function RolesContent() {
  const queryClient = useQueryClient();
  const { state, updateQuery } = useTableQuery({
    sortBy: "createdAt",
    sortOrder: "desc",
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<string[]>(
    []
  );
  const [deletingRole, setDeletingRole] = useState<RoleItem | null>(null);

  const form = useForm<RoleFormValues>({
    resolver: zodResolver(roleSchema),
    defaultValues: { name: "", displayName: "", description: "" },
  });

  const rolesQuery = useQuery({
    queryKey: ["roles", state],
    queryFn: () =>
      apiPaginatedRequest<RoleItem>("/roles", {
        method: "GET",
        query: {
          page: state.page,
          limit: state.limit,
          search: state.search,
          sortBy: state.sortBy,
          sortOrder: state.sortOrder,
        },
      }),
  });

  const permissionsQuery = useQuery({
    queryKey: ["permissions"],
    queryFn: async () => {
      const res = await apiRequest<PermissionItem[]>("/permissions", {
        method: "GET",
      });
      return res.data;
    },
  });

  const groupedPermissions = useMemo(() => {
    const groups = new Map<string, PermissionItem[]>();
    for (const perm of permissionsQuery.data ?? []) {
      const list = groups.get(perm.module) ?? [];
      list.push(perm);
      groups.set(perm.module, list);
    }
    return Array.from(groups.entries());
  }, [permissionsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async (values: RoleFormValues) => {
      if (editingRole) {
        return apiRequest<RoleItem>(`/roles/${editingRole.id}`, {
          method: "PATCH",
          body: {
            displayName: values.displayName,
            description: values.description || undefined,
            permissionIds: selectedPermissionIds,
          },
        });
      }
      return apiRequest<RoleItem>("/roles", {
        method: "POST",
        body: {
          name: values.name,
          displayName: values.displayName,
          description: values.description || undefined,
          permissionIds: selectedPermissionIds,
        },
      });
    },
    onSuccess: () => {
      toast.success(
        editingRole ? messages.roles.roleUpdated : messages.roles.roleCreated
      );
      setDialogOpen(false);
      setEditingRole(null);
      void queryClient.invalidateQueries({ queryKey: ["roles"] });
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
      apiRequest<{ success: boolean }>(`/roles/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(messages.roles.roleDeleted);
      setDeletingRole(null);
      void queryClient.invalidateQueries({ queryKey: ["roles"] });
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
    setEditingRole(null);
    setSelectedPermissionIds([]);
    form.reset({ name: "", displayName: "", description: "" });
    setDialogOpen(true);
  };

  const openEdit = (role: RoleItem) => {
    setEditingRole(role);
    const permIds = (role.permissions ?? []).map((p) => p.id);
    if (permIds.length > 0) {
      setSelectedPermissionIds(permIds);
    } else if (role.permissionKeys && permissionsQuery.data) {
      const keySet = new Set(role.permissionKeys);
      setSelectedPermissionIds(
        permissionsQuery.data.filter((p) => keySet.has(p.key)).map((p) => p.id)
      );
    } else {
      setSelectedPermissionIds([]);
    }
    form.reset({
      name: role.name,
      displayName: role.displayName,
      description: role.description ?? "",
    });
    setDialogOpen(true);
  };

  const togglePermission = (id: string) => {
    setSelectedPermissionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const columns = useMemo<ColumnDef<RoleItem, unknown>[]>(
    () => [
      {
        accessorKey: "displayName",
        header: messages.roles.displayName,
        meta: { sortKey: "displayName" } satisfies SortableColumnMeta,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="font-medium">{row.original.displayName}</span>
            {row.original.isSystem ? (
              <Badge variant="outline">{messages.roles.systemBadge}</Badge>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "name",
        header: messages.roles.name,
        meta: { sortKey: "name" } satisfies SortableColumnMeta,
      },
      {
        id: "permissions",
        header: messages.roles.permissions,
        cell: ({ row }) => {
          const count =
            row.original.permissions?.length ??
            row.original.permissionKeys?.length ??
            0;
          return <Badge variant="secondary">{count}</Badge>;
        },
      },
      {
        id: "actions",
        header: messages.common.actions,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Can permission="roles:update">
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
            <Can permission="roles:delete">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={row.original.isSystem}
                aria-label={messages.common.delete}
                onClick={() => setDeletingRole(row.original)}
              >
                <Trash2Icon className="size-4 text-destructive" />
              </Button>
            </Can>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [permissionsQuery.data]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {messages.roles.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.roles.description}
          </p>
        </div>
        <Can permission="roles:create">
          <Button type="button" onClick={openCreate}>
            <PlusIcon className="mr-1 size-4" />
            {messages.roles.newRole}
          </Button>
        </Can>
      </div>

      <DataTable
        columns={columns}
        data={rolesQuery.data?.data ?? []}
        meta={rolesQuery.data?.meta}
        isLoading={rolesQuery.isLoading}
        ariaLabel={messages.roles.title}
        searchValue={state.search}
        onSearchChange={(search) => updateQuery({ search, page: 1 })}
        sortBy={state.sortBy}
        sortOrder={state.sortOrder}
        onSortChange={(sortBy, sortOrder) =>
          updateQuery({ sortBy, sortOrder, page: 1 })
        }
        onPageChange={(page) => updateQuery({ page })}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingRole ? messages.roles.editRole : messages.roles.newRole}
            </DialogTitle>
            <DialogDescription>
              {editingRole
                ? messages.roles.editRoleDescription
                : messages.roles.newRoleDescription}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
            noValidate
          >
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="role-name">
                    {messages.roles.name}
                  </FieldLabel>
                  <Input
                    id="role-name"
                    disabled={Boolean(editingRole)}
                    spellCheck={false}
                    aria-invalid={Boolean(form.formState.errors.name)}
                    {...form.register("name")}
                  />
                  <FieldError errors={[form.formState.errors.name]} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="role-display">
                    {messages.roles.displayName}
                  </FieldLabel>
                  <Input
                    id="role-display"
                    aria-invalid={Boolean(form.formState.errors.displayName)}
                    {...form.register("displayName")}
                  />
                  <FieldError errors={[form.formState.errors.displayName]} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="role-desc">
                  {messages.roles.descriptionLabel}
                </FieldLabel>
                <Textarea id="role-desc" {...form.register("description")} />
                <FieldError errors={[form.formState.errors.description]} />
              </Field>
              <Field>
                <FieldLabel>{messages.roles.permissions}</FieldLabel>
                {permissionsQuery.isLoading ? (
                  <div className="grid gap-3 sm:grid-cols-2 rounded-md border p-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Skeleton key={i} className="h-20 w-full" />
                    ))}
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 rounded-md border p-3">
                    {groupedPermissions.map(([moduleName, perms]) => (
                      <fieldset key={moduleName} className="space-y-2">
                        <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {moduleName}
                        </legend>
                        {perms.map((perm) => (
                          <label
                            key={perm.id}
                            className="flex items-center gap-2 text-sm"
                          >
                            <Checkbox
                              checked={selectedPermissionIds.includes(perm.id)}
                              onCheckedChange={() => togglePermission(perm.id)}
                            />
                            <span>{perm.key}</span>
                          </label>
                        ))}
                      </fieldset>
                    ))}
                  </div>
                )}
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
                {saveMutation.isPending ? (
                  <>
                    <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                    {messages.common.saving}
                  </>
                ) : (
                  messages.common.save
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingRole)}
        onOpenChange={(open) => {
          if (!open) setDeletingRole(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{messages.roles.deleteRole}</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingRole
                ? formatMessage(messages.roles.deleteConfirm, {
                    name: deletingRole.displayName,
                  })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{messages.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deletingRole) deleteMutation.mutate(deletingRole.id);
              }}
            >
              {deleteMutation.isPending ? (
                <Loader2Icon className="mr-1.5 size-4 animate-spin" />
              ) : null}
              {messages.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function RolesPage() {
  return (
    <PermissionGuard permission="roles:read">
      <RolesContent />
    </PermissionGuard>
  );
}

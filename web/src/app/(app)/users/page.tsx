"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  ShieldIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Can } from "@/components/auth/can";
import { PermissionGuard } from "@/components/auth/permission-guard";
import {
  DataTable,
  type SortableColumnMeta,
} from "@/components/data-table/data-table";
import { useAuth } from "@/components/providers/auth-provider";
import { StatusBadge } from "@/components/status-badge";
import { StatusSelect } from "@/components/status-select";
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
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useTableQuery } from "@/hooks/use-table-query";
import { apiPaginatedRequest, apiRequest } from "@/lib/api/client";
import { ApiClientError, mapApiValidationErrors } from "@/lib/api/errors";
import type { RoleItem, UserItem } from "@/lib/api/types";
import { formatMessage, messages } from "@/lib/i18n/messages";

const createUserSchema = z.object({
  email: z.string().email(messages.validation.invalidEmail).max(255),
  firstName: z.string().min(1, messages.validation.required).max(100),
  lastName: z.string().min(1, messages.validation.required).max(100),
  password: z
    .string()
    .min(10, messages.auth.passwordPolicyHint)
    .refine(
      (val) => new TextEncoder().encode(val).length <= 72,
      messages.auth.passwordPolicyHint
    ),
  status: z.string().min(1, messages.validation.required),
});

const editUserSchema = z.object({
  firstName: z.string().min(1, messages.validation.required).max(100),
  lastName: z.string().min(1, messages.validation.required).max(100),
  status: z.string().min(1, messages.validation.required),
});

type CreateUserValues = z.infer<typeof createUserSchema>;
type EditUserValues = z.infer<typeof editUserSchema>;

function UsersContent() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const { state, updateQuery, getParam } = useTableQuery({
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  const statusFilter = getParam("status");

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [rolesUser, setRolesUser] = useState<UserItem | null>(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [deletingUser, setDeletingUser] = useState<UserItem | null>(null);

  const createForm = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      email: "",
      firstName: "",
      lastName: "",
      password: "",
      status: "active",
    },
  });

  const editForm = useForm<EditUserValues>({
    resolver: zodResolver(editUserSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      status: "active",
    },
  });

  const createStatusValue = useWatch({
    control: createForm.control,
    name: "status",
  });
  const editStatusValue = useWatch({
    control: editForm.control,
    name: "status",
  });

  const usersQuery = useQuery({
    queryKey: ["users", state, statusFilter],
    queryFn: () =>
      apiPaginatedRequest<UserItem>("/users", {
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

  const rolesListQuery = useQuery({
    queryKey: ["roles-all"],
    queryFn: () =>
      apiPaginatedRequest<RoleItem>("/roles", {
        method: "GET",
        query: { page: 1, limit: 100 },
      }),
    enabled: Boolean(rolesUser) || createOpen,
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateUserValues) =>
      apiRequest<UserItem>("/users", {
        method: "POST",
        body: {
          ...values,
          roleIds: selectedRoleIds.length > 0 ? selectedRoleIds : undefined,
        },
      }),
    onSuccess: () => {
      toast.success(messages.users.userCreated);
      setCreateOpen(false);
      setSelectedRoleIds([]);
      createForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => {
      if (!mapApiValidationErrors(error, createForm.setError)) {
        toast.error(
          error instanceof ApiClientError
            ? error.message
            : messages.common.requestFailed
        );
      }
    },
  });

  const editMutation = useMutation({
    mutationFn: (values: EditUserValues) => {
      if (!editingUser) throw new Error("No user selected");
      return apiRequest<UserItem>(`/users/${editingUser.id}`, {
        method: "PATCH",
        body: values,
      });
    },
    onSuccess: () => {
      toast.success(messages.users.userUpdated);
      setEditingUser(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => {
      if (!mapApiValidationErrors(error, editForm.setError)) {
        toast.error(
          error instanceof ApiClientError
            ? error.message
            : messages.common.requestFailed
        );
      }
    },
  });

  const assignRolesMutation = useMutation({
    mutationFn: () => {
      if (!rolesUser) throw new Error("No user selected");
      return apiRequest<UserItem>(`/users/${rolesUser.id}/roles`, {
        method: "PUT",
        body: { roleIds: selectedRoleIds },
      });
    },
    onSuccess: () => {
      toast.success(messages.users.userRolesUpdated);
      setRolesUser(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ success: boolean }>(`/users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(messages.users.userDeleted);
      setDeletingUser(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed
      );
    },
  });

  const toggleRoleId = (id: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const columns = useMemo<ColumnDef<UserItem, unknown>[]>(
    () => [
      {
        accessorKey: "email",
        header: messages.auth.email,
        meta: { sortKey: "email" } satisfies SortableColumnMeta,
      },
      {
        accessorKey: "firstName",
        header: messages.users.firstName,
        meta: { sortKey: "firstName" } satisfies SortableColumnMeta,
        cell: ({ row }) =>
          `${row.original.firstName} ${row.original.lastName}`,
      },
      {
        accessorKey: "status",
        header: messages.common.status,
        meta: { sortKey: "status" } satisfies SortableColumnMeta,
        cell: ({ row }) => (
          <StatusBadge entityType="user" code={row.original.status} />
        ),
      },
      {
        id: "roles",
        header: messages.users.roles,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.roles.map((r) => (
              <Badge key={r.id} variant="secondary">
                {r.displayName}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        id: "actions",
        header: messages.common.actions,
        cell: ({ row }) => {
          const isSelf = row.original.id === currentUser?.id;
          return (
            <div className="flex items-center gap-1">
              <Can permission="users:update">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={messages.common.edit}
                  onClick={() => {
                    setEditingUser(row.original);
                    editForm.reset({
                      firstName: row.original.firstName,
                      lastName: row.original.lastName,
                      status: row.original.status,
                    });
                  }}
                >
                  <PencilIcon className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={isSelf}
                  aria-label={messages.users.assignRoles}
                  onClick={() => {
                    setRolesUser(row.original);
                    setSelectedRoleIds(row.original.roles.map((r) => r.id));
                  }}
                >
                  <ShieldIcon className="size-4" />
                </Button>
              </Can>
              <Can permission="users:delete">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={isSelf}
                  aria-label={messages.common.delete}
                  onClick={() => setDeletingUser(row.original)}
                >
                  <Trash2Icon className="size-4 text-destructive" />
                </Button>
              </Can>
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser?.id]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {messages.users.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.users.description}
          </p>
        </div>
        <Can permission="users:create">
          <Button
            type="button"
            onClick={() => {
              setSelectedRoleIds([]);
              createForm.reset({
                email: "",
                firstName: "",
                lastName: "",
                password: "",
                status: "active",
              });
              setCreateOpen(true);
            }}
          >
            <PlusIcon className="mr-1 size-4" />
            {messages.users.newUser}
          </Button>
        </Can>
      </div>

      <DataTable
        columns={columns}
        data={usersQuery.data?.data ?? []}
        meta={usersQuery.data?.meta}
        isLoading={usersQuery.isLoading}
        ariaLabel={messages.users.title}
        searchValue={state.search}
        onSearchChange={(search) => updateQuery({ search, page: 1 })}
        sortBy={state.sortBy}
        sortOrder={state.sortOrder}
        onSortChange={(sortBy, sortOrder) =>
          updateQuery({ sortBy, sortOrder, page: 1 })
        }
        onPageChange={(page) => updateQuery({ page })}
        toolbarSlot={
          <StatusSelect
            entityType="user"
            includeAll
            value={statusFilter}
            onValueChange={(val) =>
              updateQuery({ status: val || undefined, page: 1 })
            }
            className="w-44"
          />
        }
      />

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{messages.users.newUser}</DialogTitle>
            <DialogDescription>
              {messages.users.newUserDescription}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={createForm.handleSubmit((values) =>
              createMutation.mutate(values)
            )}
            noValidate
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="user-email">
                  {messages.auth.email}
                </FieldLabel>
                <Input
                  id="user-email"
                  type="email"
                  spellCheck={false}
                  aria-invalid={Boolean(createForm.formState.errors.email)}
                  {...createForm.register("email")}
                />
                <FieldError errors={[createForm.formState.errors.email]} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="user-first">
                    {messages.users.firstName}
                  </FieldLabel>
                  <Input
                    id="user-first"
                    aria-invalid={Boolean(createForm.formState.errors.firstName)}
                    {...createForm.register("firstName")}
                  />
                  <FieldError
                    errors={[createForm.formState.errors.firstName]}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="user-last">
                    {messages.users.lastName}
                  </FieldLabel>
                  <Input
                    id="user-last"
                    aria-invalid={Boolean(createForm.formState.errors.lastName)}
                    {...createForm.register("lastName")}
                  />
                  <FieldError errors={[createForm.formState.errors.lastName]} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="user-password">
                  {messages.auth.password}
                </FieldLabel>
                <Input
                  id="user-password"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(createForm.formState.errors.password)}
                  {...createForm.register("password")}
                />
                <FieldDescription>
                  {messages.auth.passwordPolicyHint}
                </FieldDescription>
                <FieldError errors={[createForm.formState.errors.password]} />
              </Field>
              <Field>
                <FieldLabel>{messages.common.status}</FieldLabel>
                <StatusSelect
                  entityType="user"
                  excludeCodes={["suspended"]}
                  value={createStatusValue}
                  onValueChange={(val) => createForm.setValue("status", val)}
                />
              </Field>
              <Field>
                <FieldLabel>{messages.users.roles}</FieldLabel>
                {rolesListQuery.isLoading ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-full" />
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(rolesListQuery.data?.data ?? []).map((role) => (
                      <label
                        key={role.id}
                        className="flex items-center gap-2 text-sm"
                      >
                        <Checkbox
                          checked={selectedRoleIds.includes(role.id)}
                          onCheckedChange={() => toggleRoleId(role.id)}
                        />
                        <span>{role.displayName}</span>
                      </label>
                    ))}
                  </div>
                )}
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                {messages.common.cancel}
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <>
                    <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                    {messages.common.saving}
                  </>
                ) : (
                  messages.common.create
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{messages.users.editUser}</DialogTitle>
            <DialogDescription>
              {messages.users.editUserDescription}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={editForm.handleSubmit((values) =>
              editMutation.mutate(values)
            )}
            noValidate
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="edit-first">
                  {messages.users.firstName}
                </FieldLabel>
                <Input
                  id="edit-first"
                  aria-invalid={Boolean(editForm.formState.errors.firstName)}
                  {...editForm.register("firstName")}
                />
                <FieldError errors={[editForm.formState.errors.firstName]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="edit-last">
                  {messages.users.lastName}
                </FieldLabel>
                <Input
                  id="edit-last"
                  aria-invalid={Boolean(editForm.formState.errors.lastName)}
                  {...editForm.register("lastName")}
                />
                <FieldError errors={[editForm.formState.errors.lastName]} />
              </Field>
              <Field>
                <FieldLabel>{messages.common.status}</FieldLabel>
                <StatusSelect
                  entityType="user"
                  value={editStatusValue}
                  disabled={editingUser?.id === currentUser?.id}
                  onValueChange={(val) => editForm.setValue("status", val)}
                />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingUser(null)}
              >
                {messages.common.cancel}
              </Button>
              <Button type="submit" disabled={editMutation.isPending}>
                {editMutation.isPending ? (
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

      {/* Assign Roles Dialog */}
      <Dialog
        open={Boolean(rolesUser)}
        onOpenChange={(open) => {
          if (!open) setRolesUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{messages.users.assignRoles}</DialogTitle>
            <DialogDescription>
              {formatMessage(messages.users.assignRolesDescription, {
                email: rolesUser?.email ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {rolesListQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-full" />
              </div>
            ) : (
              (rolesListQuery.data?.data ?? []).map((role) => (
                <label key={role.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={selectedRoleIds.includes(role.id)}
                    onCheckedChange={() => toggleRoleId(role.id)}
                  />
                  <span>{role.displayName}</span>
                  <span className="text-xs text-muted-foreground">
                    ({role.name})
                  </span>
                </label>
              ))
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRolesUser(null)}
            >
              {messages.common.cancel}
            </Button>
            <Button
              type="button"
              disabled={assignRolesMutation.isPending}
              onClick={() => assignRolesMutation.mutate()}
            >
              {assignRolesMutation.isPending ? (
                <>
                  <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                  {messages.common.saving}
                </>
              ) : (
                messages.common.save
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete User AlertDialog */}
      <AlertDialog
        open={Boolean(deletingUser)}
        onOpenChange={(open) => {
          if (!open) setDeletingUser(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{messages.users.deleteUser}</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingUser
                ? formatMessage(messages.users.deleteConfirm, {
                    email: deletingUser.email,
                  })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{messages.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deletingUser) deleteMutation.mutate(deletingUser.id);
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

export default function UsersPage() {
  return (
    <PermissionGuard permission="users:read">
      <UsersContent />
    </PermissionGuard>
  );
}

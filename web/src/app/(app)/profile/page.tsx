"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ActivityIcon,
  InfoIcon,
  Loader2Icon,
  ShieldCheckIcon,
  Trash2Icon,
  UploadIcon,
  UserIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/providers/auth-provider";
import { StatusBadge } from "@/components/status-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDateFormatter } from "@/hooks/use-date-formatter";
import {
  apiPaginatedRequest,
  apiRequest,
  apiUploadRequest,
  resolveApiAssetUrl,
} from "@/lib/api/client";
import { ApiClientError, mapApiValidationErrors } from "@/lib/api/errors";
import type { AuditLogItem, AuthUser } from "@/lib/api/types";
import { formatMessage, messages } from "@/lib/i18n/messages";

const ALLOWED_PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const profileSchema = z.object({
  firstName: z.string().trim().min(1, messages.validation.required).max(100),
  lastName: z.string().trim().min(1, messages.validation.required).max(100),
  email: z
    .string()
    .trim()
    .min(1, messages.validation.required)
    .email(messages.validation.invalidEmail)
    .max(255),
  currentPassword: z.string().optional(),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, messages.validation.required),
    newPassword: z
      .string()
      .min(10, messages.validation.passwordMinLength)
      .refine(
        (val) => new TextEncoder().encode(val).length <= 72,
        messages.validation.passwordMaxBytes
      ),
    confirmPassword: z.string().min(1, messages.validation.required),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: messages.validation.passwordsMismatch,
  });

type ProfileValues = z.infer<typeof profileSchema>;
type PasswordValues = z.infer<typeof passwordSchema>;

export default function ProfilePage() {
  const { user, logout, refreshUser } = useAuth();
  const { formatDateTime } = useDateFormatter();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [activityPage, setActivityPage] = useState(1);

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      firstName: user?.firstName ?? "",
      lastName: user?.lastName ?? "",
      email: user?.email ?? "",
      currentPassword: "",
    },
  });

  const passwordForm = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  useEffect(() => {
    if (user) {
      profileForm.reset({
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        currentPassword: "",
      });
    }
  }, [user, profileForm]);

  const watchedEmail = profileForm.watch("email");
  const normalizedUserEmail = (user?.email ?? "").trim().toLowerCase();
  const normalizedWatchedEmail = (watchedEmail ?? "").trim().toLowerCase();
  const isEmailChanged =
    Boolean(user) && normalizedWatchedEmail !== normalizedUserEmail;

  useEffect(() => {
    if (!isEmailChanged) {
      profileForm.clearErrors("currentPassword");
    }
  }, [isEmailChanged, profileForm]);

  const activityQuery = useQuery({
    queryKey: ["auth", "me", "activity", activityPage],
    queryFn: () =>
      apiPaginatedRequest<AuditLogItem>("/auth/me/activity", {
        query: {
          page: activityPage,
          limit: 10,
          sortOrder: "desc",
        },
      }),
    enabled: Boolean(user),
  });

  const uploadPhotoMutation = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return apiUploadRequest<{ avatarUrl: string }>(
        "/auth/me/avatar",
        formData
      );
    },
    onSuccess: async () => {
      setPhotoError(null);
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ["auth", "me", "activity"] });
      toast.success(messages.auth.photoUploaded);
    },
    onError: (error) => {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed;
      setPhotoError(msg);
      toast.error(msg);
    },
  });

  const removePhotoMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ success: boolean }>("/auth/me/avatar", {
        method: "DELETE",
      }),
    onSuccess: async () => {
      setPhotoError(null);
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ["auth", "me", "activity"] });
      toast.success(messages.auth.photoRemoved);
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed
      );
    },
  });

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
      setPhotoError(messages.auth.invalidPhotoType);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError(messages.auth.photoTooLarge);
      return;
    }

    uploadPhotoMutation.mutate(file);
  };

  const onSubmitProfile = async (values: ProfileValues) => {
    setProfileError(null);
    const trimmedFirst = values.firstName.trim();
    const trimmedLast = values.lastName.trim();
    const normalizedEmail = values.email.trim().toLowerCase();
    const namesChanged =
      trimmedFirst !== (user?.firstName ?? "") ||
      trimmedLast !== (user?.lastName ?? "");
    const emailChanged = normalizedEmail !== (user?.email ?? "").toLowerCase();

    if (emailChanged && !values.currentPassword?.trim()) {
      profileForm.setError("currentPassword", {
        message: messages.validation.required,
      });
      return;
    }

    if (!namesChanged && !emailChanged) {
      toast.success(messages.auth.profileUpdated);
      return;
    }

    try {
      if (emailChanged) {
        await apiRequest<AuthUser>("/auth/me/email", {
          method: "PATCH",
          body: {
            email: normalizedEmail,
            currentPassword: values.currentPassword ?? "",
          },
        });
      }

      if (namesChanged) {
        await apiRequest<AuthUser>("/auth/me", {
          method: "PATCH",
          body: {
            firstName: trimmedFirst,
            lastName: trimmedLast,
          },
        });
      }

      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ["auth", "me", "activity"] });
      toast.success(
        emailChanged && !namesChanged
          ? messages.auth.emailChanged
          : messages.auth.profileUpdated
      );
    } catch (error) {
      if (!mapApiValidationErrors(error, profileForm.setError)) {
        setProfileError(
          error instanceof ApiClientError
            ? error.message
            : messages.common.requestFailed
        );
      }
    }
  };

  const onSubmitPassword = async (values: PasswordValues) => {
    setPasswordError(null);
    try {
      await apiRequest<{ success: boolean }>("/auth/me/password", {
        method: "PATCH",
        body: {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        },
      });
      toast.success(messages.auth.passwordChanged);
      passwordForm.reset();
      await logout();
    } catch (error) {
      if (!mapApiValidationErrors(error, passwordForm.setError)) {
        setPasswordError(
          error instanceof ApiClientError
            ? error.message
            : messages.common.requestFailed
        );
      }
    }
  };

  const handleTabChange = () => {
    setPhotoError(null);
    setProfileError(null);
    setPasswordError(null);
    profileForm.reset({
      firstName: user?.firstName ?? "",
      lastName: user?.lastName ?? "",
      email: user?.email ?? "",
      currentPassword: "",
    });
    passwordForm.reset({
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    });
  };

  const fullName = user
    ? `${user.firstName} ${user.lastName}`.trim() || user.email
    : "";
  const initials = user
    ? `${user.firstName?.[0] ?? ""}${user.lastName?.[0] ?? ""}`.toUpperCase() ||
      user.email[0]?.toUpperCase() ||
      "U"
    : "U";
  const avatarSrc = resolveApiAssetUrl(user?.avatarUrl) ?? undefined;
  const activityItems = activityQuery.data?.data ?? [];
  const activityMeta = activityQuery.data?.meta;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {messages.auth.profileTitle}
        </h1>
        <p className="text-sm text-muted-foreground">
          {messages.auth.profileDescription}
        </p>
      </div>

      <Tabs
        defaultValue="general"
        onValueChange={handleTabChange}
        className="space-y-6"
      >
        <TabsList variant="line">
          <TabsTrigger value="general" className="gap-1.5">
            <UserIcon className="size-4" />
            {messages.auth.profileTabGeneral}
          </TabsTrigger>
          <TabsTrigger value="security" className="gap-1.5">
            <ShieldCheckIcon className="size-4" />
            {messages.auth.profileTabSecurity}
          </TabsTrigger>
          <TabsTrigger value="summary" className="gap-1.5">
            <InfoIcon className="size-4" />
            {messages.auth.profileTabSummary}
          </TabsTrigger>
          <TabsTrigger value="activity" className="gap-1.5">
            <ActivityIcon className="size-4" />
            {messages.auth.profileTabActivity}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="space-y-6">
          {/* Personal Information (Photo + Names) */}
          <Card>
            <CardHeader>
              <CardTitle>{messages.auth.personalInfoTitle}</CardTitle>
              <CardDescription>
                {messages.auth.personalInfoDescription}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-4">
                  <Avatar className="size-16 rounded-full">
                    {avatarSrc ? (
                      <AvatarImage src={avatarSrc} alt={fullName} />
                    ) : null}
                    <AvatarFallback className="text-lg">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{fullName}</div>
                    <div className="truncate text-sm text-muted-foreground">
                      {user?.email}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handlePhotoChange}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploadPhotoMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadPhotoMutation.isPending ? (
                      <>
                        <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                        {messages.auth.uploadingPhoto}
                      </>
                    ) : (
                      <>
                        <UploadIcon className="mr-1.5 size-4" />
                        {messages.auth.uploadPhoto}
                      </>
                    )}
                  </Button>
                  {avatarSrc ? (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={removePhotoMutation.isPending}
                      onClick={() => removePhotoMutation.mutate()}
                    >
                      {removePhotoMutation.isPending ? (
                        <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                      ) : (
                        <Trash2Icon className="mr-1.5 size-4 text-destructive" />
                      )}
                      {messages.auth.removePhoto}
                    </Button>
                  ) : null}
                </div>

                <p className="text-xs text-muted-foreground">
                  {messages.auth.photoRecommendation}
                </p>
                {photoError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {photoError}
                  </p>
                ) : null}
              </div>

              <Separator />

              <form
                onSubmit={profileForm.handleSubmit(onSubmitProfile)}
                noValidate
              >
                <FieldGroup>
                  {profileError ? (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {profileError}
                    </div>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="profileFirstName">
                        {messages.auth.firstName}
                      </FieldLabel>
                      <Input
                        id="profileFirstName"
                        type="text"
                        autoComplete="given-name"
                        aria-invalid={Boolean(
                          profileForm.formState.errors.firstName
                        )}
                        {...profileForm.register("firstName")}
                      />
                      <FieldError
                        errors={[profileForm.formState.errors.firstName]}
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="profileLastName">
                        {messages.auth.lastName}
                      </FieldLabel>
                      <Input
                        id="profileLastName"
                        type="text"
                        autoComplete="family-name"
                        aria-invalid={Boolean(
                          profileForm.formState.errors.lastName
                        )}
                        {...profileForm.register("lastName")}
                      />
                      <FieldError
                        errors={[profileForm.formState.errors.lastName]}
                      />
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="profileEmail">
                      {messages.auth.newEmail}
                    </FieldLabel>
                    <Input
                      id="profileEmail"
                      type="email"
                      autoComplete="email"
                      aria-invalid={Boolean(profileForm.formState.errors.email)}
                      {...profileForm.register("email")}
                    />
                    <FieldError errors={[profileForm.formState.errors.email]} />
                  </Field>

                  {isEmailChanged ? (
                    <Field>
                      <FieldLabel
                        htmlFor="profileEmailCurrentPassword"
                        className="flex flex-wrap items-baseline gap-1.5"
                      >
                        <span>{messages.auth.currentPassword}</span>
                        <span className="text-xs font-normal text-muted-foreground">
                          ({messages.auth.confirmEmailChangeHint})
                        </span>
                      </FieldLabel>
                      <Input
                        id="profileEmailCurrentPassword"
                        type="password"
                        autoComplete="current-password"
                        aria-invalid={Boolean(
                          profileForm.formState.errors.currentPassword
                        )}
                        {...profileForm.register("currentPassword")}
                      />
                      <FieldError
                        errors={[profileForm.formState.errors.currentPassword]}
                      />
                    </Field>
                  ) : null}

                  <Field>
                    <Button
                      type="submit"
                      disabled={profileForm.formState.isSubmitting}
                    >
                      {profileForm.formState.isSubmitting ? (
                        <>
                          <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                          {messages.common.saving}
                        </>
                      ) : (
                        messages.common.save
                      )}
                    </Button>
                  </Field>
                </FieldGroup>
              </form>
            </CardContent>
          </Card>

        </TabsContent>

        <TabsContent value="security" className="space-y-6">
          {/* Change Password */}
          <Card>
            <CardHeader>
              <CardTitle>{messages.auth.changePasswordTitle}</CardTitle>
              <CardDescription>
                {messages.auth.changePasswordDescription}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={passwordForm.handleSubmit(onSubmitPassword)}
                noValidate
              >
                <FieldGroup>
                  {passwordError ? (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {passwordError}
                    </div>
                  ) : null}

                  <Field>
                    <FieldLabel htmlFor="currentPassword">
                      {messages.auth.currentPassword}
                    </FieldLabel>
                    <Input
                      id="currentPassword"
                      type="password"
                      autoComplete="current-password"
                      aria-invalid={Boolean(
                        passwordForm.formState.errors.currentPassword
                      )}
                      {...passwordForm.register("currentPassword")}
                    />
                    <FieldError
                      errors={[passwordForm.formState.errors.currentPassword]}
                    />
                  </Field>

                  <Field>
                    <FieldLabel
                      htmlFor="newPassword"
                      className="flex flex-wrap items-baseline gap-1.5"
                    >
                      <span>{messages.auth.newPassword}</span>
                      <span className="text-xs font-normal text-muted-foreground">
                        ({messages.auth.passwordPolicyHint})
                      </span>
                    </FieldLabel>
                    <Input
                      id="newPassword"
                      type="password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(
                        passwordForm.formState.errors.newPassword
                      )}
                      {...passwordForm.register("newPassword")}
                    />
                    <FieldError
                      errors={[passwordForm.formState.errors.newPassword]}
                    />
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="confirmPassword">
                      {messages.auth.confirmPassword}
                    </FieldLabel>
                    <Input
                      id="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(
                        passwordForm.formState.errors.confirmPassword
                      )}
                      {...passwordForm.register("confirmPassword")}
                    />
                    <FieldError
                      errors={[passwordForm.formState.errors.confirmPassword]}
                    />
                  </Field>

                  <Field>
                    <Button
                      type="submit"
                      disabled={passwordForm.formState.isSubmitting}
                    >
                      {passwordForm.formState.isSubmitting ? (
                        <>
                          <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                          {messages.common.saving}
                        </>
                      ) : (
                        messages.common.save
                      )}
                    </Button>
                  </Field>
                </FieldGroup>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="summary" className="space-y-6">
          {/* Account Summary */}
          <Card>
            <CardHeader>
              <CardTitle>{messages.auth.accountSummaryTitle}</CardTitle>
              <CardDescription>
                {messages.auth.accountSummaryDescription}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-muted-foreground">
                    {messages.auth.accountStatus}
                  </dt>
                  <dd>
                    {user?.status ? (
                      <StatusBadge entityType="user" code={user.status} />
                    ) : null}
                  </dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-xs font-medium text-muted-foreground">
                    {messages.auth.assignedRoles}
                  </dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {(user?.roles ?? []).map((role) => (
                      <Badge key={role} variant="secondary">
                        {role}
                      </Badge>
                    ))}
                  </dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-xs font-medium text-muted-foreground">
                    {messages.auth.memberSince}
                  </dt>
                  <dd className="text-sm">
                    {formatDateTime(user?.createdAt, messages.auth.never)}
                  </dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-xs font-medium text-muted-foreground">
                    {messages.auth.lastLogin}
                  </dt>
                  <dd className="text-sm">
                    {formatDateTime(user?.lastLoginAt, messages.auth.never)}
                  </dd>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <dt className="text-xs font-medium text-muted-foreground">
                    {messages.auth.assignedPermissions}
                  </dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {(user?.permissions ?? []).length > 0 ? (
                      [...(user?.permissions ?? [])]
                        .sort()
                        .map((permission) => (
                          <Badge
                            key={permission}
                            variant="outline"
                            className="font-mono text-xs"
                          >
                            {permission}
                          </Badge>
                        ))
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {messages.auth.noPermissions}
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="space-y-6">
          {/* Personal Activity */}
          <Card>
            <CardHeader>
              <CardTitle>{messages.auth.personalActivityTitle}</CardTitle>
              <CardDescription>
                {messages.auth.personalActivityDescription}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {activityQuery.isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-10 w-full" />
                  ))}
                </div>
              ) : activityItems.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {messages.auth.noActivity}
                </p>
              ) : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{messages.auth.activityAction}</TableHead>
                        <TableHead>{messages.auth.activityResource}</TableHead>
                        <TableHead>{messages.auth.activityIp}</TableHead>
                        <TableHead>{messages.auth.activityDate}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activityItems.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="font-mono text-xs font-medium">
                            {item.action}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {item.resourceType}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {item.ipAddress ?? "-"}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {formatDateTime(item.createdAt, "-")}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {activityMeta && activityMeta.totalPages > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span>
                    {formatMessage(messages.common.pageOf, {
                      page: activityMeta.page,
                      totalPages: activityMeta.totalPages,
                      total: activityMeta.total,
                    })}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={activityMeta.page <= 1}
                      onClick={() => setActivityPage((p) => Math.max(1, p - 1))}
                    >
                      {messages.common.previous}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={activityMeta.page >= activityMeta.totalPages}
                      onClick={() => setActivityPage((p) => p + 1)}
                    >
                      {messages.common.next}
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

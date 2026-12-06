"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  FileSpreadsheetIcon,
  Loader2Icon,
  PaletteIcon,
  SaveIcon,
  ScaleIcon,
  ServerCogIcon,
  ShieldIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Can } from "@/components/auth/can";
import { PermissionGuard } from "@/components/auth/permission-guard";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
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
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  apiRequest,
  apiUploadRequest,
  resolveApiAssetUrl,
} from "@/lib/api/client";
import { ApiClientError } from "@/lib/api/errors";
import type { ConfigurationItem } from "@/lib/api/types";
import { messages } from "@/lib/i18n/messages";

const ALLOWED_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const DATE_FORMAT_OPTIONS = [
  { value: "YYYY-MM-DD", label: "YYYY-MM-DD (2026-12-05)" },
  { value: "DD/MM/YYYY", label: "DD/MM/YYYY (05/12/2026)" },
  { value: "MM/DD/YYYY", label: "MM/DD/YYYY (12/05/2026)" },
  { value: "MMM D, YYYY", label: "MMM D, YYYY (Dec 5, 2026)" },
];

const GROUP_ORDER = [
  "branding",
  "general",
  "system",
  "security",
  "legal",
  "reports",
];

type AssetKey = "site.logo" | "site.icon" | "site.login_image";
type AssetEndpoint =
  | "/configuration/logo"
  | "/configuration/icon"
  | "/configuration/login-image";

const ASSET_KEYS = new Set<string>([
  "site.logo",
  "site.icon",
  "site.login_image",
]);

const TEXTAREA_KEYS = new Set<string>([
  "legal.terms_of_service",
  "legal.privacy_policy",
]);

function getTimeZoneOptions(): string[] {
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      const list = Intl.supportedValuesOf("timeZone");
      return list.includes("UTC") ? list : ["UTC", ...list];
    }
  } catch {
    // Fallback below
  }
  return [
    "UTC",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Bogota",
    "America/Mexico_City",
    "America/Sao_Paulo",
    "Europe/London",
    "Europe/Madrid",
    "Asia/Tokyo",
  ];
}

const TIMEZONE_OPTIONS = getTimeZoneOptions();

function getGroupIcon(group: string) {
  switch (group) {
    case "branding":
      return <PaletteIcon className="size-4" />;
    case "general":
      return <SlidersHorizontalIcon className="size-4" />;
    case "system":
      return <ServerCogIcon className="size-4" />;
    case "security":
      return <ShieldIcon className="size-4" />;
    case "legal":
      return <ScaleIcon className="size-4" />;
    case "reports":
      return <FileSpreadsheetIcon className="size-4" />;
    default:
      return null;
  }
}

function ConfigurationContent() {
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canUpdate = hasPermission("configuration:update");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const loginImageInputRef = useRef<HTMLInputElement | null>(null);

  const configQuery = useQuery({
    queryKey: ["configuration"],
    queryFn: async () => {
      const res = await apiRequest<ConfigurationItem[]>("/configuration", {
        method: "GET",
      });
      return res.data;
    },
  });

  const [draftOverrides, setDraftOverrides] = useState<Record<string, string>>(
    {}
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const getDraftValue = (item: ConfigurationItem) =>
    draftOverrides[item.key] ?? item.value ?? "";

  const groupedEntries = useMemo(() => {
    const groups = new Map<string, ConfigurationItem[]>();
    for (const item of configQuery.data ?? []) {
      const list = groups.get(item.group) ?? [];
      list.push(item);
      groups.set(item.group, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => {
      const idxA = GROUP_ORDER.indexOf(a);
      const idxB = GROUP_ORDER.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [configQuery.data]);

  const setDraftValue = (key: string, val: string) => {
    setDraftOverrides((prev) => ({
      ...prev,
      [key]: val,
    }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const items = configQuery.data ?? [];
      const entries = items
        .filter((item) => !ASSET_KEYS.has(item.key))
        .map((item) => {
          const raw = getDraftValue(item).trim();
          return {
            key: item.key,
            value: raw ? raw : null,
          };
        });
      return apiRequest<ConfigurationItem[]>("/configuration", {
        method: "PUT",
        body: { entries },
      });
    },
    onSuccess: (response) => {
      queryClient.setQueryData(["configuration"], response.data);
      setFieldErrors({});
      setDraftOverrides({});
      toast.success(messages.configuration.updated);
      void queryClient.invalidateQueries({ queryKey: ["configuration-public"] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError && error.code === "VALIDATION_ERROR") {
        const items = (configQuery.data ?? []).filter(
          (item) => !ASSET_KEYS.has(item.key)
        );
        const nextErrors: Record<string, string> = {};
        for (const detail of error.details) {
          const match = /^entries\.(\d+)\.value$/.exec(detail.field);
          if (match) {
            const item = items[Number(match[1])];
            if (item) {
              nextErrors[item.key] = detail.message;
            }
          }
        }
        setFieldErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) return;
      }
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed
      );
    },
  });

  const uploadAssetMutation = useMutation({
    mutationFn: ({
      endpoint,
      file,
    }: {
      key: AssetKey;
      endpoint: AssetEndpoint;
      file: File;
    }) => {
      const formData = new FormData();
      formData.append("file", file);
      return apiUploadRequest<ConfigurationItem[]>(endpoint, formData);
    },
    onSuccess: (response, variables) => {
      queryClient.setQueryData(["configuration"], response.data);
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[variables.key];
        return copy;
      });
      toast.success(
        variables.key === "site.icon"
          ? messages.configuration.iconUploaded
          : variables.key === "site.login_image"
            ? messages.configuration.loginImageUploaded
            : messages.configuration.logoUploaded
      );
      void queryClient.invalidateQueries({ queryKey: ["configuration-public"] });
    },
    onError: (error, variables) => {
      const message =
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed;
      setFieldErrors((prev) => ({ ...prev, [variables.key]: message }));
      toast.error(message);
    },
  });

  const removeAssetMutation = useMutation({
    mutationFn: ({
      key,
      resetValue,
    }: {
      key: AssetKey;
      resetValue: string | null;
    }) =>
      apiRequest<ConfigurationItem[]>("/configuration", {
        method: "PUT",
        body: { entries: [{ key, value: resetValue }] },
      }),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(["configuration"], response.data);
      toast.success(
        variables.key === "site.icon"
          ? messages.configuration.iconRemoved
          : variables.key === "site.login_image"
            ? messages.configuration.loginImageRemoved
            : messages.configuration.logoRemoved
      );
      void queryClient.invalidateQueries({ queryKey: ["configuration-public"] });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : messages.common.requestFailed
      );
    },
  });

  const handleAssetFileChange = (
    key: AssetKey,
    endpoint: AssetEndpoint,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      setFieldErrors((prev) => ({
        ...prev,
        [key]: messages.configuration.invalidLogoType,
      }));
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setFieldErrors((prev) => ({
        ...prev,
        [key]: messages.configuration.logoTooLarge,
      }));
      return;
    }

    uploadAssetMutation.mutate({ key, endpoint, file });
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {messages.configuration.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.configuration.description}
          </p>
        </div>
        <Can permission="configuration:update">
          <Button
            type="button"
            disabled={configQuery.isLoading || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending ? (
              <>
                <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                {messages.common.saving}
              </>
            ) : (
              <>
                <SaveIcon className="mr-1.5 size-4" />
                {messages.common.save}
              </>
            )}
          </Button>
        </Can>
      </div>

      {configQuery.isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-64 w-full" />
        </div>
      ) : groupedEntries.length > 0 ? (
        <Tabs defaultValue={groupedEntries[0][0]} className="space-y-6">
          <TabsList variant="line">
            {groupedEntries.map(([groupName]) => {
              const groupLabel =
                messages.configuration.groups[groupName] ?? groupName;
              return (
                <TabsTrigger
                  key={groupName}
                  value={groupName}
                  className="gap-1.5 capitalize"
                >
                  {getGroupIcon(groupName)}
                  {groupLabel}
                </TabsTrigger>
              );
            })}
          </TabsList>

          {groupedEntries.map(([groupName, items]) => {
            const groupLabel =
              messages.configuration.groups[groupName] ?? groupName;
            return (
              <TabsContent key={groupName} value={groupName}>
                <Card>
                  <CardHeader>
                    <CardTitle className="capitalize">{groupLabel}</CardTitle>
                    <CardDescription>
                      {messages.configuration.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    {items.map((item) => {
                      const localized = messages.configuration.keys[item.key];
                      const label = localized?.label ?? item.key;
                      const description =
                        localized?.description ?? item.description;

                      if (ASSET_KEYS.has(item.key)) {
                        const assetKey = item.key as AssetKey;
                        const endpoint: AssetEndpoint =
                          assetKey === "site.icon"
                            ? "/configuration/icon"
                            : assetKey === "site.login_image"
                              ? "/configuration/login-image"
                              : "/configuration/logo";
                        const inputRef =
                          assetKey === "site.icon"
                            ? iconInputRef
                            : assetKey === "site.login_image"
                              ? loginImageInputRef
                              : fileInputRef;
                        const assetSrc = resolveApiAssetUrl(item.value);
                        const isUploading =
                          uploadAssetMutation.isPending &&
                          uploadAssetMutation.variables?.key === assetKey;
                        const isRemoving =
                          removeAssetMutation.isPending &&
                          removeAssetMutation.variables?.key === assetKey;
                        const canReset =
                          assetKey === "site.icon"
                            ? Boolean(
                                item.value && item.value !== "/favicon.ico"
                              )
                            : assetKey === "site.login_image"
                              ? Boolean(
                                  item.value && item.value !== "/login-bg.jpg"
                                )
                              : Boolean(assetSrc);
                        const uploadLabel =
                          assetKey === "site.icon"
                            ? messages.configuration.uploadIcon
                            : assetKey === "site.login_image"
                              ? messages.configuration.uploadLoginImage
                              : messages.configuration.uploadLogo;
                        const removeLabel =
                          assetKey === "site.icon"
                            ? messages.configuration.removeIcon
                            : assetKey === "site.login_image"
                              ? messages.configuration.removeLoginImage
                              : messages.configuration.removeLogo;
                        const recommendation =
                          assetKey === "site.icon"
                            ? messages.configuration.iconRecommendation
                            : assetKey === "site.login_image"
                              ? messages.configuration.loginImageRecommendation
                              : messages.configuration.logoRecommendation;

                        return (
                          <Field key={item.id}>
                            <div className="flex items-center gap-2">
                              <FieldLabel htmlFor={`cfg-${assetKey}`}>
                                {label}
                              </FieldLabel>
                              {item.isPublic ? (
                                <Badge variant="secondary">
                                  {messages.configuration.publicBadge}
                                </Badge>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-4">
                              <div className="flex size-16 items-center justify-center overflow-hidden rounded-lg border bg-muted/40 p-1">
                                {assetSrc ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={assetSrc}
                                    alt={label}
                                    className="max-h-14 max-w-14 object-contain"
                                  />
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    —
                                  </span>
                                )}
                              </div>

                              {canUpdate ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    ref={inputRef}
                                    id={`cfg-${assetKey}`}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    onChange={(e) =>
                                      handleAssetFileChange(
                                        assetKey,
                                        endpoint,
                                        e
                                      )
                                    }
                                  />
                                  <Button
                                    type="button"
                                    variant="outline"
                                    disabled={isUploading}
                                    onClick={() => inputRef.current?.click()}
                                  >
                                    {isUploading ? (
                                      <>
                                        <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                                        {messages.configuration.uploadingLogo}
                                      </>
                                    ) : (
                                      <>
                                        <UploadIcon className="mr-1.5 size-4" />
                                        {uploadLabel}
                                      </>
                                    )}
                                  </Button>
                                  {canReset ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      disabled={isRemoving}
                                      onClick={() =>
                                        removeAssetMutation.mutate({
                                          key: assetKey,
                                          resetValue:
                                            assetKey === "site.icon"
                                              ? "/favicon.ico"
                                              : assetKey === "site.login_image"
                                                ? "/login-bg.jpg"
                                                : null,
                                        })
                                      }
                                    >
                                      {isRemoving ? (
                                        <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                                      ) : (
                                        <Trash2Icon className="mr-1.5 size-4 text-destructive" />
                                      )}
                                      {removeLabel}
                                    </Button>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>

                            <FieldDescription>{recommendation}</FieldDescription>
                            {fieldErrors[item.key] ? (
                              <FieldError
                                errors={[{ message: fieldErrors[item.key] }]}
                              />
                            ) : null}
                          </Field>
                        );
                      }

                      const currentValue = getDraftValue(item);

                      return (
                        <Field key={item.id}>
                          <div className="flex items-center gap-2">
                            <FieldLabel htmlFor={`cfg-${item.key}`}>
                              {label}
                            </FieldLabel>
                            {item.isPublic ? (
                              <Badge variant="secondary">
                                {messages.configuration.publicBadge}
                              </Badge>
                            ) : null}
                            <Badge variant="outline">{item.valueType}</Badge>
                          </div>

                          {item.key === "general.timezone" ? (
                            <Select
                              value={currentValue || "UTC"}
                              disabled={!canUpdate}
                              onValueChange={(val) =>
                                setDraftValue(item.key, val ?? "UTC")
                              }
                            >
                              <SelectTrigger id={`cfg-${item.key}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {TIMEZONE_OPTIONS.map((tz) => (
                                  <SelectItem key={tz} value={tz}>
                                    {tz}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : item.key === "general.date_format" ? (
                            <Select
                              value={currentValue || "YYYY-MM-DD"}
                              disabled={!canUpdate}
                              onValueChange={(val) =>
                                setDraftValue(item.key, val ?? "YYYY-MM-DD")
                              }
                            >
                              <SelectTrigger id={`cfg-${item.key}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {DATE_FORMAT_OPTIONS.map((fmt) => (
                                  <SelectItem key={fmt.value} value={fmt.value}>
                                    {fmt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : item.valueType === "boolean" ? (
                            <label
                              htmlFor={`cfg-${item.key}`}
                              className="flex items-center gap-2 text-sm"
                            >
                              <Checkbox
                                id={`cfg-${item.key}`}
                                checked={currentValue === "true"}
                                disabled={!canUpdate}
                                onCheckedChange={(checked) =>
                                  setDraftValue(
                                    item.key,
                                    checked === true ? "true" : "false"
                                  )
                                }
                              />
                              <span>{messages.configuration.booleanEnabled}</span>
                            </label>
                          ) : TEXTAREA_KEYS.has(item.key) ? (
                            <Textarea
                              id={`cfg-${item.key}`}
                              rows={6}
                              value={currentValue}
                              readOnly={!canUpdate}
                              placeholder={messages.configuration.emptyValue}
                              aria-invalid={Boolean(fieldErrors[item.key])}
                              onChange={(e) =>
                                setDraftValue(item.key, e.target.value)
                              }
                            />
                          ) : (
                            <Input
                              id={`cfg-${item.key}`}
                              type={
                                item.valueType === "number" ? "number" : "text"
                              }
                              value={currentValue}
                              readOnly={!canUpdate}
                              placeholder={messages.configuration.emptyValue}
                              aria-invalid={Boolean(fieldErrors[item.key])}
                              onChange={(e) =>
                                setDraftValue(item.key, e.target.value)
                              }
                            />
                          )}

                          {description ? (
                            <FieldDescription>{description}</FieldDescription>
                          ) : null}
                          {fieldErrors[item.key] ? (
                            <FieldError
                              errors={[{ message: fieldErrors[item.key] }]}
                            />
                          ) : null}
                        </Field>
                      );
                    })}
                  </CardContent>
                </Card>
              </TabsContent>
            );
          })}
        </Tabs>
      ) : null}
    </div>
  );
}

export default function ConfigurationPage() {
  return (
    <PermissionGuard permission="configuration:read">
      <ConfigurationContent />
    </PermissionGuard>
  );
}

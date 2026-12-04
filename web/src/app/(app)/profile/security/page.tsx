"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/providers/auth-provider";
import { apiRequest } from "@/lib/api/client";
import { ApiClientError, mapApiValidationErrors } from "@/lib/api/errors";
import { messages } from "@/lib/i18n/messages";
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
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z
      .string()
      .min(10, messages.auth.passwordPolicyHint)
      .refine(
        (val) => new TextEncoder().encode(val).length <= 72,
        messages.auth.passwordPolicyHint
      ),
    confirmPassword: z.string().min(1),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: messages.validation.passwordsMismatch,
  });

type PasswordValues = z.infer<typeof passwordSchema>;

export default function SecurityPage() {
  const { logout } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (values: PasswordValues) => {
    setFormError(null);
    try {
      await apiRequest<{ success: boolean }>("/auth/me/password", {
        method: "PATCH",
        body: {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        },
      });
      toast.success(messages.auth.passwordChanged);
      form.reset();
      await logout();
    } catch (error) {
      if (!mapApiValidationErrors(error, form.setError)) {
        setFormError(
          error instanceof ApiClientError
            ? error.message
            : messages.common.requestFailed
        );
      }
    }
  };

  return (
    <div className="max-w-lg space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {messages.auth.changePasswordTitle}
        </h1>
        <p className="text-sm text-muted-foreground">
          {messages.auth.changePasswordDescription}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{messages.auth.changePasswordTitle}</CardTitle>
          <CardDescription>{messages.auth.passwordPolicyHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
            <FieldGroup>
              {formError ? (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {formError}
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
                  aria-invalid={Boolean(form.formState.errors.currentPassword)}
                  {...form.register("currentPassword")}
                />
                <FieldError errors={[form.formState.errors.currentPassword]} />
              </Field>

              <Field>
                <FieldLabel htmlFor="newPassword">
                  {messages.auth.newPassword}
                </FieldLabel>
                <Input
                  id="newPassword"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(form.formState.errors.newPassword)}
                  {...form.register("newPassword")}
                />
                <FieldDescription>
                  {messages.auth.passwordPolicyHint}
                </FieldDescription>
                <FieldError errors={[form.formState.errors.newPassword]} />
              </Field>

              <Field>
                <FieldLabel htmlFor="confirmPassword">
                  {messages.auth.confirmPassword}
                </FieldLabel>
                <Input
                  id="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(form.formState.errors.confirmPassword)}
                  {...form.register("confirmPassword")}
                />
                <FieldError errors={[form.formState.errors.confirmPassword]} />
              </Field>

              <Field>
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? (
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
    </div>
  );
}

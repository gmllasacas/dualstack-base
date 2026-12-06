"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { EyeIcon, EyeOffIcon, ShieldCheckIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/providers/auth-provider";
import { usePublicConfiguration } from "@/hooks/use-public-configuration";
import { ApiClientError, mapApiValidationErrors } from "@/lib/api/errors";
import { messages } from "@/lib/i18n/messages";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

const loginSchema = z.object({
  email: z.string().email(messages.validation.invalidEmail),
  password: z.string().min(1, messages.validation.required),
  rememberMe: z.boolean(),
});

type LoginValues = z.infer<typeof loginSchema>;
type LegalModalKind = "terms" | "privacy" | null;

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const router = useRouter();
  const { login } = useAuth();
  const { config } = usePublicConfiguration();
  const [showPassword, setShowPassword] = useState(false);
  const [legalModal, setLegalModal] = useState<LegalModalKind>(null);

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", rememberMe: false },
  });

  const rememberMe = form.watch("rememberMe");

  const onSubmit = async (values: LoginValues) => {
    try {
      await login(values.email, values.password, values.rememberMe);
      router.replace("/dashboard");
    } catch (error) {
      if (mapApiValidationErrors(error, form.setError)) {
        if (error instanceof ApiClientError) {
          toast.error(error.details?.[0]?.message || error.message);
        }
        return;
      }

      const errorMessage =
        error instanceof ApiClientError
          ? error.statusCode === 401
            ? messages.auth.invalidCredentials
            : error.message
          : error instanceof Error
            ? error.message
            : messages.common.requestFailed;

      toast.error(errorMessage);
    }
  };

  const appTitle = config.siteTitle || messages.appName;
  const appSubtitle = config.siteSubtitle || messages.adminConsole;

  const legalTitle =
    legalModal === "terms"
      ? messages.auth.termsOfService
      : messages.auth.privacyPolicy;
  const legalBody =
    legalModal === "terms"
      ? config.legalTermsOfService?.trim() || messages.auth.termsEmpty
      : config.legalPrivacyPolicy?.trim() || messages.auth.privacyEmpty;

  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <Card className="overflow-hidden p-0">
        <CardContent className="grid p-0 md:grid-cols-2">
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            noValidate
            className="p-6 md:p-8"
          >
            <FieldGroup>
              <div className="flex flex-col items-center gap-2 text-center">
                <div className="flex items-center gap-2">
                  {config.siteLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={config.siteLogo}
                      alt={appTitle}
                      className="h-8 w-auto object-contain"
                    />
                  ) : null}
                  <span className="text-sm font-semibold text-muted-foreground">
                    {appTitle}
                  </span>
                </div>
                <h1 className="text-2xl font-bold">
                  {messages.auth.loginTitle}
                </h1>
                <p className="text-balance text-sm text-muted-foreground">
                  {messages.auth.loginDescription}
                </p>
              </div>

              <Field>
                <FieldLabel htmlFor="email">{messages.auth.email}</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  placeholder="admin@example.com"
                  aria-invalid={Boolean(form.formState.errors.email)}
                  {...form.register("email")}
                />
                <FieldError errors={[form.formState.errors.email]} />
              </Field>

              <Field>
                <FieldLabel htmlFor="password">
                  {messages.auth.password}
                </FieldLabel>
                <div className="relative flex items-center">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    className="pr-10"
                    aria-invalid={Boolean(form.formState.errors.password)}
                    {...form.register("password")}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute right-1"
                    aria-label={
                      showPassword
                        ? messages.auth.hidePassword
                        : messages.auth.showPassword
                    }
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? (
                      <EyeOffIcon className="size-4" />
                    ) : (
                      <EyeIcon className="size-4" />
                    )}
                  </Button>
                </div>
                <FieldError errors={[form.formState.errors.password]} />
              </Field>

              <Field orientation="horizontal">
                <Checkbox
                  id="rememberMe"
                  checked={rememberMe}
                  onCheckedChange={(checked) =>
                    form.setValue("rememberMe", checked === true)
                  }
                />
                <FieldLabel
                  htmlFor="rememberMe"
                  className="cursor-pointer font-normal"
                >
                  {messages.auth.rememberMe}
                </FieldLabel>
              </Field>

              <Field>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={form.formState.isSubmitting}
                >
                  {form.formState.isSubmitting
                    ? messages.auth.signingIn
                    : messages.auth.signIn}
                </Button>
              </Field>
            </FieldGroup>
          </form>

          <div className="relative hidden bg-muted md:block">
            {config.siteLoginImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={config.siteLoginImage}
                alt={appTitle}
                className="absolute inset-0 h-full w-full object-cover dark:brightness-[0.8]"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
                {config.siteLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={config.siteLogo}
                    alt={appTitle}
                    className="max-h-20 max-w-44 object-contain opacity-80"
                  />
                ) : (
                  <div className="flex size-14 items-center justify-center rounded-2xl border bg-background/80 shadow-xs">
                    <ShieldCheckIcon className="size-7 text-primary" />
                  </div>
                )}
                <div className="space-y-1">
                  <p className="text-base font-semibold text-foreground">
                    {appTitle}
                  </p>
                  <p className="text-xs text-muted-foreground">{appSubtitle}</p>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="px-6 text-center text-xs text-balance text-muted-foreground">
        {messages.auth.termsAgreementPrefix}
        <button
          type="button"
          className="cursor-pointer underline underline-offset-4 hover:text-primary"
          onClick={() => setLegalModal("terms")}
        >
          {messages.auth.termsOfService}
        </button>
        {messages.auth.termsAgreementMiddle}
        <button
          type="button"
          className="cursor-pointer underline underline-offset-4 hover:text-primary"
          onClick={() => setLegalModal("privacy")}
        >
          {messages.auth.privacyPolicy}
        </button>
        {messages.auth.termsAgreementSuffix}
      </div>

      <Dialog
        open={Boolean(legalModal)}
        onOpenChange={(open) => {
          if (!open) setLegalModal(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{legalTitle}</DialogTitle>
            <DialogDescription>{appTitle}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
            {legalBody}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setLegalModal(null)}
            >
              {messages.common.close}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

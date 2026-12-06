"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangleIcon } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { useAuth } from "@/components/providers/auth-provider";
import { usePublicConfiguration } from "@/hooks/use-public-configuration";

export default function Page() {
  const router = useRouter();
  const { isLoading, isAuthenticated } = useAuth();
  const { config } = usePublicConfiguration();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace("/dashboard");
    }
  }, [isLoading, isAuthenticated, router]);

  return (
    <div className="flex min-h-svh w-full flex-col items-center justify-center gap-4 bg-muted p-6 md:p-10">
      <div className="w-full max-w-sm space-y-4 md:max-w-3xl">
        {config.systemMaintenanceMode === "true" &&
        config.systemMaintenanceMessage ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200"
          >
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{config.systemMaintenanceMessage}</span>
          </div>
        ) : null}
        <LoginForm />
      </div>
    </div>
  );
}

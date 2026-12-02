"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldAlertIcon } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { messages } from "@/lib/i18n/messages";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface PermissionGuardProps {
  permission?: string;
  anyOf?: string[];
  children: React.ReactNode;
}

export function PermissionGuard({
  permission,
  anyOf,
  children,
}: PermissionGuardProps) {
  const router = useRouter();
  const { isLoading, isAuthenticated, hasPermission, hasAnyPermission } =
    useAuth();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const allowed =
    (!permission || hasPermission(permission)) &&
    (!anyOf || anyOf.length === 0 || hasAnyPermission(anyOf));

  if (!allowed) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Card className="max-w-md w-full">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlertIcon className="size-5" />
              <CardTitle>{messages.common.forbiddenTitle}</CardTitle>
            </div>
            <CardDescription>
              {messages.common.forbiddenDescription}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button nativeButton={false} render={<Link href="/dashboard" />}>
              {messages.common.backToDashboard}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}

"use client";

import React from "react";
import { useAuth } from "@/components/providers/auth-provider";

interface CanProps {
  permission?: string;
  anyOf?: string[];
  allOf?: string[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export function Can({
  permission,
  anyOf,
  allOf,
  fallback = null,
  children,
}: CanProps) {
  const { hasPermission, hasAnyPermission } = useAuth();

  if (permission && !hasPermission(permission)) {
    return <>{fallback}</>;
  }
  if (anyOf && anyOf.length > 0 && !hasAnyPermission(anyOf)) {
    return <>{fallback}</>;
  }
  if (allOf && allOf.length > 0 && !allOf.every((p) => hasPermission(p))) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}

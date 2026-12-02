"use client";

import { Badge } from "@/components/ui/badge";
import { useStatuses } from "@/hooks/use-statuses";
import type { StatusEntityType } from "@/lib/api/types";

const VARIANT_MAP: Record<
  string,
  "default" | "secondary" | "destructive" | "outline"
> = {
  active: "default",
  completed: "default",
  pending: "secondary",
  processing: "secondary",
  inactive: "outline",
  suspended: "destructive",
  failed: "destructive",
};

export function StatusBadge({
  entityType,
  code,
}: {
  entityType: StatusEntityType;
  code: string;
}) {
  const { getLabel } = useStatuses(entityType);
  const variant = VARIANT_MAP[code] ?? "outline";

  return <Badge variant={variant}>{getLabel(code)}</Badge>;
}

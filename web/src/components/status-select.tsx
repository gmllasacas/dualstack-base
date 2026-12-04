"use client";

import { useMemo } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useStatuses } from "@/hooks/use-statuses";
import type { StatusEntityType } from "@/lib/api/types";
import { messages } from "@/lib/i18n/messages";

interface StatusSelectProps {
  entityType: StatusEntityType;
  value: string;
  onValueChange: (value: string) => void;
  includeAll?: boolean;
  excludeCodes?: string[];
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function StatusSelect({
  entityType,
  value,
  onValueChange,
  includeAll = false,
  excludeCodes,
  disabled = false,
  className = "w-full",
  ariaLabel = messages.common.status,
}: StatusSelectProps) {
  const { statuses, isLoading, getLabel } = useStatuses(entityType);

  const options = useMemo(() => {
    const excluded = new Set(excludeCodes ?? []);
    return statuses
      .filter((s) => !excluded.has(s.code))
      .map((s) => ({
        value: s.code,
        label: getLabel(s.code),
      }));
  }, [statuses, excludeCodes, getLabel]);

  const itemsMap = useMemo(() => {
    const map: Record<string, string> = {};
    if (includeAll) {
      map.__all__ = messages.common.allStatuses;
    }
    for (const opt of options) {
      map[opt.value] = opt.label;
    }
    return map;
  }, [includeAll, options]);

  if (isLoading && options.length === 0) {
    return <Skeleton className={`h-8 ${className}`} />;
  }

  const normalizedValue = includeAll ? value || "__all__" : value;
  const displayLabel =
    normalizedValue === "__all__"
      ? messages.common.allStatuses
      : itemsMap[normalizedValue] ??
        (normalizedValue ? getLabel(normalizedValue) : messages.common.status);

  return (
    <Select
      value={normalizedValue}
      items={itemsMap}
      disabled={disabled}
      onValueChange={(val) => {
        if (!val) return;
        if (includeAll && val === "__all__") {
          onValueChange("");
        } else {
          onValueChange(val);
        }
      }}
    >
      <SelectTrigger className={className} aria-label={ariaLabel}>
        <SelectValue placeholder={messages.common.status}>
          {displayLabel}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {includeAll ? (
          <SelectItem value="__all__">{messages.common.allStatuses}</SelectItem>
        ) : null}
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

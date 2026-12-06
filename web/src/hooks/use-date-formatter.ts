"use client";

import { useCallback } from "react";
import { usePublicConfiguration } from "@/hooks/use-public-configuration";
import {
  formatConfiguredDate,
  formatConfiguredDateTime,
  toTimeZoneBoundaryIso,
} from "@/lib/date";

export function useDateFormatter() {
  const { config } = usePublicConfiguration();
  const timeZone = config.generalTimezone || "UTC";
  const dateFormat = config.generalDateFormat || "YYYY-MM-DD";

  const formatDate = useCallback(
    (value: string | Date | null | undefined, fallback = "-") =>
      formatConfiguredDate(value, timeZone, dateFormat, fallback),
    [timeZone, dateFormat]
  );

  const formatDateTime = useCallback(
    (value: string | Date | null | undefined, fallback = "-") =>
      formatConfiguredDateTime(value, timeZone, dateFormat, fallback),
    [timeZone, dateFormat]
  );

  const toBoundaryIso = useCallback(
    (dateStr: string, boundary: "start" | "end") =>
      toTimeZoneBoundaryIso(dateStr, boundary, timeZone),
    [timeZone]
  );

  return {
    timeZone,
    dateFormat,
    formatDate,
    formatDateTime,
    toBoundaryIso,
  };
}

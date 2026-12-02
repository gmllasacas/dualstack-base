"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import type { StatusEntityType, StatusItem } from "@/lib/api/types";

export function useStatuses(entityType: StatusEntityType) {
  const query = useQuery({
    queryKey: ["statuses", entityType],
    queryFn: async () => {
      const res = await apiRequest<StatusItem[]>("/statuses", {
        method: "GET",
        query: { entityType },
      });
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const statusMap = useMemo(() => {
    const map = new Map<string, StatusItem>();
    for (const item of query.data ?? []) {
      map.set(item.code, item);
    }
    return map;
  }, [query.data]);

  return {
    statuses: query.data ?? [],
    statusMap,
    isLoading: query.isLoading,
    error: query.error,
    getLabel: (code: string) => statusMap.get(code)?.label ?? code,
  };
}

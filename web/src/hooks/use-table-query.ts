"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export interface TableQueryState {
  page: number;
  limit: number;
  search: string;
  sortBy: string;
  sortOrder: "asc" | "desc";
}

export function useTableQuery(defaults?: Partial<TableQueryState>) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const state = useMemo<TableQueryState>(() => {
    const page = Math.max(
      1,
      Number(searchParams.get("page")) || defaults?.page || 1
    );
    const limit = Math.min(
      100,
      Math.max(1, Number(searchParams.get("limit")) || defaults?.limit || 20)
    );
    const search = searchParams.get("search") ?? defaults?.search ?? "";
    const sortBy = searchParams.get("sortBy") ?? defaults?.sortBy ?? "createdAt";
    const rawOrder = searchParams.get("sortOrder") ?? defaults?.sortOrder ?? "desc";
    const sortOrder: "asc" | "desc" = rawOrder === "asc" ? "asc" : "desc";
    return { page, limit, search, sortBy, sortOrder };
  }, [searchParams, defaults]);

  const updateQuery = useCallback(
    (patch: Record<string, string | number | undefined | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === null || value === "") {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const getParam = useCallback(
    (key: string) => searchParams.get(key) ?? "",
    [searchParams]
  );

  return { state, updateQuery, getParam };
}

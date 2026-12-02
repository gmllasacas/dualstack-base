"use client";

import React, { useEffect, useState } from "react";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PaginatedMeta } from "@/lib/api/types";
import { formatMessage, messages } from "@/lib/i18n/messages";

export interface SortableColumnMeta {
  sortKey?: string;
}

interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  meta?: PaginatedMeta;
  isLoading?: boolean;
  ariaLabel: string;
  searchValue?: string;
  onSearchChange?: (search: string) => void;
  searchPlaceholder?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  onSortChange?: (sortBy: string, sortOrder: "asc" | "desc") => void;
  onPageChange?: (page: number) => void;
  toolbarSlot?: React.ReactNode;
}

export function DataTable<TData>({
  columns,
  data,
  meta,
  isLoading = false,
  ariaLabel,
  searchValue,
  onSearchChange,
  searchPlaceholder = messages.common.search,
  sortBy,
  sortOrder = "desc",
  onSortChange,
  onPageChange,
  toolbarSlot,
}: DataTableProps<TData>) {
  const [localSearch, setLocalSearch] = useState(searchValue ?? "");

  useEffect(() => {
    setLocalSearch(searchValue ?? "");
  }, [searchValue]);

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    pageCount: meta?.totalPages ?? 1,
  });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchChange?.(localSearch.trim());
  };

  const handleToggleSort = (key: string) => {
    if (!onSortChange) return;
    if (sortBy === key) {
      onSortChange(key, sortOrder === "asc" ? "desc" : "asc");
    } else {
      onSortChange(key, "asc");
    }
  };

  return (
    <div className="space-y-4">
      {(onSearchChange || toolbarSlot) && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {onSearchChange ? (
            <search>
              <form
                onSubmit={handleSearchSubmit}
                className="flex items-center gap-2"
              >
                <div className="relative w-full sm:w-72">
                  <SearchIcon className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                  <Input
                    type="search"
                    value={localSearch}
                    onChange={(e) => setLocalSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="pl-8"
                    aria-label={searchPlaceholder}
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm">
                  {messages.common.search}
                </Button>
              </form>
            </search>
          ) : (
            <div />
          )}
          {toolbarSlot ? (
            <div className="flex flex-wrap items-center gap-2">
              {toolbarSlot}
            </div>
          ) : null}
        </div>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-label={ariaLabel}
        className="rounded-md border overflow-x-auto"
      >
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sortKey = (
                    header.column.columnDef.meta as
                      | SortableColumnMeta
                      | undefined
                  )?.sortKey;

                  return (
                    <TableHead key={header.id}>
                      {header.isPlaceholder ? null : sortKey && onSortChange ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="-ml-2 h-8 font-medium"
                          onClick={() => handleToggleSort(sortKey)}
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                          {sortBy === sortKey ? (
                            sortOrder === "asc" ? (
                              <ArrowUpIcon className="ml-1 size-3.5" />
                            ) : (
                              <ArrowDownIcon className="ml-1 size-3.5" />
                            )
                          ) : (
                            <ArrowUpDownIcon className="ml-1 size-3.5 opacity-50" />
                          )}
                        </Button>
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <TableRow key={`skeleton-${idx}`}>
                  {columns.map((_, colIdx) => (
                    <TableCell key={`skeleton-cell-${colIdx}`}>
                      <Skeleton className="h-5 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-muted-foreground"
                >
                  {messages.common.noResults}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {meta && onPageChange ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-sm text-muted-foreground">
          <div>
            {formatMessage(messages.common.pageOf, {
              page: meta.page,
              totalPages: Math.max(1, meta.totalPages),
              total: meta.total,
            })}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={meta.page <= 1}
              onClick={() => onPageChange(meta.page - 1)}
            >
              {messages.common.previous}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={meta.page >= meta.totalPages}
              onClick={() => onPageChange(meta.page + 1)}
            >
              {messages.common.next}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

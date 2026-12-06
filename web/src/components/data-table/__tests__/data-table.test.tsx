import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ColumnDef } from "@tanstack/react-table";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable, type SortableColumnMeta } from "../data-table";
import { StatusBadge } from "@/components/status-badge";
import { useTableQuery } from "@/hooks/use-table-query";
import { messages } from "@/lib/i18n/messages";

const replaceMock = vi.fn();
let currentSearchParams = new URLSearchParams("page=1&limit=20&sortBy=name&sortOrder=asc");

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => "/clients",
  useSearchParams: () => currentSearchParams,
}));

interface RowData {
  id: string;
  name: string;
  status: string;
}

const columns: ColumnDef<RowData, unknown>[] = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { sortKey: "name" } satisfies SortableColumnMeta,
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge entityType="client" code={row.original.status} />
    ),
  },
];

function TestHarness() {
  const { state, updateQuery } = useTableQuery();
  return (
    <DataTable
      columns={columns}
      data={[{ id: "1", name: "Acme", status: "active" }]}
      meta={{
        page: state.page,
        limit: state.limit,
        total: 40,
        totalPages: 2,
        requestId: "req-1",
      }}
      ariaLabel="Clients table"
      searchValue={state.search}
      onSearchChange={(search) => updateQuery({ search, page: 1 })}
      sortBy={state.sortBy}
      sortOrder={state.sortOrder}
      onSortChange={(sortBy, sortOrder) =>
        updateQuery({ sortBy, sortOrder, page: 1 })
      }
      onPageChange={(page) => updateQuery({ page })}
    />
  );
}

describe("DataTable URL synchronization and useStatuses", () => {
  beforeEach(() => {
    replaceMock.mockReset();
    currentSearchParams = new URLSearchParams("page=1&limit=20&sortBy=name&sortOrder=asc");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: "s1",
                entityType: "client",
                code: "active",
                label: "Active Label",
                description: null,
                sortOrder: 1,
                isDefault: true,
              },
            ],
            meta: { requestId: "req-status" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
  });

  it("renders status label from useStatuses and updates URL on search, sort, and pagination", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <TestHarness />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(messages.statuses.active)).toBeInTheDocument();
    });

    const searchInput = screen.getByRole("searchbox");
    await user.type(searchInput, "acme");
    await user.click(screen.getByRole("button", { name: messages.common.search }));
    expect(replaceMock).toHaveBeenCalledWith(
      expect.stringContaining("search=acme"),
      { scroll: false }
    );

    await user.click(screen.getByRole("button", { name: "Name" }));
    expect(replaceMock).toHaveBeenCalledWith(
      expect.stringContaining("sortOrder=desc"),
      { scroll: false }
    );

    await user.click(screen.getByRole("button", { name: messages.common.next }));
    expect(replaceMock).toHaveBeenCalledWith(
      expect.stringContaining("page=2"),
      { scroll: false }
    );
  });
});

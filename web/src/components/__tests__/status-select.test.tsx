import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StatusSelect } from "../status-select";
import { messages } from "@/lib/i18n/messages";

describe("StatusSelect", () => {
  beforeEach(() => {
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
                label: "Active",
                description: null,
                sortOrder: 1,
                isDefault: true,
              },
              {
                id: "s2",
                entityType: "client",
                code: "inactive",
                label: "Inactive",
                description: null,
                sortOrder: 2,
                isDefault: false,
              },
            ],
            meta: { requestId: "req-1" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
  });

  it("displays localized all-statuses label when includeAll is true and value is empty", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <StatusSelect
          entityType="client"
          includeAll
          value=""
          onValueChange={vi.fn()}
        />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(messages.common.allStatuses)).toBeInTheDocument();
    });
    expect(screen.queryByText("__all__")).not.toBeInTheDocument();
  });

  it("displays localized status label instead of raw code", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <StatusSelect
          entityType="client"
          value="active"
          onValueChange={vi.fn()}
        />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(messages.statuses.active)).toBeInTheDocument();
    });
    expect(screen.queryByText("active")).not.toBeInTheDocument();
  });
});

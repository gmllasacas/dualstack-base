import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Can } from "../can";
import { PermissionGuard } from "../permission-guard";
import { messages } from "@/lib/i18n/messages";

const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

const mockAuthState = {
  user: {
    id: "u1",
    email: "viewer@example.com",
    firstName: "View",
    lastName: "Er",
    status: "active",
    roles: ["viewer"],
    permissions: ["clients:read"],
  },
  isLoading: false,
  isAuthenticated: true,
  hasPermission: (p: string) => p === "clients:read",
  hasAnyPermission: (ps: string[]) => ps.includes("clients:read"),
  login: vi.fn(),
  logout: vi.fn(),
  refreshUser: vi.fn(),
};

vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => mockAuthState,
}));

describe("Can and PermissionGuard", () => {
  it("renders children when permission is granted and hides when missing", () => {
    render(
      <div>
        <Can permission="clients:read">
          <span>Allowed Button</span>
        </Can>
        <Can permission="users:create">
          <span>Hidden Button</span>
        </Can>
      </div>
    );

    expect(screen.getByText("Allowed Button")).toBeInTheDocument();
    expect(screen.queryByText("Hidden Button")).not.toBeInTheDocument();
  });

  it("renders access denied card in PermissionGuard when permission is missing", () => {
    render(
      <PermissionGuard permission="users:read">
        <span>Secret Users Table</span>
      </PermissionGuard>
    );

    expect(screen.queryByText("Secret Users Table")).not.toBeInTheDocument();
    expect(screen.getByText(messages.common.forbiddenTitle)).toBeInTheDocument();
  });
});

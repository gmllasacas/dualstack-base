"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  apiRequest,
  loginRequest,
  logoutRequest,
  refreshAccessToken,
  setAccessToken,
  setOnUnauthorized,
} from "@/lib/api/client";
import type { AuthUser } from "@/lib/api/types";

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  login: (
    email: string,
    password: string,
    rememberMe?: boolean
  ) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await apiRequest<AuthUser>("/auth/me", { method: "GET" });
      setUser(res.data);
      return res.data;
    } catch {
      setUser(null);
      setAccessToken(null);
      return null;
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
    });

    let active = true;
    (async () => {
      const token = await refreshAccessToken();
      if (!active) return;
      if (token) {
        await refreshUser();
      } else {
        setUser(null);
      }
      if (active) {
        setIsLoading(false);
      }
    })();

    return () => {
      active = false;
      setOnUnauthorized(null);
    };
  }, [refreshUser]);

  const login = useCallback(
    async (email: string, password: string, rememberMe = false) => {
      const res = await loginRequest(email, password, rememberMe);
      setUser(res.data.user);
      return res.data.user;
    },
    []
  );

  const logout = useCallback(async () => {
    await logoutRequest();
    setUser(null);
    router.replace("/login");
  }, [router]);

  const permissionSet = useMemo(
    () => new Set(user?.permissions ?? []),
    [user?.permissions]
  );

  const hasPermission = useCallback(
    (permission: string) => permissionSet.has(permission),
    [permissionSet]
  );

  const hasAnyPermission = useCallback(
    (permissions: string[]) => permissions.some((p) => permissionSet.has(p)),
    [permissionSet]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      hasPermission,
      hasAnyPermission,
      login,
      logout,
      refreshUser,
    }),
    [user, isLoading, hasPermission, hasAnyPermission, login, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}

"use client";

import Link from "next/link";
import {
  BarChart3Icon,
  BriefcaseIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Can } from "@/components/auth/can";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { messages } from "@/lib/i18n/messages";

export default function DashboardPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {messages.nav.dashboard}
        </h1>
        <p className="text-sm text-muted-foreground">
          {user ? `${user.firstName} ${user.lastName} (${user.email})` : ""}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{messages.users.roles}</CardTitle>
            <CardDescription>{user?.email}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {(user?.roles ?? []).map((role) => (
              <Badge key={role} variant="secondary">
                {role}
              </Badge>
            ))}
          </CardContent>
        </Card>

        <Can permission="clients:read">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BriefcaseIcon className="size-4" />
                {messages.clients.title}
              </CardTitle>
              <CardDescription>{messages.clients.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/clients" />}
              >
                {messages.clients.title}
              </Button>
            </CardContent>
          </Card>
        </Can>

        <Can permission="users:read">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UsersIcon className="size-4" />
                {messages.users.title}
              </CardTitle>
              <CardDescription>{messages.users.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/users" />}
              >
                {messages.users.title}
              </Button>
            </CardContent>
          </Card>
        </Can>

        <Can permission="roles:read">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheckIcon className="size-4" />
                {messages.roles.title}
              </CardTitle>
              <CardDescription>{messages.roles.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/roles" />}
              >
                {messages.roles.title}
              </Button>
            </CardContent>
          </Card>
        </Can>

        <Can permission="audit:read">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ScrollTextIcon className="size-4" />
                {messages.audit.title}
              </CardTitle>
              <CardDescription>{messages.audit.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/audit-logs" />}
              >
                {messages.audit.title}
              </Button>
            </CardContent>
          </Card>
        </Can>

        <Can permission="reports:read">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BarChart3Icon className="size-4" />
                {messages.reports.title}
              </CardTitle>
              <CardDescription>{messages.reports.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/reports" />}
              >
                {messages.reports.title}
              </Button>
            </CardContent>
          </Card>
        </Can>
      </div>
    </div>
  );
}

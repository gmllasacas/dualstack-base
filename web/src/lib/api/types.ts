export interface ApiMeta {
  requestId: string;
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
}

export interface ApiEnvelope<T> {
  data: T;
  meta: ApiMeta;
}

export interface PaginatedMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  requestId: string;
}

export interface PaginatedEnvelope<T> {
  data: T[];
  meta: PaginatedMeta;
}

export interface ApiErrorDetail {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code:
      | "BAD_REQUEST"
      | "UNAUTHORIZED"
      | "TOKEN_EXPIRED"
      | "FORBIDDEN"
      | "NOT_FOUND"
      | "CONFLICT"
      | "VALIDATION_ERROR"
      | "RATE_LIMITED"
      | "INTERNAL_ERROR"
      | string;
    message: string;
    details?: ApiErrorDetail[];
  };
  meta: {
    statusCode: number;
    requestId: string;
    timestamp: string;
  };
}

export type StatusEntityType = "user" | "client" | "report_export";

export interface StatusItem {
  id: string;
  entityType: StatusEntityType;
  code: string;
  label: string;
  description: string | null;
  sortOrder: number;
  isDefault: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl?: string | null;
  status: string;
  lastLoginAt?: string | null;
  createdAt?: string | null;
  roles: string[];
  permissions: string[];
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: AuthUser;
}

export interface RefreshResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}

export interface RoleSummary {
  id: string;
  name: string;
  displayName: string;
}

export interface UserItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
  roles: RoleSummary[];
}

export interface PermissionItem {
  id: string;
  key: string;
  module: string;
  description: string | null;
}

export interface RoleItem {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  permissions?: PermissionItem[];
  permissionKeys?: string[];
}

export interface UserSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export interface ClientItem {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: string;
  notes: string | null;
  createdBy: UserSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: string;
  actorId: string | null;
  actor: UserSummary | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  changes: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  } | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
}

export interface ReportSummary {
  range: { from: string; to: string };
  users: {
    total: number;
    active: number;
    inactive: number;
    suspended: number;
  };
  audit: {
    totalEvents: number;
    byAction: Array<{ action: string; count: number }>;
    byDay: Array<{ date: string; count: number }>;
  };
}

export interface ReportExportItem {
  id: string;
  type: "users_summary" | "audit_logs";
  format: "csv" | "xlsx" | "pdf";
  filters: Record<string, unknown> | null;
  status: string;
  fileName: string | null;
  errorMessage: string | null;
  requestedBy: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ConfigurationValueType =
  | "string"
  | "url"
  | "boolean"
  | "number"
  | "json";

export interface ConfigurationItem {
  id: string;
  key: string;
  value: string | null;
  valueType: ConfigurationValueType;
  group: string;
  description: string | null;
  isPublic: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicConfiguration {
  siteTitle: string;
  siteSubtitle: string | null;
  siteIcon: string | null;
  siteLogo: string | null;
  siteLoginImage?: string | null;
  generalTimezone?: string | null;
  generalDateFormat?: string | null;
  generalDefaultPageSize?: string | null;
  systemMaintenanceMode?: string | null;
  systemMaintenanceMessage?: string | null;
  securityPasswordMinLength?: string | null;
  legalTermsOfService?: string | null;
  legalPrivacyPolicy?: string | null;
  [key: string]: string | null | undefined;
}

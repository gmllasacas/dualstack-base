export interface CanonicalStatusSeed {
  entityType: 'user' | 'client' | 'report_export';
  code: string;
  label: string;
  description: string;
  isDefault: boolean;
  sortOrder: number;
}

export interface CanonicalPermissionSeed {
  key: string;
  module: string;
  description: string;
}

export interface CanonicalRoleSeed {
  name: string;
  displayName: string;
  description: string;
  isSystem: boolean;
  permissionKeys: string[];
}

export interface CanonicalConfigurationSeed {
  key: string;
  value: string | null;
  valueType: 'string' | 'url' | 'boolean' | 'number' | 'json';
  group: string;
  description: string;
  isPublic: boolean;
}

export const CANONICAL_STATUSES: CanonicalStatusSeed[] = [
  {
    entityType: 'user',
    code: 'active',
    label: 'Active',
    description: 'User account is active and allowed to authenticate',
    isDefault: true,
    sortOrder: 1,
  },
  {
    entityType: 'user',
    code: 'inactive',
    label: 'Inactive',
    description: 'User account is inactive and cannot authenticate',
    isDefault: false,
    sortOrder: 2,
  },
  {
    entityType: 'user',
    code: 'suspended',
    label: 'Suspended',
    description: 'User account is temporarily suspended',
    isDefault: false,
    sortOrder: 3,
  },
  {
    entityType: 'client',
    code: 'active',
    label: 'Active',
    description: 'Active client record',
    isDefault: true,
    sortOrder: 1,
  },
  {
    entityType: 'client',
    code: 'inactive',
    label: 'Inactive',
    description: 'Inactive client record',
    isDefault: false,
    sortOrder: 2,
  },
  {
    entityType: 'report_export',
    code: 'pending',
    label: 'Pending',
    description: 'Export job is queued and waiting to start',
    isDefault: true,
    sortOrder: 1,
  },
  {
    entityType: 'report_export',
    code: 'processing',
    label: 'Processing',
    description: 'Export file is currently being generated',
    isDefault: false,
    sortOrder: 2,
  },
  {
    entityType: 'report_export',
    code: 'completed',
    label: 'Completed',
    description: 'Export file is ready for download',
    isDefault: false,
    sortOrder: 3,
  },
  {
    entityType: 'report_export',
    code: 'failed',
    label: 'Failed',
    description: 'Export job failed during generation',
    isDefault: false,
    sortOrder: 4,
  },
];

export const CANONICAL_PERMISSIONS: CanonicalPermissionSeed[] = [
  { key: 'users:read', module: 'users', description: 'List and view users' },
  { key: 'users:create', module: 'users', description: 'Create users' },
  {
    key: 'users:update',
    module: 'users',
    description: 'Update users and assign user roles',
  },
  { key: 'users:delete', module: 'users', description: 'Soft-delete users' },
  {
    key: 'roles:read',
    module: 'roles',
    description: 'List/view roles and list permissions',
  },
  { key: 'roles:create', module: 'roles', description: 'Create roles' },
  {
    key: 'roles:update',
    module: 'roles',
    description: 'Update roles and role permissions',
  },
  {
    key: 'roles:delete',
    module: 'roles',
    description: 'Delete non-system roles',
  },
  {
    key: 'clients:read',
    module: 'clients',
    description: 'List and view clients',
  },
  { key: 'clients:create', module: 'clients', description: 'Create clients' },
  { key: 'clients:update', module: 'clients', description: 'Update clients' },
  {
    key: 'clients:delete',
    module: 'clients',
    description: 'Soft-delete clients',
  },
  {
    key: 'audit:read',
    module: 'audit',
    description: 'List and view audit log entries',
  },
  {
    key: 'reports:read',
    module: 'reports',
    description: 'View report summaries and export statuses',
  },
  {
    key: 'reports:export',
    module: 'reports',
    description: 'Request and download report exports',
  },
  {
    key: 'configuration:read',
    module: 'configuration',
    description: 'View system and branding configuration entries',
  },
  {
    key: 'configuration:update',
    module: 'configuration',
    description: 'Update system and branding configuration entries',
  },
];

export const CANONICAL_ROLES: CanonicalRoleSeed[] = [
  {
    name: 'super_admin',
    displayName: 'Super Admin',
    description: 'Full system access',
    isSystem: true,
    permissionKeys: CANONICAL_PERMISSIONS.map((perm) => perm.key),
  },
  {
    name: 'admin',
    displayName: 'Admin',
    description: 'Administrative access without super_admin privileges',
    isSystem: false,
    permissionKeys: CANONICAL_PERMISSIONS.map((perm) => perm.key),
  },
  {
    name: 'viewer',
    displayName: 'Viewer',
    description: 'Read-only access to clients and reports',
    isSystem: false,
    permissionKeys: ['clients:read', 'reports:read'],
  },
];

export const CANONICAL_CONFIGURATIONS: CanonicalConfigurationSeed[] = [
  {
    key: 'site.title',
    value: 'Project Base',
    valueType: 'string',
    group: 'branding',
    description: 'Application page title shown in browser tabs and header',
    isPublic: true,
  },
  {
    key: 'site.subtitle',
    value: 'Admin Console',
    valueType: 'string',
    group: 'branding',
    description: 'Brand subtitle displayed below the title in the sidebar',
    isPublic: true,
  },
  {
    key: 'site.icon',
    value: '/favicon.ico',
    valueType: 'url',
    group: 'branding',
    description: 'Favicon URL or path for browser tabs',
    isPublic: true,
  },
  {
    key: 'site.logo',
    value: null,
    valueType: 'url',
    group: 'branding',
    description: 'Brand logo URL or path shown in sidebar and login page',
    isPublic: true,
  },
  {
    key: 'site.login_image',
    value: '/login-bg.jpg',
    valueType: 'url',
    group: 'branding',
    description: 'Side image displayed on the login card',
    isPublic: true,
  },
  {
    key: 'legal.terms_of_service',
    value: 'Terms of Service content can be configured in System Configuration.',
    valueType: 'string',
    group: 'legal',
    description: 'Terms of Service text displayed in the login modal',
    isPublic: true,
  },
  {
    key: 'legal.privacy_policy',
    value: 'Privacy Policy content can be configured in System Configuration.',
    valueType: 'string',
    group: 'legal',
    description: 'Privacy Policy text displayed in the login modal',
    isPublic: true,
  },
  {
    key: 'general.timezone',
    value: 'UTC',
    valueType: 'string',
    group: 'general',
    description: 'System IANA timezone used for date inputs, filters, and display formatting',
    isPublic: true,
  },
  {
    key: 'general.date_format',
    value: 'YYYY-MM-DD',
    valueType: 'string',
    group: 'general',
    description: 'Default date format used across tables and forms',
    isPublic: true,
  },
  {
    key: 'general.default_page_size',
    value: '20',
    valueType: 'number',
    group: 'general',
    description: 'Default number of rows per page in data tables (5-100)',
    isPublic: true,
  },
  {
    key: 'system.maintenance_mode',
    value: 'false',
    valueType: 'boolean',
    group: 'system',
    description: 'Enable maintenance mode banner across the application',
    isPublic: true,
  },
  {
    key: 'system.maintenance_message',
    value: 'The system is currently undergoing scheduled maintenance. Please try again later.',
    valueType: 'string',
    group: 'system',
    description: 'Banner message shown when maintenance mode is enabled',
    isPublic: true,
  },
  {
    key: 'security.password_min_length',
    value: '10',
    valueType: 'number',
    group: 'security',
    description: 'Minimum required password length for users (8-72)',
    isPublic: true,
  },
  {
    key: 'security.login_rate_limit',
    value: '10',
    valueType: 'number',
    group: 'security',
    description: 'Maximum login attempts per minute per IP (3-100)',
    isPublic: false,
  },
  {
    key: 'security.access_token_ttl',
    value: '900',
    valueType: 'number',
    group: 'security',
    description: 'JWT access token lifetime in seconds (60-86400)',
    isPublic: false,
  },
  {
    key: 'security.refresh_token_ttl',
    value: '604800',
    valueType: 'number',
    group: 'security',
    description: 'Refresh token lifetime in seconds (300-2592000)',
    isPublic: false,
  },
  {
    key: 'reports.max_days',
    value: '90',
    valueType: 'number',
    group: 'reports',
    description: 'Maximum allowed date range in days for report summaries and exports (1-365)',
    isPublic: false,
  },
  {
    key: 'reports.max_rows',
    value: '50000',
    valueType: 'number',
    group: 'reports',
    description: 'Maximum number of rows exported per report job (100-500000)',
    isPublic: false,
  },
];

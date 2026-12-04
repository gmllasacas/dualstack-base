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

export const enMessages = {
  errors: {
    badRequest: 'Bad request.',
    malformedJson: 'Malformed JSON request body.',
    unauthorized: 'Unauthorized.',
    tokenExpired: 'Access token has expired.',
    forbidden: 'You do not have permission to perform this action.',
    notFound: 'Resource not found.',
    conflict: 'Resource conflict.',
    validationFailed: 'The given data was invalid.',
    rateLimited: 'Too many requests. Please try again later.',
    internalError: 'An unexpected error occurred.',
    invalidCredentials: 'Invalid email or password.',
    accountInactive: 'User account is not active.',
    invalidCurrentPassword: 'Current password is incorrect.',
    csrfInvalid: 'Invalid CSRF origin or request header.',
  },
  validation: {
    invalidEntityType: 'entityType must be one of: user, client, report_export',
    passwordMinLength: 'Password must be at least 10 characters long',
    passwordMaxBytes: 'Password must not exceed 72 UTF-8 bytes',
    isEmail: '{field} must be a valid email address',
    isNotEmpty: '{field} must not be empty',
    isString: '{field} must be a string',
    isInt: '{field} must be an integer',
    isBoolean: '{field} must be a boolean',
    isUuid: '{field} must be a valid UUID',
    isArray: '{field} must be an array',
    minLength: '{field} is too short',
    maxLength: '{field} is too long',
    min: '{field} is below the minimum allowed value',
    max: '{field} exceeds the maximum allowed value',
    isIn: '{field} contains an invalid value',
    fallback: '{field} is invalid',
  },
  statuses: {
    'user.active': 'Active',
    'user.inactive': 'Inactive',
    'user.suspended': 'Suspended',
    'client.active': 'Active',
    'client.inactive': 'Inactive',
    'report_export.pending': 'Pending',
    'report_export.processing': 'Processing',
    'report_export.completed': 'Completed',
    'report_export.failed': 'Failed',
  },
} as const;

type DeepStringify<T> = {
  [K in keyof T]: T[K] extends string ? string : DeepStringify<T[K]>;
};

export type LocaleMessages = DeepStringify<typeof enMessages>;

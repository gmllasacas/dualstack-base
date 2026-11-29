import { redactAuditValue } from './audit.service.js';

describe('redactAuditValue', () => {
  it('recursively redacts sensitive auth and secret fields', () => {
    const input = {
      before: {
        email: 'user@example.com',
        passwordHash: '$2b$12$secret',
      },
      after: {
        password: 'plain-password',
        currentPassword: 'old',
        newPassword: 'new',
        nested: [
          {
            accessToken: 'jwt-abc',
            refreshToken: 'opaque-xyz',
            secret: 'top-secret',
            safeField: 'visible',
          },
        ],
      },
    };

    expect(redactAuditValue(input)).toEqual({
      before: {
        email: 'user@example.com',
        passwordHash: '[REDACTED]',
      },
      after: {
        password: '[REDACTED]',
        currentPassword: '[REDACTED]',
        newPassword: '[REDACTED]',
        nested: [
          {
            accessToken: '[REDACTED]',
            refreshToken: '[REDACTED]',
            secret: '[REDACTED]',
            safeField: 'visible',
          },
        ],
      },
    });
  });
});

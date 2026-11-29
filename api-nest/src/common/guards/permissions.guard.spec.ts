import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { REQUIRED_PERMISSIONS_KEY } from '../decorators/require-permissions.decorator.js';
import { PermissionsGuard } from './permissions.guard.js';

function makeContext(userPermissions?: string[]): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => Object,
    switchToHttp: () => ({
      getRequest: () => ({
        user: userPermissions ? { permissions: userPermissions } : undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  it('bypasses public routes and routes with no required permissions', () => {
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => {
        if (key === IS_PUBLIC_KEY) {
          return true;
        }
        return undefined;
      }),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(makeContext())).toBe(true);

    const authOnlyReflector = {
      getAllAndOverride: vi.fn(() => undefined),
    } as unknown as Reflector;
    expect(new PermissionsGuard(authOnlyReflector).canActivate(makeContext([]))).toBe(
      true,
    );
  });

  it('enforces required permission keys and throws 403 when missing', () => {
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => {
        if (key === REQUIRED_PERMISSIONS_KEY) {
          return ['users:read', 'users:update'];
        }
        return false;
      }),
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);

    expect(
      guard.canActivate(makeContext(['users:read', 'users:update', 'roles:read'])),
    ).toBe(true);

    expect(() => guard.canActivate(makeContext(['users:read']))).toThrow(
      ForbiddenException,
    );
  });
});

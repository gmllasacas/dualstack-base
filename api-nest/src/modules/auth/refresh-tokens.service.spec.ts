import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import type { RequestMetadata } from '../../common/utils/request-context.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import type { AuditService } from '../audit/audit.service.js';
import {
  hashRefreshToken,
  RefreshTokensService,
} from './refresh-tokens.service.js';

interface QbStep {
  getRawOne?: unknown;
  executeResult?: { affected?: number };
  onValues?: ReturnType<typeof vi.fn>;
  onSet?: ReturnType<typeof vi.fn>;
  onWhere?: ReturnType<typeof vi.fn>;
}

function createMockQb(step: QbStep = {}) {
  return {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: step.onWhere ?? vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: step.onValues ?? vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: step.onSet ?? vi.fn().mockReturnThis(),
    getRawOne: vi.fn().mockResolvedValue(step.getRawOne),
    execute: vi.fn().mockResolvedValue(step.executeResult ?? { affected: 1 }),
  };
}

function createDataSourceMock(topSteps: QbStep[], txSteps: QbStep[] = []) {
  const topQueue = [...topSteps];
  const txQueue = [...txSteps];
  const txManager = {
    createQueryBuilder: vi.fn(() => createMockQb(txQueue.shift() ?? {})),
  };
  return {
    manager: {
      createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    },
    createQueryBuilder: vi.fn(() => createMockQb(topQueue.shift() ?? {})),
    transaction: vi.fn(
      async (cb: (manager: typeof txManager) => Promise<unknown>) =>
        cb(txManager),
    ),
  } as unknown as DataSource;
}

const META: RequestMetadata = {
  requestId: 'req-1',
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
};

function makeDeps() {
  const config = {
    get: vi.fn(() => 604800),
  } as unknown as ConfigService<AppEnv, true>;
  const auditRecord = vi.fn().mockResolvedValue('audit-1');
  return {
    config,
    auditService: { record: auditRecord } as unknown as AuditService,
    auditRecord,
  };
}

describe('RefreshTokensService', () => {
  it('rotates a valid refresh token within the same family and stores SHA-256 hash', async () => {
    const future = new Date(Date.now() + 60_000);
    const insertValuesSpy = vi.fn().mockReturnThis();
    const revokeSetSpy = vi.fn().mockReturnThis();
    const deps = makeDeps();
    const service = new RefreshTokensService(
      createDataSourceMock(
        [
          {
            getRawOne: {
              id: 'rt-1',
              userId: 'user-1',
              familyId: 'fam-1',
              expiresAt: future,
              revokedAt: null,
            },
          },
          { getRawOne: { id: 'user-1', status: 'active' } },
        ],
        [
          { onValues: insertValuesSpy },
          { onSet: revokeSetSpy, executeResult: { affected: 1 } },
        ],
      ),
      deps.config,
      deps.auditService,
    );

    const rotated = await service.rotateToken('raw-secret-token', META);

    expect(rotated.userId).toBe('user-1');
    expect(rotated.issuedToken.familyId).toBe('fam-1');
    expect(rotated.issuedToken.rawToken).not.toBe('raw-secret-token');

    expect(insertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-1',
        family_id: 'fam-1',
        token_hash: hashRefreshToken(rotated.issuedToken.rawToken),
      }),
    );
    expect(revokeSetSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        revoked_at: expect.any(Date),
        replaced_by_id: rotated.issuedToken.id,
      }),
    );
  });

  it('revokes entire token family and audits AUTH_TOKEN_REUSE_DETECTED when a revoked token is reused', async () => {
    const familyWhereSpy = vi.fn().mockReturnThis();
    const deps = makeDeps();
    const service = new RefreshTokensService(
      createDataSourceMock(
        [
          {
            getRawOne: {
              id: 'rt-reused',
              userId: 'user-1',
              familyId: 'fam-compromised',
              expiresAt: new Date(Date.now() + 60_000),
              revokedAt: new Date(Date.now() - 5_000),
            },
          },
        ],
        [{ onWhere: familyWhereSpy }],
      ),
      deps.config,
      deps.auditService,
    );

    await expect(
      service.rotateToken('reused-raw-token', META),
    ).rejects.toThrow(UnauthorizedException);

    expect(familyWhereSpy).toHaveBeenCalledWith(
      'family_id = :familyId AND revoked_at IS NULL',
      { familyId: 'fam-compromised' },
    );
    expect(deps.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'user-1',
        action: 'AUTH_TOKEN_REUSE_DETECTED',
        resourceType: 'refresh_token',
        resourceId: 'rt-reused',
        metadata: { familyId: 'fam-compromised' },
      }),
      expect.anything(),
    );
  });

  it('rejects unknown/expired tokens with 401 and inactive users with 403', async () => {
    const deps = makeDeps();
    const missingService = new RefreshTokensService(
      createDataSourceMock([{ getRawOne: undefined }]),
      deps.config,
      deps.auditService,
    );
    await expect(missingService.rotateToken('missing', META)).rejects.toThrow(
      UnauthorizedException,
    );

    const expiredService = new RefreshTokensService(
      createDataSourceMock([
        {
          getRawOne: {
            id: 'rt-exp',
            userId: 'user-1',
            familyId: 'fam-1',
            expiresAt: new Date(Date.now() - 1_000),
            revokedAt: null,
          },
        },
      ]),
      deps.config,
      deps.auditService,
    );
    await expect(expiredService.rotateToken('expired', META)).rejects.toThrow(
      UnauthorizedException,
    );

    const inactiveService = new RefreshTokensService(
      createDataSourceMock([
        {
          getRawOne: {
            id: 'rt-2',
            userId: 'user-1',
            familyId: 'fam-1',
            expiresAt: new Date(Date.now() + 60_000),
            revokedAt: null,
          },
        },
        { getRawOne: { id: 'user-1', status: 'suspended' } },
        {},
      ]),
      deps.config,
      deps.auditService,
    );
    await expect(
      inactiveService.rotateToken('valid-token', META),
    ).rejects.toMatchObject({
      response: { code: ERROR_CODES.FORBIDDEN },
    });
    await expect(
      new RefreshTokensService(
        createDataSourceMock([
          {
            getRawOne: {
              id: 'rt-2',
              userId: 'user-1',
              familyId: 'fam-1',
              expiresAt: new Date(Date.now() + 60_000),
              revokedAt: null,
            },
          },
          { getRawOne: { id: 'user-1', status: 'suspended' } },
          {},
        ]),
        deps.config,
        deps.auditService,
      ).rotateToken('valid-token', META),
    ).rejects.toThrow(ForbiddenException);
  });
});

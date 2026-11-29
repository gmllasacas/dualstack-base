import {
  type ArgumentsHost,
  ConflictException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ERROR_CODES } from './constants/error-codes.js';
import { AllExceptionsFilter } from './filters/all-exceptions.filter.js';
import {
  type RequestWithId,
  requestIdMiddleware,
} from './middleware/request-id.middleware.js';
import { escapeLikePattern } from './utils/sql.util.js';
import { generateUuidV7, isValidUuid } from './utils/uuid.util.js';

describe('common utilities and middleware', () => {
  it('escapes SQL LIKE wildcard characters', () => {
    expect(escapeLikePattern('100%_test\\path')).toBe('100\\%\\_test\\\\path');
  });

  it('validates UUIDs and rejects log injection payloads', () => {
    const id = generateUuidV7();
    expect(isValidUuid(id)).toBe(true);
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidUuid(`${id}\r\nInjected`)).toBe(false);
  });

  it('preserves valid X-Request-Id and replaces invalid ones', () => {
    const validId = generateUuidV7();
    const headers: Record<string, string> = {};
    const res = {
      setHeader: vi.fn((k: string, v: string) => {
        headers[k] = v;
      }),
    } as unknown as Response;

    const validReq = {
      header: () => validId,
    } as unknown as RequestWithId;
    requestIdMiddleware(validReq, res, vi.fn());
    expect(validReq.requestId).toBe(validId);
    expect(headers['X-Request-Id']).toBe(validId);

    const invalidReq = {
      header: () => 'bad-id\nFAKE LOG',
    } as unknown as RequestWithId;
    requestIdMiddleware(invalidReq, res, vi.fn());
    expect(invalidReq.requestId).not.toBe('bad-id\nFAKE LOG');
    expect(isValidUuid(invalidReq.requestId)).toBe(true);
  });

  it('formats HTTP and unknown errors via AllExceptionsFilter without leaking internals', () => {
    const filter = new AllExceptionsFilter();
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const setHeader = vi.fn();

    const makeHost = (req: Partial<RequestWithId>) =>
      ({
        switchToHttp: () => ({
          getResponse: () => ({ status, json, setHeader }) as unknown as Response,
          getRequest: () => req as Request,
        }),
      }) as unknown as ArgumentsHost;

    filter.catch(
      new UnauthorizedException({
        code: ERROR_CODES.TOKEN_EXPIRED,
        message: 'Access token expired',
      }),
      makeHost({ requestId: generateUuidV7(), method: 'GET', url: '/test' }),
    );
    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'TOKEN_EXPIRED',
          message: 'Access token expired',
        }),
      }),
    );

    filter.catch(
      new ConflictException('Email already exists'),
      makeHost({ requestId: generateUuidV7(), method: 'POST', url: '/users' }),
    );
    expect(status).toHaveBeenCalledWith(409);

    const loggerErrorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    try {
      filter.catch(
        new Error('SELECT * FROM secret_table failed'),
        makeHost({ requestId: generateUuidV7(), method: 'GET', url: '/boom' }),
      );
      expect(loggerErrorSpy).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(500);
      expect(json).toHaveBeenLastCalledWith(
        expect.objectContaining({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'An unexpected error occurred.',
            details: [],
          },
        }),
      );
    } finally {
      loggerErrorSpy.mockRestore();
    }
  });
});

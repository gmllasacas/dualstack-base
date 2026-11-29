import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import type { RequestWithId } from '../middleware/request-id.middleware.js';
import { generateUuidV7 } from '../utils/uuid.util.js';

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    [key: string]: unknown;
  };
}

function isEnvelopeWithMeta(value: unknown): value is {
  data: unknown;
  meta: Record<string, unknown>;
} {
  return (
    value !== null &&
    typeof value === 'object' &&
    'data' in value &&
    'meta' in value &&
    typeof (value as { meta: unknown }).meta === 'object' &&
    (value as { meta: unknown }).meta !== null
  );
}

/**
 * Wraps JSON responses in CONTRACT.md's `{ data, meta: { requestId, ... } }` envelope.
 * Binary streams (`StreamableFile`) pass through untouched.
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithId>();
    const requestId = request.requestId ?? generateUuidV7();

    return next.handle().pipe(
      map((payload) => {
        if (payload instanceof StreamableFile) {
          return payload;
        }

        if (isEnvelopeWithMeta(payload)) {
          return {
            data: payload.data,
            meta: {
              ...payload.meta,
              requestId,
            },
          };
        }

        return {
          data: payload === undefined ? null : payload,
          meta: {
            requestId,
          },
        };
      }),
    );
  }
}

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ERROR_CODES,
  type ErrorCode,
  type ErrorDetail,
  mapStatusToErrorCode,
} from '../constants/error-codes.js';
import { I18nService } from '../i18n/i18n.service.js';
import type { RequestWithId } from '../middleware/request-id.middleware.js';
import { generateUuidV7 } from '../utils/uuid.util.js';

interface ErrorPayload {
  code?: ErrorCode;
  message?: string | string[];
  details?: ErrorDetail[];
}

function isBodyParseSyntaxError(exception: unknown): boolean {
  if (!(exception instanceof SyntaxError)) {
    return false;
  }
  const maybeBodyError = exception as SyntaxError & {
    status?: number;
    type?: string;
  };
  return (
    maybeBodyError.status === 400 &&
    maybeBodyError.type === 'entity.parse.failed'
  );
}

/**
 * Maps all HTTP and unhandled exceptions into the uniform CONTRACT.md error envelope.
 * Never leaks stack traces or internal error messages on 500 responses.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly i18n: I18nService = new I18nService()) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithId>();

    const requestId = request.requestId ?? generateUuidV7();
    response.setHeader('X-Request-Id', requestId);

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = ERROR_CODES.INTERNAL_ERROR;
    let message = this.i18n.translate('errors.internalError');
    let details: ErrorDetail[] = [];

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      code = mapStatusToErrorCode(statusCode);
      const rawResponse = exception.getResponse();

      let rawMessage: string | undefined;
      if (typeof rawResponse === 'string') {
        rawMessage = rawResponse;
      } else if (rawResponse && typeof rawResponse === 'object') {
        const payload = rawResponse as ErrorPayload;
        if (payload.code) {
          code = payload.code;
        }
        if (Array.isArray(payload.message)) {
          rawMessage = payload.message.join('; ');
        } else if (typeof payload.message === 'string') {
          rawMessage = payload.message;
        } else {
          rawMessage = exception.message;
        }
        if (Array.isArray(payload.details)) {
          details = payload.details;
        }
      }

      if (statusCode >= 500) {
        code = ERROR_CODES.INTERNAL_ERROR;
        message = this.i18n.translate('errors.internalError');
        details = [];
      } else {
        message = this.i18n.translateErrorMessage(code, rawMessage);
      }
    } else if (isBodyParseSyntaxError(exception)) {
      statusCode = HttpStatus.BAD_REQUEST;
      code = ERROR_CODES.BAD_REQUEST;
      message = this.i18n.translate('errors.malformedJson');
    } else {
      const errorInstance =
        exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error({
        err: errorInstance,
        method: request.method,
        url: request.url,
        requestId,
      });
    }

    response.status(statusCode).json({
      error: {
        code,
        message,
        details,
      },
      meta: {
        statusCode,
        requestId,
        timestamp: new Date().toISOString(),
      },
    });
  }
}

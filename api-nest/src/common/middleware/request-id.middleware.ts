import type { NextFunction, Request, Response } from 'express';
import { generateUuidV7, isValidUuid } from '../utils/uuid.util.js';

export interface RequestWithId extends Request {
  requestId?: string;
}

/**
 * Validates incoming X-Request-Id as a UUID or generates a fresh UUID v7.
 * Attaches the validated ID to the request and echoes X-Request-Id on the response.
 */
export function requestIdMiddleware(
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.header('x-request-id')?.trim();
  const requestId = isValidUuid(incoming) ? incoming.toLowerCase() : generateUuidV7();

  req.id = requestId;
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  next();
}

import type { RequestWithId } from '../middleware/request-id.middleware.js';

export interface RequestMetadata {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export function extractRequestMetadata(req: RequestWithId): RequestMetadata {
  const rawIp = req.ip?.trim();
  const rawUa = req.header('user-agent')?.trim();

  return {
    ipAddress: rawIp ? rawIp.slice(0, 45) : null,
    userAgent: rawUa ? rawUa.slice(0, 512) : null,
    requestId: req.requestId ?? null,
  };
}

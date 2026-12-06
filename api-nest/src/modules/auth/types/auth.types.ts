import type { RequestWithId } from '../../../common/middleware/request-id.middleware.js';

export interface JwtAccessPayload {
  sub: string;
  email: string;
  jti: string;
  tv: number;
  iss?: string;
  aud?: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl?: string | null;
  status: string;
  tokenVersion: number;
  lastLoginAt: string | null;
  createdAt?: string | null;
  roles: string[];
  permissions: string[];
}

export interface AuthenticatedRequest extends RequestWithId {
  user?: AuthenticatedUser;
}

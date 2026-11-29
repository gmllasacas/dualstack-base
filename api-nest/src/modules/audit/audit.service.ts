import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { generateUuidV7 } from '../../common/utils/uuid.util.js';

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|currentpassword|newpassword|accesstoken|refreshtoken|secret)$/i;

export interface RecordAuditInput {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  changes?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/** Recursively redacts sensitive keys from audit JSON payloads. */
export function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditValue(item));
  }

  if (value !== null && typeof value === 'object') {
    if (value instanceof Date) {
      return value.toISOString();
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = redactAuditValue(entry);
      }
    }
    return sanitized;
  }

  return value;
}

@Injectable()
export class AuditService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async record(
    input: RecordAuditInput,
    manager?: EntityManager,
  ): Promise<string> {
    const executor = manager ?? this.dataSource.manager;
    const id = generateUuidV7();

    const sanitizedChanges = input.changes
      ? JSON.stringify(redactAuditValue(input.changes))
      : null;
    const sanitizedMetadata = input.metadata
      ? JSON.stringify(redactAuditValue(input.metadata))
      : null;

    await executor
      .createQueryBuilder()
      .insert()
      .into('audit_logs')
      .values({
        id,
        actor_id: input.actorId ?? null,
        action: input.action,
        resource_type: input.resourceType,
        resource_id: input.resourceId ?? null,
        changes: sanitizedChanges,
        metadata: sanitizedMetadata,
        ip_address: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
        user_agent: input.userAgent ? input.userAgent.slice(0, 512) : null,
        request_id: input.requestId ?? null,
        created_at: new Date(),
      })
      .execute();

    return id;
  }
}

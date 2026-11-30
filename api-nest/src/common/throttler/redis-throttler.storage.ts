import type { OnModuleDestroy } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface.js';
import { Redis, type RedisOptions } from 'ioredis';

let testNamespaceCounter = 0;

const INCREMENT_LUA = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  ttl = tonumber(ARGV[1])
  redis.call('PEXPIRE', KEYS[1], ttl)
end

local limit = tonumber(ARGV[2])
local blockMs = tonumber(ARGV[3])
local blockTtl = 0

if hits > limit and blockMs > 0 then
  local blocked = redis.call('GET', KEYS[2])
  if not blocked then
    redis.call('SET', KEYS[2], '1', 'PX', blockMs)
    blockTtl = blockMs
  else
    blockTtl = redis.call('PTTL', KEYS[2])
    if blockTtl < 0 then blockTtl = blockMs end
  end
elseif blockMs > 0 then
  local existingBlock = redis.call('PTTL', KEYS[2])
  if existingBlock > 0 then
    blockTtl = existingBlock
  end
end

return { hits, ttl, blockTtl }
`;

/**
 * Redis-backed ThrottlerStorage for consistent multi-instance rate limiting.
 */
export class RedisThrottlerStorage
  implements ThrottlerStorage, OnModuleDestroy
{
  private readonly redis: Redis;
  private readonly keyPrefix: string;

  constructor(options: {
    appSlug: string;
    appEnv: string;
    redisOptions: RedisOptions;
  }) {
    this.redis = new Redis(options.redisOptions);
    // Isolate test runs while exercising the same Redis rate-limit path.
    this.keyPrefix =
      options.appEnv === 'test'
        ? `${options.appSlug}:throttle:test:${process.pid}:${++testNamespaceCounter}`
        : `${options.appSlug}:throttle`;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const hitKey = `${this.keyPrefix}:${throttlerName}:${key}`;
    const blockKey = `${hitKey}:blocked`;
    const result = (await this.redis.eval(
      INCREMENT_LUA,
      2,
      hitKey,
      blockKey,
      String(ttl),
      String(limit),
      String(blockDuration),
    )) as [number, number, number];

    const totalHits = Number(result[0] ?? 0);
    const pttlMs = Number(result[1] ?? ttl);
    const blockPttlMs = Number(result[2] ?? 0);

    return {
      totalHits,
      timeToExpire: Math.max(1, Math.ceil(pttlMs / 1000)),
      isBlocked: blockPttlMs > 0,
      timeToBlockExpire:
        blockPttlMs > 0 ? Math.max(1, Math.ceil(blockPttlMs / 1000)) : 0,
    };
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}

import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { AppEnv } from '../../config/env.validation.js';
import { HealthService } from './health.service.js';

function createConfigMock(showDetails: boolean): ConfigService<AppEnv, true> {
  return {
    get: vi.fn().mockReturnValue(showDetails),
  } as unknown as ConfigService<AppEnv, true>;
}

describe('HealthService', () => {
  it('returns minimal payload without querying database when HEALTH_DETAILS=false', async () => {
    const queryFn = vi.fn();
    const service = new HealthService(createConfigMock(false), {
      query: queryFn,
    } as unknown as DataSource);

    const result = await service.check();

    expect(result.status).toBe('ok');
    expect(result.backend).toBeUndefined();
    expect(result.database).toBeUndefined();
    expect(typeof result.timestamp).toBe('string');
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('returns detailed ok status when HEALTH_DETAILS=true and DB query succeeds', async () => {
    const queryFn = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const service = new HealthService(createConfigMock(true), {
      query: queryFn,
    } as unknown as DataSource);

    const result = await service.check();

    expect(queryFn).toHaveBeenCalledWith('SELECT 1');
    expect(result).toMatchObject({
      status: 'ok',
      backend: 'nest',
      database: 'up',
    });
  });

  it('returns degraded status when HEALTH_DETAILS=true and DB query fails', async () => {
    const queryFn = vi.fn().mockRejectedValue(new Error('connection refused'));
    const service = new HealthService(createConfigMock(true), {
      query: queryFn,
    } as unknown as DataSource);

    const result = await service.check();

    expect(result).toMatchObject({
      status: 'degraded',
      backend: 'nest',
      database: 'down',
    });
  });
});

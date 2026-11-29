import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { AppEnv } from '../../config/env.validation.js';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  timestamp: string;
  backend?: 'nest';
  database?: 'up' | 'down';
}

@Injectable()
export class HealthService {
  constructor(
    private readonly configService: ConfigService<AppEnv, true>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async check(): Promise<HealthResponse> {
    const timestamp = new Date().toISOString();
    const showDetails = this.configService.get('HEALTH_DETAILS', { infer: true });

    if (!showDetails) {
      return { status: 'ok', timestamp };
    }

    let databaseUp = false;
    try {
      await this.dataSource.query('SELECT 1');
      databaseUp = true;
    } catch {
      databaseUp = false;
    }

    return {
      status: databaseUp ? 'ok' : 'degraded',
      backend: 'nest',
      database: databaseUp ? 'up' : 'down',
      timestamp,
    };
  }
}

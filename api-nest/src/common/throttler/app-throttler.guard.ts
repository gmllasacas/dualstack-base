import { Injectable, Optional, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { ThrottlerRequest } from '@nestjs/throttler/dist/throttler.guard.interface.js';
import { ConfigurationService } from '../../modules/configuration/configuration.service.js';

export const THROTTLE_CONFIG_KEY = 'throttle_config_key';

export interface ThrottleConfigMeta {
  key: string;
  min: number;
  max: number;
}

/**
 * Overrides a route's @Throttle() limit from the DB `configurations` table at request time.
 */
export const ThrottleConfigKey = (
  key: string,
  min: number,
  max: number,
): MethodDecorator & ClassDecorator =>
  SetMetadata(THROTTLE_CONFIG_KEY, { key, min, max } satisfies ThrottleConfigMeta);

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    @Optional()
    private readonly configurationService?: ConfigurationService,
  ) {
    super(options, storageService, reflector);
  }

  protected override async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const configMeta = this.reflector.getAllAndOverride<
      ThrottleConfigMeta | undefined
    >(THROTTLE_CONFIG_KEY, [
      requestProps.context.getHandler(),
      requestProps.context.getClass(),
    ]);

    if (configMeta && this.configurationService) {
      const configured = await this.configurationService.getNumber(
        configMeta.key,
        requestProps.limit,
      );
      const boundedLimit = Math.max(
        configMeta.min,
        Math.min(configMeta.max, Math.trunc(configured)),
      );
      return super.handleRequest({
        ...requestProps,
        limit: boundedLimit,
      });
    }

    return super.handleRequest(requestProps);
  }
}

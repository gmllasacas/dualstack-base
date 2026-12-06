import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { I18nService } from './common/i18n/i18n.service.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor.js';
import { requestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { createAppValidationPipe } from './common/pipes/app-validation.pipe.js';
import type { AppEnv } from './config/env.validation.js';

/**
 * Configures global middleware, security headers, CORS, validation,
 * exception mapping, response enveloping, and optional Swagger docs.
 * Shared between runtime bootstrap and E2E tests.
 */
export function configureApp(app: NestExpressApplication): ConfigService<AppEnv, true> {
  const configService = app.get<ConfigService<AppEnv, true>>(ConfigService);

  app.set('trust proxy', configService.get('TRUST_PROXY', { infer: true }));

  app.use(requestIdMiddleware);
  app.use(cookieParser());

  const defaultHelmet = helmet({
    xFrameOptions: { action: 'deny' },
  });
  const swaggerHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
      },
    },
    xFrameOptions: { action: 'deny' },
  });
  const swaggerEnabled = configService.get('SWAGGER_ENABLED', { infer: true });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (swaggerEnabled && req.path.startsWith('/api/docs')) {
      swaggerHelmet(req, res, next);
      return;
    }
    defaultHelmet(req, res, next);
  });

  app.enableCors({
    origin: configService.get('CORS_ORIGINS', { infer: true }),
    credentials: true,
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'X-Request-Id',
      'X-Requested-With',
    ],
    exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
  });

  const i18n = app.get(I18nService);

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(createAppValidationPipe(i18n));
  app.useGlobalFilters(new AllExceptionsFilter(i18n));
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());

  if (swaggerEnabled) {
    const appName = configService.get('APP_NAME', { infer: true });
    const swaggerConfig = new DocumentBuilder()
      .setTitle(appName)
      .setDescription('Unified REST API implementing CONTRACT.md')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      jsonDocumentUrl: 'api/docs-json',
    });
  }

  return configService;
}

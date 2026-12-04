import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  try {
    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
      logger: ['error', 'warn'],
    });
    const logger = app.get(Logger);
    app.useLogger(logger);

    const configService = configureApp(app);
    const port = configService.get('APP_PORT', { infer: true });

    await app.listen(port);
    logger.log(`API listening on port ${port}`, 'Bootstrap');
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown startup error';
    console.error(`[Bootstrap] Failed to start API: ${message}`);
    process.exit(1);
  }
}

await bootstrap();

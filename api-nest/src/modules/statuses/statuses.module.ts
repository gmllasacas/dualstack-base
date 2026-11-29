import { Global, Module } from '@nestjs/common';
import { StatusesController } from './statuses.controller.js';
import { StatusesService } from './statuses.service.js';

@Global()
@Module({
  controllers: [StatusesController],
  providers: [StatusesService],
  exports: [StatusesService],
})
export class StatusesModule {}

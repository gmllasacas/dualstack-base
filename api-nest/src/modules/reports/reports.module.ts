import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { StatusesModule } from '../statuses/statuses.module.js';
import { REPORT_EXPORTS_QUEUE } from './reports.constants.js';
import { ReportsController } from './reports.controller.js';
import { ReportsProcessor } from './reports.processor.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [
    StatusesModule,
    BullModule.registerQueue({ name: REPORT_EXPORTS_QUEUE }),
  ],
  controllers: [ReportsController],
  providers: [ReportsService, ReportsProcessor],
})
export class ReportsModule {}

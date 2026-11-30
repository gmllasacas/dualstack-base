import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { createUuidParamPipe } from '../../common/pipes/parse-uuid.pipe.js';
import { extractRequestMetadata } from '../../common/utils/request-context.util.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../auth/types/auth.types.js';
import { CreateReportExportDto } from './dto/create-report-export.dto.js';
import { GetReportExportsQueryDto } from './dto/get-report-exports-query.dto.js';
import { GetReportsSummaryQueryDto } from './dto/get-reports-summary-query.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('summary')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Get aggregated user and audit summary metrics' })
  getSummary(@Query() query: GetReportsSummaryQueryDto) {
    return this.reportsService.getSummary(query);
  }

  @Get('exports')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'List report exports requested by the current user' })
  listExports(
    @Query() query: GetReportExportsQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.reportsService.listExports(query, actor);
  }

  @Post('exports')
  @HttpCode(202)
  @RequirePermissions('reports:export')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Queue an asynchronous report export job' })
  createExport(
    @Body() dto: CreateReportExportDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.reportsService.createExport(
      dto,
      actor,
      extractRequestMetadata(req),
    );
  }

  @Get('exports/:id')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Get export status and metadata for the current user' })
  findOneExport(
    @Param('id', createUuidParamPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.reportsService.findOneExport(id, actor);
  }

  @Get('exports/:id/download')
  @RequirePermissions('reports:export')
  @ApiOperation({ summary: 'Download a completed report export file' })
  async downloadExport(
    @Param('id', createUuidParamPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const payload = await this.reportsService.prepareDownload(
      id,
      actor,
      extractRequestMetadata(req),
    );
    res.setHeader('Content-Type', payload.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${payload.fileName}"`,
    );
    return payload.file;
  }
}

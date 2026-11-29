import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetStatusesQueryDto } from './dto/get-statuses-query.dto.js';
import { StatusesService, type StatusItem } from './statuses.service.js';

@ApiTags('Statuses')
@ApiBearerAuth()
@Controller('statuses')
export class StatusesController {
  constructor(private readonly statusesService: StatusesService) {}

  // Global JwtAuthGuard will enforce authentication on this route starting in Phase 1.3.
  @Get()
  @ApiOperation({ summary: 'List canonical status metadata' })
  findAll(@Query() query: GetStatusesQueryDto): Promise<StatusItem[]> {
    return this.statusesService.findAll(query.entityType);
  }
}

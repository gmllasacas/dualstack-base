import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { createUuidParamPipe } from '../../common/pipes/parse-uuid.pipe.js';
import { AuditService } from './audit.service.js';
import { GetAuditLogsQueryDto } from './dto/get-audit-logs-query.dto.js';

@ApiTags('Audit Logs')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'List audit logs with pagination and filters' })
  findAll(@Query() query: GetAuditLogsQueryDto) {
    return this.auditService.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Get audit log entry by ID' })
  findOne(@Param('id', createUuidParamPipe()) id: string) {
    return this.auditService.findOne(id);
  }
}

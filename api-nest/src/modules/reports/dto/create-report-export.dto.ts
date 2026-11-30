import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  REPORT_EXPORT_FORMATS,
  REPORT_EXPORT_TYPES,
  type ReportExportFormat,
  type ReportExportType,
} from '../reports.constants.js';

export class ReportExportFiltersDto {
  @ApiPropertyOptional({ example: '2026-11-01T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30T23:59:59.999Z' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ example: 'active', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @ApiPropertyOptional({ example: 'USER_CREATED', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({ example: 'user', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  resourceType?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorId?: string;
}

export class CreateReportExportDto {
  @ApiProperty({ enum: REPORT_EXPORT_TYPES })
  @IsIn(REPORT_EXPORT_TYPES)
  type!: ReportExportType;

  @ApiProperty({ enum: REPORT_EXPORT_FORMATS })
  @IsIn(REPORT_EXPORT_FORMATS)
  format!: ReportExportFormat;

  @ApiPropertyOptional({ type: ReportExportFiltersDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportExportFiltersDto)
  filters?: ReportExportFiltersDto;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';
import {
  REPORT_EXPORT_TYPES,
  type ReportExportType,
} from '../reports.constants.js';

export class GetReportExportsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: REPORT_EXPORT_TYPES })
  @IsOptional()
  @IsIn(REPORT_EXPORT_TYPES)
  type?: ReportExportType;

  @ApiPropertyOptional({ example: 'completed' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;
}

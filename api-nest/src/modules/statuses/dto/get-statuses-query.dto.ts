import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export const STATUS_ENTITY_TYPES = ['user', 'client', 'report_export'] as const;
export type StatusEntityType = (typeof STATUS_ENTITY_TYPES)[number];

export class GetStatusesQueryDto {
  @ApiPropertyOptional({ enum: STATUS_ENTITY_TYPES })
  @IsOptional()
  @IsIn(STATUS_ENTITY_TYPES, {
    message: 'i18n:validation.invalidEntityType',
  })
  entityType?: StatusEntityType;
}

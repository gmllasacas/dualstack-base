import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

export const ROLE_SORT_FIELDS = ['createdAt', 'name', 'displayName'] as const;
export type RoleSortField = (typeof ROLE_SORT_FIELDS)[number];

export class GetRolesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ROLE_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(ROLE_SORT_FIELDS)
  sortBy: RoleSortField = 'createdAt';
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

export const CLIENT_SORT_FIELDS = [
  'createdAt',
  'name',
  'email',
  'company',
  'status',
] as const;
export type ClientSortField = (typeof CLIENT_SORT_FIELDS)[number];

export class GetClientsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'active' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @ApiPropertyOptional({ enum: CLIENT_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(CLIENT_SORT_FIELDS)
  sortBy: ClientSortField = 'createdAt';
}

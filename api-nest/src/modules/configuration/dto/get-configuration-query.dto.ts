import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class GetConfigurationQueryDto {
  @ApiPropertyOptional({ maxLength: 50, example: 'branding' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  group?: string;
}

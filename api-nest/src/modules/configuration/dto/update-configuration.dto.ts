import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class UpdateConfigurationEntryDto {
  @ApiProperty({ maxLength: 100, example: 'site.title' })
  @IsString()
  @MaxLength(100)
  key!: string;

  @ApiProperty({ nullable: true, example: 'Acme Portal' })
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  value!: string | null;
}

export class UpdateConfigurationDto {
  @ApiProperty({ type: [UpdateConfigurationEntryDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => UpdateConfigurationEntryDto)
  entries!: UpdateConfigurationEntryDto[];
}

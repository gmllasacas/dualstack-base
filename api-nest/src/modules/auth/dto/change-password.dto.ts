import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';
import {
  MaxUtf8Bytes,
  PASSWORD_MAX_UTF8_BYTES,
  PASSWORD_MIN_LENGTH,
} from '../../../common/utils/password.util.js';

export class ChangePasswordDto {
  @ApiProperty({ minLength: 1 })
  @IsString()
  @IsNotEmpty()
  currentPassword!: string;

  @ApiProperty({ minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_UTF8_BYTES })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'i18n:validation.passwordMinLength',
  })
  @MaxUtf8Bytes(PASSWORD_MAX_UTF8_BYTES, {
    message: 'i18n:validation.passwordMaxBytes',
  })
  newPassword!: string;
}

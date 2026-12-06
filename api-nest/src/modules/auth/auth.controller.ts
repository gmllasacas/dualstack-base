import * as fs from 'node:fs';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ThrottleConfigKey } from '../../common/throttler/app-throttler.guard.js';
import type { UploadedImageFile } from '../../common/utils/image-upload.util.js';
import { extractRequestMetadata } from '../../common/utils/request-context.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import { AuthService } from './auth.service.js';
import { ChangeEmailDto } from './dto/change-email.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { GetMyActivityQueryDto } from './dto/get-my-activity-query.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { CsrfOriginGuard } from './guards/csrf-origin.guard.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from './types/auth.types.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ThrottleConfigKey('security.login_rate_limit', 3, 100)
  @ApiOperation({ summary: 'Authenticate with email and password' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      dto.email,
      dto.password,
      extractRequestMetadata(req),
      Boolean(dto.rememberMe),
    );
    this.setRefreshCookie(
      res,
      result.refreshToken,
      result.refreshExpiresAt,
      result.rememberMe,
    );
    return result.response;
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @UseGuards(CsrfOriginGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Rotate refresh cookie and issue new access token' })
  async refresh(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieName = this.getRefreshCookieName();
    const rawCookie = (req.cookies as Record<string, unknown> | undefined)?.[
      cookieName
    ];
    const rawToken = typeof rawCookie === 'string' ? rawCookie : undefined;

    try {
      const result = await this.authService.refresh(
        rawToken,
        extractRequestMetadata(req),
      );
      this.setRefreshCookie(
        res,
        result.refreshToken,
        result.refreshExpiresAt,
        result.rememberMe,
      );
      return result.response;
    } catch (error) {
      this.clearRefreshCookie(res);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(CsrfOriginGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke session and clear refresh cookie' })
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieName = this.getRefreshCookieName();
    const rawCookie = (req.cookies as Record<string, unknown> | undefined)?.[
      cookieName
    ];
    const rawToken = typeof rawCookie === 'string' ? rawCookie : undefined;

    const result = await this.authService.logout(
      user,
      rawToken,
      extractRequestMetadata(req),
    );
    this.clearRefreshCookie(res);
    return result;
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get authenticated user profile and permissions' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user);
  }

  @Patch('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update current user profile names' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.updateProfile(
      user,
      dto,
      extractRequestMetadata(req),
    );
  }

  @Patch('me/email')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change current user email address' })
  changeEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangeEmailDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.changeEmail(user, dto, extractRequestMetadata(req));
  }

  @Get('me/activity')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List authenticated user personal audit activity' })
  myActivity(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: GetMyActivityQueryDto,
  ) {
    return this.authService.getMyActivity(user, query);
  }

  @Patch('me/password')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change current user password and revoke sessions' })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.changePassword(
      user,
      dto.currentPassword,
      dto.newPassword,
      extractRequestMetadata(req),
    );
    this.clearRefreshCookie(res);
    return result;
  }

  @Post('me/avatar')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Upload profile avatar image (PNG/JPEG/WebP, max 2 MB)' })
  uploadAvatar(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.uploadAvatar(user, file, extractRequestMetadata(req));
  }

  @Delete('me/avatar')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove profile avatar image' })
  removeAvatar(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.removeAvatar(user, extractRequestMetadata(req));
  }

  @Public()
  @Get('avatars/:filename')
  @ApiOperation({ summary: 'Serve uploaded user avatar image' })
  async getAvatar(
    @Param('filename') filename: string,
    @Res() res: Response,
  ): Promise<void> {
    const { filePath, contentType } =
      await this.authService.resolveAvatarAsset(filename);
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(filePath).pipe(res);
  }

  private getRefreshCookieName(): string {
    return this.configService.get('REFRESH_COOKIE_NAME', { infer: true });
  }

  private getBaseCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.configService.get('COOKIE_SECURE', { infer: true }),
      sameSite: this.configService.get('COOKIE_SAMESITE', { infer: true }),
      path: '/api/v1/auth',
    };
  }

  private setRefreshCookie(
    res: Response,
    rawToken: string,
    expiresAt?: Date,
    rememberMe = false,
  ): void {
    const options: CookieOptions = { ...this.getBaseCookieOptions() };
    if (rememberMe) {
      options.maxAge = expiresAt
        ? Math.max(0, expiresAt.getTime() - Date.now())
        : 604800 * 1000;
    }
    res.cookie(this.getRefreshCookieName(), rawToken, options);
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(this.getRefreshCookieName(), this.getBaseCookieOptions());
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { extractRequestMetadata } from '../../common/utils/request-context.util.js';
import type { AppEnv } from '../../config/env.validation.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { LoginDto } from './dto/login.dto.js';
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
    );
    this.setRefreshCookie(res, result.refreshToken);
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
      this.setRefreshCookie(res, result.refreshToken);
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

  private setRefreshCookie(res: Response, rawToken: string): void {
    const maxAgeMs =
      this.configService.get('JWT_REFRESH_TTL', { infer: true }) * 1000;
    res.cookie(this.getRefreshCookieName(), rawToken, {
      ...this.getBaseCookieOptions(),
      maxAge: maxAgeMs,
    });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(this.getRefreshCookieName(), this.getBaseCookieOptions());
  }
}

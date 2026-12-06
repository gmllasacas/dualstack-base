import * as fs from 'node:fs';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { extractRequestMetadata } from '../../common/utils/request-context.util.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../auth/types/auth.types.js';
import { ConfigurationService } from './configuration.service.js';
import { GetConfigurationQueryDto } from './dto/get-configuration-query.dto.js';
import { UpdateConfigurationDto } from './dto/update-configuration.dto.js';

@ApiTags('Configuration')
@Controller('configuration')
export class ConfigurationController {
  constructor(private readonly configurationService: ConfigurationService) {}

  @Public()
  @Get('public')
  @ApiOperation({ summary: 'Get public branding configuration' })
  getPublic() {
    return this.configurationService.getPublic();
  }

  @Public()
  @Get('assets/:filename')
  @ApiOperation({ summary: 'Serve uploaded branding asset' })
  async getAsset(
    @Param('filename') filename: string,
    @Res() res: Response,
  ): Promise<void> {
    const { filePath, contentType } =
      await this.configurationService.resolveAsset(filename);
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(filePath).pipe(res);
  }

  @ApiBearerAuth()
  @Get()
  @RequirePermissions('configuration:read')
  @ApiOperation({ summary: 'List all configuration entries' })
  findAll(@Query() query: GetConfigurationQueryDto) {
    return this.configurationService.findAll(query.group);
  }

  @ApiBearerAuth()
  @Put()
  @RequirePermissions('configuration:update')
  @ApiOperation({ summary: 'Update configuration entries' })
  update(
    @Body() dto: UpdateConfigurationDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.configurationService.update(
      dto,
      actor,
      extractRequestMetadata(req),
    );
  }

  @ApiBearerAuth()
  @Post('logo')
  @HttpCode(200)
  @RequirePermissions('configuration:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Upload branding logo image (PNG/JPEG/WebP, max 2 MB)' })
  uploadLogo(
    @UploadedFile()
    file:
      | {
          originalname: string;
          mimetype: string;
          buffer: Buffer;
          size: number;
        }
      | undefined,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.configurationService.uploadLogo(
      file,
      actor,
      extractRequestMetadata(req),
    );
  }

  @ApiBearerAuth()
  @Post('icon')
  @HttpCode(200)
  @RequirePermissions('configuration:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Upload branding favicon image (PNG/JPEG/WebP, max 2 MB)' })
  uploadIcon(
    @UploadedFile()
    file:
      | {
          originalname: string;
          mimetype: string;
          buffer: Buffer;
          size: number;
        }
      | undefined,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.configurationService.uploadIcon(
      file,
      actor,
      extractRequestMetadata(req),
    );
  }

  @ApiBearerAuth()
  @Post('login-image')
  @HttpCode(200)
  @RequirePermissions('configuration:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: 'Upload login side image (PNG/JPEG/WebP, max 2 MB)' })
  uploadLoginImage(
    @UploadedFile()
    file:
      | {
          originalname: string;
          mimetype: string;
          buffer: Buffer;
          size: number;
        }
      | undefined,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.configurationService.uploadLoginImage(
      file,
      actor,
      extractRequestMetadata(req),
    );
  }
}

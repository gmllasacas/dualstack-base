import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { createUuidParamPipe } from '../../common/pipes/parse-uuid.pipe.js';
import { extractRequestMetadata } from '../../common/utils/request-context.util.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../auth/types/auth.types.js';
import { ClientsService } from './clients.service.js';
import { CreateClientDto } from './dto/create-client.dto.js';
import { GetClientsQueryDto } from './dto/get-clients-query.dto.js';
import { UpdateClientDto } from './dto/update-client.dto.js';

@ApiTags('Clients')
@ApiBearerAuth()
@Controller('clients')
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get()
  @RequirePermissions('clients:read')
  @ApiOperation({ summary: 'List active/non-deleted clients with pagination and filters' })
  findAll(@Query() query: GetClientsQueryDto) {
    return this.clientsService.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('clients:read')
  @ApiOperation({ summary: 'Get client by ID' })
  findOne(@Param('id', createUuidParamPipe()) id: string) {
    return this.clientsService.findOne(id);
  }

  @Post()
  @RequirePermissions('clients:create')
  @ApiOperation({ summary: 'Create a client' })
  create(
    @Body() dto: CreateClientDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clientsService.create(dto, actor, extractRequestMetadata(req));
  }

  @Patch(':id')
  @RequirePermissions('clients:update')
  @ApiOperation({ summary: 'Update a client' })
  update(
    @Param('id', createUuidParamPipe()) id: string,
    @Body() dto: UpdateClientDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clientsService.update(
      id,
      dto,
      actor,
      extractRequestMetadata(req),
    );
  }

  @Delete(':id')
  @RequirePermissions('clients:delete')
  @ApiOperation({ summary: 'Soft-delete a client and liberate email' })
  remove(
    @Param('id', createUuidParamPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clientsService.remove(id, actor, extractRequestMetadata(req));
  }
}

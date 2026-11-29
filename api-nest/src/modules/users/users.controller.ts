import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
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
import { AssignUserRolesDto } from './dto/assign-user-roles.dto.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { GetUsersQueryDto } from './dto/get-users-query.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'List active/non-deleted users with pagination and filters' })
  findAll(@Query() query: GetUsersQueryDto) {
    return this.usersService.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'Get user by ID' })
  findOne(@Param('id', createUuidParamPipe()) id: string) {
    return this.usersService.findOne(id);
  }

  @Post()
  @RequirePermissions('users:create')
  @ApiOperation({ summary: 'Create a new user' })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.create(dto, actor, extractRequestMetadata(req));
  }

  @Patch(':id')
  @RequirePermissions('users:update')
  @ApiOperation({ summary: 'Update user profile or status' })
  update(
    @Param('id', createUuidParamPipe()) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.update(id, dto, actor, extractRequestMetadata(req));
  }

  @Put(':id/roles')
  @RequirePermissions('users:update')
  @ApiOperation({ summary: 'Replace assigned roles for a user' })
  assignRoles(
    @Param('id', createUuidParamPipe()) id: string,
    @Body() dto: AssignUserRolesDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.assignRoles(
      id,
      dto,
      actor,
      extractRequestMetadata(req),
    );
  }

  @Delete(':id')
  @RequirePermissions('users:delete')
  @ApiOperation({ summary: 'Soft-delete a user and liberate their email' })
  remove(
    @Param('id', createUuidParamPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.remove(id, actor, extractRequestMetadata(req));
  }
}

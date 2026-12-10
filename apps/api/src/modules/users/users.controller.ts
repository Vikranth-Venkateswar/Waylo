import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { pageQuerySchema, type PageQuery } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { FollowsService } from './follows.service.js';
import {
  createZoneSchema,
  type CreateZoneInput,
  updateProfileSchema,
  type UpdateProfileInput,
  updateSettingsSchema,
  type UpdateSettingsInput,
  updateZoneSchema,
  type UpdateZoneInput,
  usernameParamSchema,
  userSearchSchema,
  type UserSearchQuery,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

/**
 * Profiles, settings, privacy zones, follows and blocks.
 * Static paths are declared before `:id` paths (Express matches in order).
 */
@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly follows: FollowsService,
  ) {}

  /* ───────────── Discovery ───────────── */

  @Get('suggested')
  suggested(@CurrentUser('id') viewerId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.users.suggested(viewerId, page);
  }

  @Get('search')
  search(@CurrentUser('id') viewerId: string, @Query({ schema: userSearchSchema }) query: UserSearchQuery) {
    return this.users.search(viewerId, query);
  }

  @Get('by-username/:username')
  byUsername(@CurrentUser('id') viewerId: string, @Param('username', { schema: usernameParamSchema }) username: string) {
    return this.users.getByUsername(username, viewerId);
  }

  /* ───────────── The signed-in user ───────────── */

  @Patch('me')
  updateMe(@CurrentUser('id') userId: string, @Body({ schema: updateProfileSchema }) body: UpdateProfileInput) {
    return this.users.updateProfile(userId, body);
  }

  @Patch('me/settings')
  updateSettings(@CurrentUser('id') userId: string, @Body({ schema: updateSettingsSchema }) body: UpdateSettingsInput) {
    return this.users.updateSettings(userId, body);
  }

  @Get('me/privacy-zones')
  listZones(@CurrentUser('id') userId: string) {
    return this.users.listZones(userId);
  }

  @Post('me/privacy-zones')
  createZone(@CurrentUser('id') userId: string, @Body({ schema: createZoneSchema }) body: CreateZoneInput) {
    return this.users.createZone(userId, body);
  }

  @Patch('me/privacy-zones/:zoneId')
  updateZone(@CurrentUser('id') userId: string, @Param('zoneId', { schema: uuidSchema }) zoneId: string, @Body({ schema: updateZoneSchema }) body: UpdateZoneInput) {
    return this.users.updateZone(userId, zoneId, body);
  }

  @Delete('me/privacy-zones/:zoneId')
  @HttpCode(204)
  async deleteZone(@CurrentUser('id') userId: string, @Param('zoneId', { schema: uuidSchema }) zoneId: string): Promise<void> {
    await this.users.deleteZone(userId, zoneId);
  }

  @Get('me/follow-requests')
  followRequests(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.follows.listRequests(userId, page);
  }

  @Post('me/follow-requests/:userId/accept')
  @HttpCode(204)
  async acceptRequest(@CurrentUser('id') userId: string, @Param('userId', { schema: uuidSchema }) followerId: string): Promise<void> {
    await this.follows.acceptRequest(userId, followerId);
  }

  @Post('me/follow-requests/:userId/decline')
  @HttpCode(204)
  async declineRequest(@CurrentUser('id') userId: string, @Param('userId', { schema: uuidSchema }) followerId: string): Promise<void> {
    await this.follows.declineRequest(userId, followerId);
  }

  @Delete('me/followers/:userId')
  @HttpCode(204)
  async removeFollower(@CurrentUser('id') userId: string, @Param('userId', { schema: uuidSchema }) followerId: string): Promise<void> {
    await this.follows.removeFollower(userId, followerId);
  }

  @Get('me/blocks')
  blocks(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.follows.blockedUsers(userId, page);
  }

  /* ───────────── Other people ───────────── */

  @Get(':id')
  get(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.users.getById(id, viewerId);
  }

  @Get(':id/followers')
  followers(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.follows.followers(id, viewerId, page);
  }

  @Get(':id/following')
  following(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.follows.following(id, viewerId, page);
  }

  @Post(':id/follow')
  @HttpCode(200)
  follow(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.follows.follow(viewerId, id);
  }

  @Delete(':id/follow')
  @HttpCode(200)
  unfollow(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.follows.unfollow(viewerId, id);
  }

  @Post(':id/block')
  @HttpCode(200)
  block(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.follows.block(viewerId, id);
  }

  @Delete(':id/block')
  @HttpCode(200)
  unblock(@CurrentUser('id') viewerId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.follows.unblock(viewerId, id);
  }
}

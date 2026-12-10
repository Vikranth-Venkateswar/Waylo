import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { pageQuerySchema, type PageQuery } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import {
  communityListQuerySchema,
  type CommunityListQuery,
  communityRefSchema,
  createCommunitySchema,
  type CreateCommunityInput,
  memberRoleSchema,
  type MemberRoleInput,
  updateCommunitySchema,
  type UpdateCommunityInput,
} from './communities.schemas.js';
import { CommunitiesService } from './communities.service.js';

@ApiTags('communities')
@Controller('communities')
export class CommunitiesController {
  constructor(private readonly communities: CommunitiesService) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createCommunitySchema }) body: CreateCommunityInput) {
    return this.communities.create(userId, body);
  }

  @Get()
  list(@CurrentUser('id') userId: string, @Query({ schema: communityListQuerySchema }) query: CommunityListQuery) {
    return this.communities.list(userId, query);
  }

  // Static path before ':ref'. A community whose slug is "mine" is still reachable by id.
  @Get('mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.communities.mine(userId, page);
  }

  @Get(':ref')
  get(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string) {
    return this.communities.get(ref, userId);
  }

  @Patch(':ref')
  update(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string, @Body({ schema: updateCommunitySchema }) body: UpdateCommunityInput) {
    return this.communities.update(ref, userId, body);
  }

  @Delete(':ref')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string): Promise<void> {
    await this.communities.remove(ref, userId);
  }

  @Post(':ref/join')
  @HttpCode(200)
  join(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string) {
    return this.communities.join(ref, userId);
  }

  @Delete(':ref/join')
  @HttpCode(200)
  leave(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string) {
    return this.communities.leave(ref, userId);
  }

  @Get(':ref/members')
  members(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.communities.members(ref, userId, page);
  }

  @Get(':ref/requests')
  requests(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.communities.requests(ref, userId, page);
  }

  @Post(':ref/members/:userId/approve')
  @HttpCode(204)
  async approve(@CurrentUser('id') actorId: string, @Param('ref', { schema: communityRefSchema }) ref: string, @Param('userId', { schema: uuidSchema }) userId: string): Promise<void> {
    await this.communities.approve(ref, actorId, userId);
  }

  @Patch(':ref/members/:userId')
  setRole(
    @CurrentUser('id') actorId: string,
    @Param('ref', { schema: communityRefSchema }) ref: string,
    @Param('userId', { schema: uuidSchema }) userId: string,
    @Body({ schema: memberRoleSchema }) body: MemberRoleInput,
  ) {
    return this.communities.setRole(ref, actorId, userId, body.role);
  }

  @Delete(':ref/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser('id') actorId: string, @Param('ref', { schema: communityRefSchema }) ref: string, @Param('userId', { schema: uuidSchema }) userId: string): Promise<void> {
    await this.communities.removeMemberBy(ref, actorId, userId);
  }

  @Get(':ref/posts')
  posts(@CurrentUser('id') userId: string, @Param('ref', { schema: communityRefSchema }) ref: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.communities.postFeed(ref, userId, page);
  }
}

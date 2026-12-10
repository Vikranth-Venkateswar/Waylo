import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { pageQuerySchema, type PageQuery } from '../../common/http/pagination.js';
import { uuidSchema } from '../../common/http/schemas.js';
import { ConversationsService } from './conversations.service.js';
import {
  addMembersSchema,
  createGroupConversationSchema,
  listConversationsSchema,
  openDirectSchema,
  sendMessageSchema,
  type SendMessageInput,
  updateConversationSchema,
} from './messages.schemas.js';

@ApiTags('messages')
@Controller('conversations')
export class MessagesController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(@CurrentUser('id') userId: string, @Query({ schema: listConversationsSchema }) q: z.infer<typeof listConversationsSchema>) {
    return this.conversations.list(userId, q, q.box);
  }

  @Get('unread-count')
  unreadCount(@CurrentUser('id') userId: string) {
    return this.conversations.unreadCount(userId);
  }

  /** Opens (or returns) the direct conversation with another person. */
  @Post('direct')
  @HttpCode(200)
  openDirect(@CurrentUser('id') userId: string, @Body({ schema: openDirectSchema }) body: z.infer<typeof openDirectSchema>) {
    return this.conversations.openDirect(userId, body.userId);
  }

  @Post('group')
  createGroup(@CurrentUser('id') userId: string, @Body({ schema: createGroupConversationSchema }) body: z.infer<typeof createGroupConversationSchema>) {
    return this.conversations.createGroup(userId, body.title, body.memberIds);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.conversations.get(userId, id);
  }

  @Patch(':id')
  update(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateConversationSchema }) body: z.infer<typeof updateConversationSchema>) {
    return this.conversations.update(userId, id, body);
  }

  @Post(':id/members')
  @HttpCode(200)
  addMembers(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: addMembersSchema }) body: z.infer<typeof addMembersSchema>) {
    return this.conversations.addMembers(userId, id, body.memberIds);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Param('userId', { schema: uuidSchema }) target: string): Promise<void> {
    await this.conversations.removeMember(userId, id, target);
  }

  @Post(':id/leave')
  @HttpCode(204)
  async leave(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.conversations.leave(userId, id);
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.conversations.acceptRequest(userId, id);
  }

  @Post(':id/decline')
  @HttpCode(204)
  async decline(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.conversations.declineRequest(userId, id);
  }

  @Get(':id/messages')
  history(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Query({ schema: pageQuerySchema }) q: PageQuery) {
    return this.conversations.history(userId, id, q);
  }

  @Post(':id/messages')
  send(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: sendMessageSchema }) body: SendMessageInput) {
    return this.conversations.send(userId, id, body);
  }

  @Delete(':id/messages/:messageId')
  @HttpCode(204)
  async deleteMessage(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Param('messageId', { schema: uuidSchema }) messageId: string): Promise<void> {
    await this.conversations.deleteMessage(userId, id, messageId);
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.conversations.markRead(userId, id);
  }

  @Post(':id/delivered')
  @HttpCode(204)
  async delivered(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.conversations.markDelivered(userId, id);
  }
}

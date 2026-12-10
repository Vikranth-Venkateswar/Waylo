import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { uuidSchema } from '../../common/http/schemas.js';
import { RtError } from '../realtime/realtime.service.js';
import {
  acceptInviteSchema,
  createGroupSchema,
  type CreateGroupInput,
  inviteCodeSchema,
  inviteSchema,
  joinByCodeSchema,
  joinRequestSchema,
  listGroupsSchema,
  type ListGroupsQuery,
  locationSchema,
  type LocationInput,
  myMembershipSchema,
  raiseEmergencySchema,
  type RaiseEmergencyInput,
  updateEmergencySchema,
  updateGroupSchema,
  type UpdateGroupInput,
} from './groups.schemas.js';
import { GroupsService } from './groups.service.js';
import { LiveService } from './live.service.js';

const LIVE_ERRORS: Record<string, [number, string]> = {
  not_a_member: [404, 'Group not found'],
  not_found: [404, 'Not found'],
  forbidden: [403, 'You cannot do this'],
  group_not_live: [409, 'This ride is not in progress'],
  not_sharing: [409, 'Turn on location sharing for this ride first'],
  stale_location: [400, 'That position is too old'],
  rate_limited: [429, 'Positions are being sent too quickly'],
};

/** The live service reports problems as socket error codes; over HTTP they become status codes. */
async function rest<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof RtError) {
      const [status, message] = LIVE_ERRORS[e.code] ?? [400, 'Request failed'];
      throw new HttpException({ statusCode: status, code: e.code, message }, status);
    }
    throw e;
  }
}

@ApiTags('groups')
@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly live: LiveService,
  ) {}

  @Get()
  list(@CurrentUser('id') userId: string, @Query({ schema: listGroupsSchema }) q: ListGroupsQuery) {
    return this.groups.list(userId, q);
  }

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createGroupSchema }) body: CreateGroupInput) {
    return this.groups.create(userId, body);
  }

  /** Preview of a ride for someone holding its invite code. */
  @Get('by-code/:code')
  byCode(@CurrentUser('id') userId: string, @Param('code', { schema: inviteCodeSchema }) code: string) {
    return this.groups.byCode(userId, code);
  }

  @Post('join')
  @HttpCode(200)
  joinByCode(@CurrentUser('id') userId: string, @Body({ schema: joinByCodeSchema }) body: z.infer<typeof joinByCodeSchema>) {
    return this.groups.joinByCode(userId, body.code, body.vehicle);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.groups.get(userId, id);
  }

  @Patch(':id')
  update(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateGroupSchema }) body: UpdateGroupInput) {
    return this.groups.update(userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.groups.remove(userId, id);
  }

  @Post(':id/start')
  @HttpCode(200)
  start(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.groups.start(userId, id);
  }

  @Post(':id/finish')
  @HttpCode(200)
  finish(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.groups.finish(userId, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.groups.cancel(userId, id);
  }

  /* ───────────── Membership ───────────── */

  @Post(':id/invites')
  @HttpCode(200)
  invite(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: inviteSchema }) body: z.infer<typeof inviteSchema>) {
    return this.groups.invite(userId, id, body.userIds);
  }

  @Post(':id/invite/accept')
  @HttpCode(200)
  acceptInvite(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: acceptInviteSchema }) body: z.infer<typeof acceptInviteSchema>) {
    return this.groups.acceptInvite(userId, id, body.vehicle);
  }

  @Post(':id/invite/decline')
  @HttpCode(204)
  async declineInvite(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.groups.declineInvite(userId, id);
  }

  @Post(':id/requests')
  @HttpCode(200)
  requestToJoin(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: joinRequestSchema }) body: z.infer<typeof joinRequestSchema>) {
    return this.groups.requestToJoin(userId, id, body);
  }

  @Delete(':id/requests/mine')
  @HttpCode(204)
  async cancelRequest(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.groups.cancelRequest(userId, id);
  }

  @Post(':id/requests/:requestId/approve')
  @HttpCode(200)
  approve(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Param('requestId', { schema: uuidSchema }) requestId: string) {
    return this.groups.answerRequest(userId, id, requestId, true);
  }

  @Post(':id/requests/:requestId/decline')
  @HttpCode(200)
  decline(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Param('requestId', { schema: uuidSchema }) requestId: string) {
    return this.groups.answerRequest(userId, id, requestId, false);
  }

  @Post(':id/leave')
  @HttpCode(204)
  async leave(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.groups.leave(userId, id);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Param('userId', { schema: uuidSchema }) target: string): Promise<void> {
    await this.groups.removeMember(userId, id, target);
  }

  @Patch(':id/membership')
  updateMine(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: myMembershipSchema }) body: z.infer<typeof myMembershipSchema>) {
    return this.groups.updateMyMembership(userId, id, body.vehicle);
  }

  /* ───────────── Live location (HTTP fallback for the socket) ───────────── */

  @Get(':id/live')
  liveState(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return rest(this.live.snapshot(id, userId));
  }

  @Post(':id/sharing/start')
  @HttpCode(200)
  async startSharing(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return { sharing: await rest(this.live.startSharing(userId, id)) };
  }

  @Post(':id/sharing/stop')
  @HttpCode(200)
  async stopSharing(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return { sharing: await rest(this.live.stopSharing(userId, id)) };
  }

  @Post(':id/location')
  @HttpCode(200)
  async location(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: locationSchema }) body: LocationInput) {
    return { participant: await rest(this.live.updateLocation(userId, id, body)) };
  }

  /* ───────────── Emergency alerts (ride members only; never emergency services) ───────────── */

  @Get(':id/emergencies')
  emergencies(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return rest(this.live.listEmergencies(userId, id));
  }

  @Post(':id/emergencies')
  raise(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: raiseEmergencySchema }) body: RaiseEmergencyInput) {
    return rest(this.live.raiseEmergency(userId, id, body));
  }

  @Patch(':id/emergencies/:alertId')
  updateEmergency(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: uuidSchema }) id: string,
    @Param('alertId', { schema: uuidSchema }) alertId: string,
    @Body({ schema: updateEmergencySchema }) body: z.infer<typeof updateEmergencySchema>,
  ) {
    return rest(this.live.updateEmergency(userId, id, alertId, body.status));
  }
}

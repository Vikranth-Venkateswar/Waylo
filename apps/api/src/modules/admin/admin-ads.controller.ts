import { Body, Controller, Delete, Get, HttpCode, Ip, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.js';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { apiToEnum, uuidSchema } from '../../common/http/schemas.js';
import type { CampaignStatus } from '../../generated/prisma/client.js';
import { AdminAdsService } from './admin-ads.service.js';
import {
  adminAdsQuery,
  adminCampaignsQuery,
  adminEventsQuery,
  adSchema,
  adUpdateSchema,
  campaignSchema,
  campaignStatusSchema,
  campaignUpdateSchema,
  eventSchema,
  eventUpdateSchema,
  sponsorSchema,
  sponsorUpdateSchema,
} from './admin.schemas.js';

const id = { schema: uuidSchema };

/** Sponsorship and advertising management: administrators only. */
@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin')
export class AdminAdsController {
  constructor(private readonly svc: AdminAdsService) {}

  /* ───────────── Sponsors ───────────── */

  @Get('sponsors')
  sponsors(@Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.svc.sponsors(page);
  }

  @Get('sponsors/:id')
  sponsor(@Param('id', id) sponsorId: string) {
    return this.svc.sponsor(sponsorId);
  }

  @Post('sponsors')
  createSponsor(@CurrentUser() actor: AuthUser, @Body({ schema: sponsorSchema }) body: z.infer<typeof sponsorSchema>, @Ip() ip: string) {
    return this.svc.createSponsor(actor, body, ip);
  }

  @Patch('sponsors/:id')
  updateSponsor(@CurrentUser() actor: AuthUser, @Param('id', id) sponsorId: string, @Body({ schema: sponsorUpdateSchema }) body: z.infer<typeof sponsorUpdateSchema>, @Ip() ip: string) {
    return this.svc.updateSponsor(actor, sponsorId, body, ip);
  }

  @Delete('sponsors/:id')
  deleteSponsor(@CurrentUser() actor: AuthUser, @Param('id', id) sponsorId: string, @Ip() ip: string) {
    return this.svc.deleteSponsor(actor, sponsorId, ip);
  }

  /* ───────────── Campaigns ───────────── */

  @Get('campaigns')
  campaigns(@Query({ schema: adminCampaignsQuery }) query: z.infer<typeof adminCampaignsQuery>) {
    return this.svc.campaigns(query);
  }

  @Get('campaigns/:id')
  campaign(@Param('id', id) campaignId: string) {
    return this.svc.campaign(campaignId);
  }

  @Post('campaigns')
  createCampaign(@CurrentUser() actor: AuthUser, @Body({ schema: campaignSchema }) body: z.infer<typeof campaignSchema>, @Ip() ip: string) {
    return this.svc.createCampaign(actor, body, ip);
  }

  @Patch('campaigns/:id')
  updateCampaign(@CurrentUser() actor: AuthUser, @Param('id', id) campaignId: string, @Body({ schema: campaignUpdateSchema }) body: z.infer<typeof campaignUpdateSchema>, @Ip() ip: string) {
    return this.svc.updateCampaign(actor, campaignId, body, ip);
  }

  @Post('campaigns/:id/status')
  @HttpCode(200)
  campaignStatus(@CurrentUser() actor: AuthUser, @Param('id', id) campaignId: string, @Body({ schema: campaignStatusSchema }) body: z.infer<typeof campaignStatusSchema>, @Ip() ip: string) {
    return this.svc.setCampaignStatus(actor, campaignId, apiToEnum<CampaignStatus>(body.status), ip);
  }

  @Delete('campaigns/:id')
  @HttpCode(204)
  async deleteCampaign(@CurrentUser() actor: AuthUser, @Param('id', id) campaignId: string, @Ip() ip: string): Promise<void> {
    await this.svc.deleteCampaign(actor, campaignId, ip);
  }

  /* ───────────── Advertisements ───────────── */

  @Get('ads')
  ads(@Query({ schema: adminAdsQuery }) query: z.infer<typeof adminAdsQuery>) {
    return this.svc.ads(query);
  }

  @Get('ads/:id')
  ad(@Param('id', id) adId: string) {
    return this.svc.ad(adId);
  }

  @Post('ads')
  createAd(@CurrentUser() actor: AuthUser, @Body({ schema: adSchema }) body: z.infer<typeof adSchema>, @Ip() ip: string) {
    return this.svc.createAd(actor, body, ip);
  }

  @Patch('ads/:id')
  updateAd(@CurrentUser() actor: AuthUser, @Param('id', id) adId: string, @Body({ schema: adUpdateSchema }) body: z.infer<typeof adUpdateSchema>, @Ip() ip: string) {
    return this.svc.updateAd(actor, adId, body, ip);
  }

  @Post('ads/:id/approve')
  @HttpCode(200)
  approveAd(@CurrentUser() actor: AuthUser, @Param('id', id) adId: string, @Ip() ip: string) {
    return this.svc.setAdStatus(actor, adId, 'approve', ip);
  }

  @Post('ads/:id/pause')
  @HttpCode(200)
  pauseAd(@CurrentUser() actor: AuthUser, @Param('id', id) adId: string, @Ip() ip: string) {
    return this.svc.setAdStatus(actor, adId, 'pause', ip);
  }

  @Post('ads/:id/reject')
  @HttpCode(200)
  rejectAd(@CurrentUser() actor: AuthUser, @Param('id', id) adId: string, @Ip() ip: string) {
    return this.svc.setAdStatus(actor, adId, 'reject', ip);
  }

  @Delete('ads/:id')
  @HttpCode(204)
  async deleteAd(@CurrentUser() actor: AuthUser, @Param('id', id) adId: string, @Ip() ip: string): Promise<void> {
    await this.svc.deleteAd(actor, adId, ip);
  }

  /* ───────────── Sponsored events ───────────── */

  @Get('sponsored-events')
  events(@Query({ schema: adminEventsQuery }) query: z.infer<typeof adminEventsQuery>) {
    return this.svc.events(query);
  }

  @Get('sponsored-events/:id')
  event(@Param('id', id) eventId: string) {
    return this.svc.event(eventId);
  }

  @Post('sponsored-events')
  createEvent(@CurrentUser() actor: AuthUser, @Body({ schema: eventSchema }) body: z.infer<typeof eventSchema>, @Ip() ip: string) {
    return this.svc.createEvent(actor, body, ip);
  }

  @Patch('sponsored-events/:id')
  updateEvent(@CurrentUser() actor: AuthUser, @Param('id', id) eventId: string, @Body({ schema: eventUpdateSchema }) body: z.infer<typeof eventUpdateSchema>, @Ip() ip: string) {
    return this.svc.updateEvent(actor, eventId, body, ip);
  }

  @Post('sponsored-events/:id/publish')
  @HttpCode(200)
  publish(@CurrentUser() actor: AuthUser, @Param('id', id) eventId: string, @Ip() ip: string) {
    return this.svc.setPublished(actor, eventId, true, ip);
  }

  @Post('sponsored-events/:id/unpublish')
  @HttpCode(200)
  unpublish(@CurrentUser() actor: AuthUser, @Param('id', id) eventId: string, @Ip() ip: string) {
    return this.svc.setPublished(actor, eventId, false, ip);
  }

  @Delete('sponsored-events/:id')
  @HttpCode(204)
  async deleteEvent(@CurrentUser() actor: AuthUser, @Param('id', id) eventId: string, @Ip() ip: string): Promise<void> {
    await this.svc.deleteEvent(actor, eventId, ip);
  }

  /* ───────────── Reporting ───────────── */

  @Get('reporting/campaigns/:id')
  campaignReport(@Param('id', id) campaignId: string) {
    return this.svc.campaignReport(campaignId);
  }

  @Get('reporting/ads/:id')
  adReport(@Param('id', id) adId: string) {
    return this.svc.adReport(adId);
  }

  @Get('reporting/events/:id')
  eventReport(@Param('id', id) eventId: string) {
    return this.svc.eventReport(eventId);
  }
}

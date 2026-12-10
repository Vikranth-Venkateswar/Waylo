import { Body, Controller, Get, Post, Query, Res } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { type PageQuery, pageQuerySchema } from '../../common/http/pagination.js';
import { type CreateReportInput, createReportSchema } from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** 201 for a new report, 200 when the caller already has an open report on the same target. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  async create(@CurrentUser('id') userId: string, @Body({ schema: createReportSchema }) body: CreateReportInput, @Res({ passthrough: true }) res: Response) {
    const { report, created } = await this.reports.create(userId, body);
    res.status(created ? 201 : 200);
    return { ...report, alreadyReported: !created };
  }

  @Get('mine')
  mine(@CurrentUser('id') userId: string, @Query({ schema: pageQuerySchema }) page: PageQuery) {
    return this.reports.mine(userId, page);
  }
}

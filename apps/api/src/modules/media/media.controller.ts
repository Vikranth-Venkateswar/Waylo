import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { uuidSchema } from '../../common/http/schemas.js';
import { type CreateUploadInput, createUploadSchema } from './media.schemas.js';
import { MediaService } from './media.service.js';

@ApiTags('media')
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /** Step 1: reserve an upload and receive a presigned PUT URL. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('uploads')
  createUpload(@CurrentUser('id') userId: string, @Body({ schema: createUploadSchema }) body: CreateUploadInput) {
    return this.media.createUpload(userId, body);
  }

  /** Step 3: tell the API the PUT finished; verifies the file and starts processing. */
  @Post(':id/complete')
  @HttpCode(200)
  complete(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.media.completeUpload(userId, id);
  }

  /**
   * Alternative to steps 2 + 3 for web pages: PUT the image bytes here (raw
   * body with its Content-Type); the API stores and verifies them.
   */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Put(':id/file')
  @HttpCode(200)
  uploadFile(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string, @Req() req: { body: unknown }, @Headers('content-type') contentType: string | undefined) {
    return this.media.uploadDirect(userId, id, req.body, contentType);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string) {
    return this.media.get(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.media.remove(userId, id);
  }
}

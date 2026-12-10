import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Post, Query } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { UsersReader } from '../users/users.reader.js';
import {
  changePasswordSchema,
  confirmPasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  usernameAvailableSchema,
} from './auth.schemas.js';
import type { z } from 'zod';
import { AuthService } from './auth.service.js';

// Credential routes get a much tighter limit than the rest of the API.
const authLimit = { default: { limit: env.AUTH_THROTTLE_LIMIT, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersReader,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Throttle(authLimit)
  @Post('register')
  register(@Body({ schema: registerSchema }) body: z.infer<typeof registerSchema>) {
    return this.auth.register(body);
  }

  @Public()
  @Throttle(authLimit)
  @Post('login')
  @HttpCode(200)
  login(@Body({ schema: loginSchema }) body: z.infer<typeof loginSchema>) {
    return this.auth.login(body);
  }

  @Public()
  @Throttle(authLimit)
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body({ schema: refreshSchema }) body: z.infer<typeof refreshSchema>) {
    return this.auth.refresh(body.refreshToken);
  }

  /** Signs this device out. Answers the same for unknown tokens. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Body({ schema: refreshSchema }) body: z.infer<typeof refreshSchema>): Promise<void> {
    await this.auth.logout(body.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(@CurrentUser('id') userId: string): Promise<void> {
    await this.auth.logoutEverywhere(userId);
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const me = await this.users.me(user.id);
    if (!me) throw new NotFoundException();
    return me;
  }

  @Public()
  @Throttle(authLimit)
  @Get('username-available')
  async usernameAvailable(@Query({ schema: usernameAvailableSchema }) query: z.infer<typeof usernameAvailableSchema>) {
    const taken = await this.prisma.user.findUnique({ where: { username: query.username }, select: { id: true } });
    return { username: query.username, available: taken === null };
  }

  @Public()
  @Throttle(authLimit)
  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body({ schema: tokenSchema }) body: z.infer<typeof tokenSchema>) {
    return { verified: await this.auth.verifyEmail(body.token) };
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('resend-verification')
  @HttpCode(202)
  async resendVerification(@CurrentUser('id') userId: string) {
    await this.auth.resendVerification(userId);
    return { sent: true };
  }

  /** Same answer whether or not the address has an account. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(202)
  forgotPassword(@Body({ schema: forgotPasswordSchema }) body: z.infer<typeof forgotPasswordSchema>) {
    this.auth.requestPasswordReset(body.email);
    return { sent: true };
  }

  @Public()
  @Throttle(authLimit)
  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body({ schema: resetPasswordSchema }) body: z.infer<typeof resetPasswordSchema>) {
    return { reset: await this.auth.resetPassword(body.token, body.password) };
  }

  @Throttle(authLimit)
  @Post('change-password')
  @HttpCode(200)
  changePassword(@CurrentUser('id') userId: string, @Body({ schema: changePasswordSchema }) body: z.infer<typeof changePasswordSchema>) {
    return this.auth.changePassword(userId, body.currentPassword, body.newPassword);
  }

  @Throttle(authLimit)
  @Post('deactivate')
  @HttpCode(204)
  async deactivate(@CurrentUser('id') userId: string, @Body({ schema: confirmPasswordSchema }) body: z.infer<typeof confirmPasswordSchema>): Promise<void> {
    await this.auth.deactivate(userId, body.password);
  }

  /** Deletes the account. Body: `{ password }`. */
  @Throttle(authLimit)
  @Delete('account')
  @HttpCode(200)
  deleteAccount(@CurrentUser('id') userId: string, @Body({ schema: confirmPasswordSchema }) body: z.infer<typeof confirmPasswordSchema>) {
    return this.auth.requestDeletion(userId, body.password);
  }
}

import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Infrastructure module: global so every feature can inject PrismaService. */
@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}

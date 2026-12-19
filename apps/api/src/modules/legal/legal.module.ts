import { Module } from '@nestjs/common';
import { LegalController } from './legal.controller.js';

/** Public privacy policy, terms of use and account-deletion pages. */
@Module({ controllers: [LegalController] })
export class LegalModule {}

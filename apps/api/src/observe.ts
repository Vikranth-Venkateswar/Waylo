import { createObserveModule } from '@nestjs/observe';

/** NestJS Observe (optional APM). Sends nothing unless OBSERVE_APP_KEY is set. */
export const { ObserveModule, ObserveInstrument } = createObserveModule();

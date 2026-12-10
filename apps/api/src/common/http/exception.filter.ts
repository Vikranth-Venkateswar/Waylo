import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';

/**
 * One error shape for the whole API: `{ statusCode, message, error, code? }`.
 * HttpExceptions pass through unchanged; known database errors are mapped to
 * the matching 4xx; everything else is logged and answered with a generic 500
 * (no stack traces or SQL ever reach a client).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') throw exception;
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const headers = (exception as { headers?: Record<string, string> }).headers;
      if (headers) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
      res.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'Already exists', error: 'Conflict', code: 'conflict' });
        return;
      }
      if (exception.code === 'P2025') {
        res.status(HttpStatus.NOT_FOUND).json({ statusCode: 404, message: 'Not found', error: 'Not Found' });
        return;
      }
      if (exception.code === 'P2003') {
        res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, message: 'Referenced record does not exist', error: 'Bad Request' });
        return;
      }
    }

    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Internal server error', error: 'Internal Server Error' });
  }
}

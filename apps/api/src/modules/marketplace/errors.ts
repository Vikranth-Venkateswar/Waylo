import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

/** Errors carry a stable `code` the website and app can branch on, and a message people can read. */
export const bad = (code: string, message: string, extra: Record<string, unknown> = {}) => new BadRequestException({ statusCode: 400, error: 'Bad Request', code, message, ...extra });
export const conflict = (code: string, message: string, extra: Record<string, unknown> = {}) => new ConflictException({ statusCode: 409, error: 'Conflict', code, message, ...extra });
export const forbidden = (code: string, message: string) => new ForbiddenException({ statusCode: 403, error: 'Forbidden', code, message });
export const notFound = (message: string) => new NotFoundException(message);

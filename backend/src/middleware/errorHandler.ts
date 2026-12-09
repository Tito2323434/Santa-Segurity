import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      ok: false,
      error: err.code,
      message: err.message,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      ok: false,
      error: 'VALIDATION_ERROR',
      message: 'Invalid request payload',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  // Handle Prisma unique constraint errors cleanly without leaking schema internals
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  ) {
    res.status(409).json({
      ok: false,
      error: 'CONFLICT',
      message: 'A record with that unique value already exists',
    });
    return;
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[SANTA_ERROR]', err);
  }

  res.status(500).json({
    ok: false,
    error: 'INTERNAL_ERROR',
    message: 'An internal error occurred',
  });
}

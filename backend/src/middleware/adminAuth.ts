import type { AdminRole } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { hashSha256 } from '../crypto/hmac';
import { prisma } from '../db/prisma';
import { AppError } from './errorHandler';

export const SESSION_COOKIE_NAME = 'santa_session';
export const CSRF_COOKIE_NAME = 'santa_csrf';

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  sessionId: string;
  csrfToken: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: AuthenticatedAdmin;
    }
  }
}

interface SessionJwtClaims {
  sid: string;
  sub: string;
  role: AdminRole;
}

export function signSessionJwt(claims: SessionJwtClaims, expiresInHours: number): string {
  return jwt.sign(claims, env.JWT_ADMIN_SECRET, {
    expiresIn: `${expiresInHours}h`,
    issuer: 'santa-security',
    audience: 'santa-admin',
  });
}

/**
 * Verifies the admin session cookie against JWT + persisted AdminSession record,
 * and enforces CSRF header verification on mutating HTTP methods.
 */
export async function requireAdminAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawCookie) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    let decoded: SessionJwtClaims;
    try {
      decoded = jwt.verify(rawCookie, env.JWT_ADMIN_SECRET, {
        issuer: 'santa-security',
        audience: 'santa-admin',
      }) as SessionJwtClaims;
    } catch {
      throw new AppError(401, 'INVALID_SESSION', 'Invalid or expired session token');
    }

    const tokenHash = hashSha256(rawCookie);
    const session = await prisma.adminSession.findUnique({
      where: { id: decoded.sid },
      include: { admin: true },
    });

    if (
      !session ||
      session.tokenHash !== tokenHash ||
      session.revokedAt !== null ||
      session.expiresAt < new Date() ||
      !session.admin.isActive
    ) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Session is no longer valid');
    }

    const mutatingMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (mutatingMethod) {
      const headerCsrf = req.headers['x-csrf-token'];
      if (!headerCsrf || typeof headerCsrf !== 'string' || headerCsrf !== session.csrfToken) {
        throw new AppError(403, 'CSRF_INVALID', 'Invalid or missing CSRF token');
      }
    }

    req.admin = {
      id: session.admin.id,
      email: session.admin.email,
      username: session.admin.username,
      role: session.admin.role,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.admin) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!allowedRoles.includes(req.admin.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this operation'));
      return;
    }
    next();
  };
}

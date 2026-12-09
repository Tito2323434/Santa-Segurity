import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { verifyArgon2id } from '../crypto/argon2';
import { decryptAtRest, encryptAtRest, hashSha256 } from '../crypto/hmac';
import { buildTotpUri, generateTotpSecret, verifyTotpCode } from '../crypto/totp';
import { prisma } from '../db/prisma';
import {
  CSRF_COOKIE_NAME,
  requireAdminAuth,
  SESSION_COOKIE_NAME,
  signSessionJwt,
} from '../middleware/adminAuth';
import { AppError } from '../middleware/errorHandler';
import { adminLoginLimiter } from '../middleware/rateLimiter';
import { recordAuditLog } from '../services/auditService';
import { getRealClientIp } from '../utils/ip';

export const adminAuthRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

adminAuthRouter.post('/auth/login', adminLoginLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const email = body.email.trim().toLowerCase();
    const clientIp = getRealClientIp(req);
    const userAgent = req.headers['user-agent']?.slice(0, 255) ?? null;

    const admin = await prisma.adminUser.findUnique({ where: { email } });

    if (!admin || !admin.isActive || !(await verifyArgon2id(body.password, admin.passwordHash))) {
      await prisma.adminLoginLog.create({
        data: {
          adminId: admin?.id ?? null,
          email,
          ipAddress: clientIp,
          userAgent,
          success: false,
          reason: !admin ? 'USER_NOT_FOUND' : !admin.isActive ? 'ACCOUNT_DISABLED' : 'INVALID_PASSWORD',
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (admin.twoFactorEnabled) {
      if (!body.totpCode) {
        res.status(200).json({
          ok: false,
          requiresTwoFactor: true,
          message: 'Two-factor authentication code required',
        });
        return;
      }
      if (!admin.twoFactorSecret) {
        throw new AppError(500, 'TOTP_MISCONFIGURED', '2FA configuration missing');
      }
      const secret = decryptAtRest(admin.twoFactorSecret);
      if (!verifyTotpCode(secret, body.totpCode)) {
        await prisma.adminLoginLog.create({
          data: {
            adminId: admin.id,
            email,
            ipAddress: clientIp,
            userAgent,
            success: false,
            reason: 'INVALID_2FA_CODE',
          },
        });
        throw new AppError(401, 'INVALID_2FA', 'Invalid two-factor authentication code');
      }
    }

    const sessionId = crypto.randomUUID();
    const csrfToken = crypto.randomBytes(24).toString('hex');
    const rawJwt = signSessionJwt(
      { sid: sessionId, sub: admin.id, role: admin.role },
      env.SESSION_TTL_HOURS
    );
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600 * 1000);

    await prisma.$transaction([
      prisma.adminSession.create({
        data: {
          id: sessionId,
          adminId: admin.id,
          tokenHash: hashSha256(rawJwt),
          csrfToken,
          ipAddress: clientIp,
          userAgent,
          expiresAt,
        },
      }),
      prisma.adminUser.update({
        where: { id: admin.id },
        data: {
          lastLoginAt: new Date(),
          lastLoginIp: clientIp,
        },
      }),
      prisma.adminLoginLog.create({
        data: {
          adminId: admin.id,
          email,
          ipAddress: clientIp,
          userAgent,
          success: true,
        },
      }),
    ]);

    await recordAuditLog({
      category: 'ADMIN_AUTH',
      action: 'ADMIN_LOGIN',
      actorType: 'ADMIN',
      actorId: admin.id,
      ipAddress: clientIp,
      details: { email: admin.email, role: admin.role },
    });

    const isProd = env.NODE_ENV === 'production';
    const crossOrigin = env.CROSS_ORIGIN_COOKIES === 'true';
    const sameSitePolicy: 'none' | 'lax' = isProd && crossOrigin ? 'none' : 'lax';
    res.cookie(SESSION_COOKIE_NAME, rawJwt, {
      httpOnly: true,
      sameSite: sameSitePolicy,
      secure: isProd,
      expires: expiresAt,
      path: '/',
    });
    res.cookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      sameSite: sameSitePolicy,
      secure: isProd,
      expires: expiresAt,
      path: '/',
    });

    res.json({
      ok: true,
      csrfToken,
      admin: {
        id: admin.id,
        email: admin.email,
        username: admin.username,
        role: admin.role,
        twoFactorEnabled: admin.twoFactorEnabled,
        lastLoginAt: admin.lastLoginAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

adminAuthRouter.post('/auth/logout', requireAdminAuth, async (req, res, next) => {
  try {
    if (req.admin) {
      await prisma.adminSession.update({
        where: { id: req.admin.sessionId },
        data: { revokedAt: new Date() },
      });
      await recordAuditLog({
        category: 'ADMIN_AUTH',
        action: 'ADMIN_LOGOUT',
        actorType: 'ADMIN',
        actorId: req.admin.id,
        ipAddress: getRealClientIp(req),
      });
    }
    const isProd = env.NODE_ENV === 'production';
    const crossOrigin = env.CROSS_ORIGIN_COOKIES === 'true';
    const clearOpts = {
      path: '/',
      sameSite: (isProd && crossOrigin ? 'none' : 'lax') as 'none' | 'lax',
      secure: isProd,
    };
    res.clearCookie(SESSION_COOKIE_NAME, clearOpts);
    res.clearCookie(CSRF_COOKIE_NAME, clearOpts);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

adminAuthRouter.get('/auth/me', requireAdminAuth, async (req, res, next) => {
  try {
    const admin = await prisma.adminUser.findUniqueOrThrow({
      where: { id: req.admin!.id },
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        lastLoginIp: true,
        createdAt: true,
      },
    });
    res.json({
      ok: true,
      csrfToken: req.admin!.csrfToken,
      admin,
    });
  } catch (err) {
    next(err);
  }
});

adminAuthRouter.post('/auth/2fa/setup', requireAdminAuth, async (req, res, next) => {
  try {
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.id } });
    const secret = generateTotpSecret();
    const otpauthUri = buildTotpUri(secret, admin.email, 'SANTA SECURITY');

    await prisma.adminUser.update({
      where: { id: admin.id },
      data: {
        twoFactorSecret: encryptAtRest(secret),
        twoFactorEnabled: false,
      },
    });

    res.json({
      ok: true,
      secret,
      otpauthUri,
    });
  } catch (err) {
    next(err);
  }
});

adminAuthRouter.post('/auth/2fa/enable', requireAdminAuth, async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.id } });
    if (!admin.twoFactorSecret) {
      throw new AppError(400, 'TOTP_NOT_INITIALIZED', 'Run 2FA setup first');
    }
    const secret = decryptAtRest(admin.twoFactorSecret);
    if (!verifyTotpCode(secret, code)) {
      throw new AppError(400, 'INVALID_2FA', 'Invalid verification code');
    }

    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { twoFactorEnabled: true },
    });

    await recordAuditLog({
      category: 'ADMIN_AUTH',
      action: 'ADMIN_2FA_ENABLED',
      actorType: 'ADMIN',
      actorId: admin.id,
      ipAddress: getRealClientIp(req),
    });

    res.json({ ok: true, twoFactorEnabled: true });
  } catch (err) {
    next(err);
  }
});

adminAuthRouter.post('/auth/2fa/disable', requireAdminAuth, async (req, res, next) => {
  try {
    const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin!.id } });
    if (!(await verifyArgon2id(password, admin.passwordHash))) {
      throw new AppError(401, 'INVALID_PASSWORD', 'Password confirmation failed');
    }

    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { twoFactorEnabled: false, twoFactorSecret: null },
    });

    await recordAuditLog({
      category: 'ADMIN_AUTH',
      action: 'ADMIN_2FA_DISABLED',
      actorType: 'ADMIN',
      actorId: admin.id,
      ipAddress: getRealClientIp(req),
    });

    res.json({ ok: true, twoFactorEnabled: false });
  } catch (err) {
    next(err);
  }
});

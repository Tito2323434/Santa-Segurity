import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { hashArgon2id } from '../crypto/argon2';
import { getPublicVerificationKeys, rotateSigningKey } from '../crypto/ed25519';
import { prisma } from '../db/prisma';
import {
  codexMarketAdapter,
  listCodexOrders,
  provisionOrderAndLicense,
  updateCodexOrderStatus,
} from '../integrations/codex-market/codexMarketService';
import { requireAdminAuth, requireRole } from '../middleware/adminAuth';
import { AppError } from '../middleware/errorHandler';
import { adminApiLimiter } from '../middleware/rateLimiter';
import { recordAuditLog, recordLicenseHistory } from '../services/auditService';
import { createOrUpdateIntegrityManifest } from '../services/integrityService';
import { createLicenseRecord } from '../services/licenseService';
import { protectAndPackageResource } from '../services/packagerService';
import { getSecuritySettings, updateSecuritySettings } from '../services/settingsService';
import { getRealClientIp, isValidIpAddress } from '../utils/ip';
import { computeExpirationFromType } from '../utils/licenseKey';

function param(req: Request, key: string): string {
  const value = req.params[key];
  return Array.isArray(value) ? value[0] : value;
}

export const adminRouter = Router();

adminRouter.use(adminApiLimiter);
adminRouter.use(requireAdminAuth);

// ============================================================================
// 1. DASHBOARD OVERVIEW & CHARTS
// ============================================================================
adminRouter.get('/dashboard', async (_req, res, next) => {
  try {
    const settings = await getSecuritySettings();
    const now = new Date();
    const soonThreshold = new Date(now.getTime() + settings.expiringSoonDays * 86400 * 1000);

    const [
      totalLicenses,
      activeLicenses,
      suspendedLicenses,
      revokedLicenses,
      pendingLicenses,
      expiredLicenses,
      expiringSoonLicenses,
      totalClients,
      totalProducts,
      onlineServers,
      recentActivations,
      recentSecurityEvents,
    ] = await Promise.all([
      prisma.license.count(),
      prisma.license.count({
        where: {
          status: 'ACTIVE',
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      prisma.license.count({ where: { status: 'SUSPENDED' } }),
      prisma.license.count({ where: { status: 'REVOKED' } }),
      prisma.license.count({ where: { status: 'PENDING' } }),
      prisma.license.count({
        where: {
          OR: [{ status: 'EXPIRED' }, { status: 'ACTIVE', expiresAt: { lte: now } }],
        },
      }),
      prisma.license.count({
        where: {
          status: 'ACTIVE',
          expiresAt: { gt: now, lte: soonThreshold },
        },
      }),
      prisma.client.count(),
      prisma.product.count(),
      prisma.activation.count({ where: { status: 'ONLINE' } }),
      prisma.activation.findMany({
        take: 8,
        orderBy: { lastHeartbeatAt: 'desc' },
        include: {
          product: { select: { name: true, slug: true } },
          license: {
            select: {
              id: true,
              keyMasked: true,
              type: true,
              status: true,
              client: { select: { id: true, name: true } },
            },
          },
        },
      }),
      prisma.securityEvent.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // Build 14-day chart series from real AuditLog + SecurityEvent records
    const days = 14;
    const startWindow = new Date();
    startWindow.setHours(0, 0, 0, 0);
    startWindow.setDate(startWindow.getDate() - (days - 1));

    const [activationLogs, blockEvents] = await Promise.all([
      prisma.auditLog.findMany({
        where: {
          category: 'ACTIVATION',
          createdAt: { gte: startWindow },
        },
        select: { createdAt: true },
      }),
      prisma.securityEvent.findMany({
        where: {
          createdAt: { gte: startWindow },
        },
        select: { createdAt: true, severity: true },
      }),
    ]);

    const chartSeries: Array<{
      date: string;
      label: string;
      activations: number;
      blocks: number;
    }> = [];

    for (let i = 0; i < days; i++) {
      const d = new Date(startWindow);
      d.setDate(startWindow.getDate() + i);
      const isoDay = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      chartSeries.push({ date: isoDay, label, activations: 0, blocks: 0 });
    }

    const byDate = new Map(chartSeries.map((c) => [c.date, c]));
    for (const log of activationLogs) {
      const key = log.createdAt.toISOString().slice(0, 10);
      const entry = byDate.get(key);
      if (entry) entry.activations += 1;
    }
    for (const ev of blockEvents) {
      const key = ev.createdAt.toISOString().slice(0, 10);
      const entry = byDate.get(key);
      if (entry) entry.blocks += 1;
    }

    res.json({
      ok: true,
      kpis: {
        totalLicenses,
        activeLicenses,
        suspendedLicenses,
        revokedLicenses,
        pendingLicenses,
        expiredLicenses,
        expiringSoonLicenses,
        totalClients,
        totalProducts,
        onlineServers,
      },
      recentActivations,
      recentSecurityEvents,
      chartSeries,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 2. LICENSES MANAGEMENT
// ============================================================================
adminRouter.get('/licenses', async (req, res, next) => {
  try {
    const search = req.query.search ? String(req.query.search).trim() : '';
    const status = req.query.status ? String(req.query.status) : undefined;
    const productId = req.query.productId ? String(req.query.productId) : undefined;
    const clientId = req.query.clientId ? String(req.query.clientId) : undefined;
    const type = req.query.type ? String(req.query.type) : undefined;

    const now = new Date();
    const settings = await getSecuritySettings();
    const soonThreshold = new Date(now.getTime() + settings.expiringSoonDays * 86400 * 1000);

    const where: Record<string, unknown> = {};
    if (productId) where.productId = productId;
    if (clientId) where.clientId = clientId;
    if (type) where.type = type;

    if (status === 'EXPIRING_SOON') {
      where.status = 'ACTIVE';
      where.expiresAt = { gt: now, lte: soonThreshold };
    } else if (status === 'EXPIRED') {
      where.OR = [{ status: 'EXPIRED' }, { status: 'ACTIVE', expiresAt: { lte: now } }];
    } else if (status) {
      where.status = status;
    }

    if (search) {
      where.AND = [
        {
          OR: [
            { keyMasked: { contains: search, mode: 'insensitive' } },
            { keyPrefix: { contains: search, mode: 'insensitive' } },
            { keySuffix: { contains: search, mode: 'insensitive' } },
            { client: { name: { contains: search, mode: 'insensitive' } } },
            { client: { email: { contains: search, mode: 'insensitive' } } },
            { product: { name: { contains: search, mode: 'insensitive' } } },
            { product: { slug: { contains: search, mode: 'insensitive' } } },
            { authorizedIps: { some: { ipAddress: { contains: search } } } },
          ],
        },
      ];
    }

    const licenses = await prisma.license.findMany({
      where,
      include: {
        product: { select: { id: true, name: true, slug: true, currentVersion: true } },
        client: { select: { id: true, name: true, email: true, status: true } },
        authorizedIps: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
        _count: { select: { activations: true, history: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ ok: true, licenses });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/licenses/:id', async (req, res, next) => {
  try {
    const license = await prisma.license.findUnique({
      where: { id: param(req, 'id') },
      include: {
        product: true,
        client: true,
        authorizedIps: { orderBy: { createdAt: 'desc' } },
        activations: { orderBy: { lastHeartbeatAt: 'desc' } },
        history: {
          orderBy: { createdAt: 'desc' },
          include: { performedByAdmin: { select: { id: true, username: true, email: true } } },
        },
        securityEvents: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!license) {
      throw new AppError(404, 'NOT_FOUND', 'License not found');
    }
    res.json({ ok: true, license });
  } catch (err) {
    next(err);
  }
});

const createLicenseSchema = z.object({
  manualKey: z.string().optional(),
  productId: z.string().min(1),
  clientId: z.string().min(1),
  type: z.enum(['TRIAL', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'PERMANENT']),
  maxServers: z.coerce.number().int().min(1).max(100).default(1),
  expiresAt: z.string().datetime().nullable().optional(),
  authorizedIp: z.string().optional(),
  notes: z.string().max(1000).optional(),
});

adminRouter.post(
  '/licenses',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = createLicenseSchema.parse(req.body);

      if (body.authorizedIp && !isValidIpAddress(body.authorizedIp)) {
        throw new AppError(400, 'INVALID_IP', 'Invalid IP address format');
      }

      const [product, client] = await Promise.all([
        prisma.product.findUnique({ where: { id: body.productId } }),
        prisma.client.findUnique({ where: { id: body.clientId } }),
      ]);
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      if (!client) throw new AppError(404, 'CLIENT_NOT_FOUND', 'Client not found');

      const { license, rawKey } = await createLicenseRecord({
        manualKey: body.manualKey || undefined,
        productId: body.productId,
        clientId: body.clientId,
        type: body.type,
        maxServers: body.maxServers,
        expiresAt:
          body.expiresAt === null
            ? null
            : body.expiresAt
              ? new Date(body.expiresAt)
              : undefined,
        authorizedIp: body.authorizedIp || undefined,
        notes: body.notes,
        adminId: req.admin!.id,
        adminIp: getRealClientIp(req),
      });

      res.status(201).json({
        ok: true,
        license,
        rawKey, // Returned once at creation time so the seller can deliver it
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('SANTA-')) {
        next(new AppError(400, 'INVALID_KEY_FORMAT', err.message));
        return;
      }
      if (err instanceof Error && err.message.includes('already exists')) {
        next(new AppError(409, 'DUPLICATE_KEY', err.message));
        return;
      }
      next(err);
    }
  }
);

const updateLicenseSchema = z.object({
  productId: z.string().optional(),
  type: z.enum(['TRIAL', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'PERMANENT']).optional(),
  maxServers: z.coerce.number().int().min(1).max(100).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

adminRouter.patch(
  '/licenses/:id',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = updateLicenseSchema.parse(req.body);
      const current = await prisma.license.findUnique({ where: { id: param(req, 'id') } });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'License not found');

      const nextExpiresAt =
        body.type === 'PERMANENT'
          ? null
          : body.expiresAt !== undefined
            ? body.expiresAt
              ? new Date(body.expiresAt)
              : null
            : current.expiresAt;

      const updated = await prisma.license.update({
        where: { id: current.id },
        data: {
          productId: body.productId ?? current.productId,
          type: body.type ?? current.type,
          maxServers: body.maxServers ?? current.maxServers,
          expiresAt: nextExpiresAt,
          notes: body.notes !== undefined ? body.notes : current.notes,
        },
        include: { product: true, client: true, authorizedIps: { where: { isActive: true } } },
      });

      await recordLicenseHistory({
        licenseId: current.id,
        action: 'UPDATED',
        previousValue: {
          productId: current.productId,
          type: current.type,
          maxServers: current.maxServers,
          expiresAt: current.expiresAt,
        },
        newValue: {
          productId: updated.productId,
          type: updated.type,
          maxServers: updated.maxServers,
          expiresAt: updated.expiresAt,
        },
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });

      res.json({ ok: true, license: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/licenses/:id/suspend',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const { reason } = z.object({ reason: z.string().max(300).optional() }).parse(req.body ?? {});
      const current = await prisma.license.findUnique({ where: { id: param(req, 'id') } });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'License not found');

      const updated = await prisma.license.update({
        where: { id: current.id },
        data: { status: 'SUSPENDED' },
      });

      await prisma.temporaryToken.updateMany({
        where: { licenseId: current.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await recordLicenseHistory({
        licenseId: current.id,
        action: 'SUSPENDED',
        previousValue: { status: current.status },
        newValue: { status: 'SUSPENDED' },
        reason: reason ?? 'Suspended by administrator',
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });
      await recordAuditLog({
        category: 'LICENSE_MOD',
        action: 'LICENSE_SUSPENDED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'License',
        targetId: current.id,
        details: { reason },
      });

      res.json({ ok: true, license: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/licenses/:id/reactivate',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const current = await prisma.license.findUnique({ where: { id: param(req, 'id') } });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'License not found');
      if (current.status === 'REVOKED') {
        throw new AppError(400, 'CANNOT_REACTIVATE_REVOKED', 'Revoked licenses cannot be reactivated');
      }

      const updated = await prisma.license.update({
        where: { id: current.id },
        data: { status: 'ACTIVE' },
      });

      await recordLicenseHistory({
        licenseId: current.id,
        action: 'REACTIVATED',
        previousValue: { status: current.status },
        newValue: { status: 'ACTIVE' },
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });
      await recordAuditLog({
        category: 'LICENSE_MOD',
        action: 'LICENSE_REACTIVATED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'License',
        targetId: current.id,
      });

      res.json({ ok: true, license: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/licenses/:id/revoke',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const { reason } = z.object({ reason: z.string().max(300).optional() }).parse(req.body ?? {});
      const current = await prisma.license.findUnique({ where: { id: param(req, 'id') } });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'License not found');

      const updated = await prisma.license.update({
        where: { id: current.id },
        data: { status: 'REVOKED' },
      });

      await prisma.temporaryToken.updateMany({
        where: { licenseId: current.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await prisma.activation.updateMany({
        where: { licenseId: current.id, status: 'ONLINE' },
        data: { status: 'BLOCKED' },
      });

      await recordLicenseHistory({
        licenseId: current.id,
        action: 'REVOKED',
        previousValue: { status: current.status },
        newValue: { status: 'REVOKED' },
        reason: reason ?? 'Revoked by administrator',
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });
      await recordAuditLog({
        category: 'LICENSE_MOD',
        action: 'LICENSE_REVOKED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'License',
        targetId: current.id,
        details: { reason },
      });

      res.json({ ok: true, license: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/licenses/:id/renew',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          type: z.enum(['TRIAL', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'PERMANENT']).optional(),
          expiresAt: z.string().datetime().nullable().optional(),
        })
        .parse(req.body ?? {});

      const current = await prisma.license.findUnique({ where: { id: param(req, 'id') } });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'License not found');
      if (current.status === 'REVOKED') {
        throw new AppError(400, 'CANNOT_RENEW_REVOKED', 'Revoked licenses cannot be renewed');
      }

      const nextType = body.type ?? current.type;
      const base =
        current.expiresAt && current.expiresAt > new Date() ? current.expiresAt : new Date();
      const nextExpiry =
        body.expiresAt !== undefined
          ? body.expiresAt
            ? new Date(body.expiresAt)
            : null
          : nextType === 'PERMANENT'
            ? null
            : computeExpirationFromType(nextType, base);

      const updated = await prisma.license.update({
        where: { id: current.id },
        data: {
          type: nextType,
          expiresAt: nextExpiry,
          status: current.status === 'EXPIRED' ? 'ACTIVE' : current.status,
        },
      });

      await recordLicenseHistory({
        licenseId: current.id,
        action: 'RENEWED',
        previousValue: { expiresAt: current.expiresAt, type: current.type, status: current.status },
        newValue: { expiresAt: updated.expiresAt, type: updated.type, status: updated.status },
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });

      res.json({ ok: true, license: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/licenses/:id/ips',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          ipAddress: z.string().min(3),
          label: z.string().max(100).optional(),
          replaceExisting: z.boolean().default(false),
          reason: z.string().max(300).optional(),
        })
        .parse(req.body);

      if (!isValidIpAddress(body.ipAddress)) {
        throw new AppError(400, 'INVALID_IP', 'Invalid IPv4/IPv6 address');
      }

      const license = await prisma.license.findUnique({
        where: { id: param(req, 'id') },
        include: { authorizedIps: { where: { isActive: true } } },
      });
      if (!license) throw new AppError(404, 'NOT_FOUND', 'License not found');

      const previousIps = license.authorizedIps.map((i) => i.ipAddress);

      const result = await prisma.$transaction(async (tx) => {
        if (body.replaceExisting) {
          const now = new Date();
          await tx.authorizedIp.updateMany({
            where: { licenseId: license.id, isActive: true },
            data: { isActive: false, revokedAt: now },
          });
          await tx.activation.updateMany({
            where: { licenseId: license.id, status: 'ONLINE', ipAddress: { not: body.ipAddress } },
            data: { status: 'DEACTIVATED', deactivatedAt: now },
          });
          await tx.temporaryToken.updateMany({
            where: { licenseId: license.id, revokedAt: null, ipAddress: { not: body.ipAddress } },
            data: { revokedAt: now },
          });
        }

        const record = await tx.authorizedIp.upsert({
          where: {
            licenseId_ipAddress: { licenseId: license.id, ipAddress: body.ipAddress },
          },
          update: {
            isActive: true,
            revokedAt: null,
            label: body.label ?? undefined,
            isPrimary: body.replaceExisting || previousIps.length === 0,
            addedByAdminId: req.admin!.id,
          },
          create: {
            licenseId: license.id,
            ipAddress: body.ipAddress,
            label: body.label ?? 'Authorized MTA Server',
            isPrimary: body.replaceExisting || previousIps.length === 0,
            isActive: true,
            addedByAdminId: req.admin!.id,
          },
        });

        if (license.status === 'PENDING') {
          await tx.license.update({
            where: { id: license.id },
            data: { status: 'ACTIVE' },
          });
        }

        return record;
      });

      await recordLicenseHistory({
        licenseId: license.id,
        action: body.replaceExisting ? 'IP_CHANGED' : 'IP_ADDED',
        previousValue: { ips: previousIps },
        newValue: { ipAddress: body.ipAddress, replaceExisting: body.replaceExisting },
        reason: body.reason ?? null,
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });

      await recordAuditLog({
        category: 'IP_CHANGE',
        action: body.replaceExisting ? 'AUTHORIZED_IP_REPLACED' : 'AUTHORIZED_IP_ADDED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'License',
        targetId: license.id,
        details: { previousIps, newIp: body.ipAddress },
      });

      res.status(201).json({ ok: true, authorizedIp: result });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.delete(
  '/licenses/:id/ips/:ipId',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const ipRow = await prisma.authorizedIp.findUnique({ where: { id: param(req, 'ipId') } });
      if (!ipRow || ipRow.licenseId !== param(req, 'id')) {
        throw new AppError(404, 'NOT_FOUND', 'Authorized IP record not found');
      }

      const now = new Date();
      await prisma.$transaction([
        prisma.authorizedIp.update({
          where: { id: ipRow.id },
          data: { isActive: false, revokedAt: now },
        }),
        prisma.activation.updateMany({
          where: { licenseId: ipRow.licenseId, ipAddress: ipRow.ipAddress, status: 'ONLINE' },
          data: { status: 'DEACTIVATED', deactivatedAt: now },
        }),
        prisma.temporaryToken.updateMany({
          where: { licenseId: ipRow.licenseId, ipAddress: ipRow.ipAddress, revokedAt: null },
          data: { revokedAt: now },
        }),
      ]);

      await recordLicenseHistory({
        licenseId: param(req, 'id'),
        action: 'IP_REMOVED',
        previousValue: { ipAddress: ipRow.ipAddress },
        performedByAdminId: req.admin!.id,
        performedByIp: getRealClientIp(req),
      });
      await recordAuditLog({
        category: 'IP_CHANGE',
        action: 'AUTHORIZED_IP_REMOVED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'License',
        targetId: param(req, 'id'),
        details: { removedIp: ipRow.ipAddress },
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. PRODUCTS & INTEGRITY MANIFESTS
// ============================================================================
adminRouter.get('/products', async (_req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      include: {
        versions: { orderBy: { releasedAt: 'desc' }, take: 5 },
        manifests: { where: { isActive: true }, take: 1 },
        _count: { select: { licenses: true, activations: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, products });
  } catch (err) {
    next(err);
  }
});

const productSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_-]+$/, 'Slug must contain lowercase letters, numbers, - or _'),
  description: z.string().max(1000).optional(),
  currentVersion: z.string().min(1).max(32).default('1.0.0'),
  category: z.string().min(2).max(64).default('Script'),
  status: z.enum(['ACTIVE', 'INACTIVE', 'DEPRECATED']).default('ACTIVE'),
  compatibleResources: z.array(z.string()).default([]),
  priceCents: z.coerce.number().int().nonnegative().default(0),
});

adminRouter.post(
  '/products',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const body = productSchema.parse(req.body);
      const product = await prisma.product.create({
        data: {
          name: body.name,
          slug: body.slug,
          description: body.description ?? null,
          currentVersion: body.currentVersion,
          category: body.category,
          status: body.status,
          compatibleResources: body.compatibleResources,
          priceCents: body.priceCents,
          versions: {
            create: {
              version: body.currentVersion,
              changelog: 'Initial release',
              isLatest: true,
            },
          },
        },
        include: { versions: true, manifests: true },
      });

      await recordAuditLog({
        category: 'SETTINGS',
        action: 'PRODUCT_CREATED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'Product',
        targetId: product.id,
        details: { slug: product.slug, name: product.name },
      });

      res.status(201).json({ ok: true, product });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.patch(
  '/products/:id',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const body = productSchema.partial().parse(req.body);
      const updated = await prisma.product.update({
        where: { id: param(req, 'id') },
        data: body,
      });
      res.json({ ok: true, product: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get('/products/:id/manifests', async (req, res, next) => {
  try {
    const manifests = await prisma.integrityManifest.findMany({
      where: { productId: param(req, 'id') },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, manifests });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/products/:id/manifests',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          version: z.string().min(1).max(32),
          files: z.record(z.string(), z.string().regex(/^[a-fA-F0-9]{64}$/)),
          denyPolicy: z.enum(['STRICT', 'WARN_ONLY']).default('STRICT'),
        })
        .parse(req.body);

      const manifest = await createOrUpdateIntegrityManifest({
        productId: param(req, 'id'),
        version: body.version,
        files: body.files,
        denyPolicy: body.denyPolicy,
        adminId: req.admin!.id,
        ipAddress: getRealClientIp(req),
      });

      res.status(201).json({ ok: true, manifest });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 4. CLIENTS MANAGEMENT
// ============================================================================
adminRouter.get('/clients', async (req, res, next) => {
  try {
    const search = req.query.search ? String(req.query.search).trim() : '';
    const clients = await prisma.client.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { discordTag: { contains: search, mode: 'insensitive' } },
              { company: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      include: {
        _count: { select: { licenses: true, orders: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, clients });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/clients/:id', async (req, res, next) => {
  try {
    const client = await prisma.client.findUnique({
      where: { id: param(req, 'id') },
      include: {
        licenses: {
          include: {
            product: { select: { id: true, name: true, slug: true } },
            authorizedIps: { where: { isActive: true } },
            activations: { orderBy: { lastHeartbeatAt: 'desc' }, take: 5 },
          },
          orderBy: { createdAt: 'desc' },
        },
        orders: {
          include: { product: { select: { id: true, name: true, slug: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!client) throw new AppError(404, 'NOT_FOUND', 'Client not found');

    const licenseIds = client.licenses.map((l) => l.id);
    const activity = licenseIds.length
      ? await prisma.licenseHistory.findMany({
          where: { licenseId: { in: licenseIds } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        })
      : [];

    res.json({ ok: true, client, activity });
  } catch (err) {
    next(err);
  }
});

const clientSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  discordId: z.string().max(40).optional().nullable(),
  discordTag: z.string().max(64).optional().nullable(),
  company: z.string().max(120).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

adminRouter.post(
  '/clients',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = clientSchema.parse(req.body);
      const client = await prisma.client.create({
        data: {
          ...body,
          email: body.email.trim().toLowerCase(),
        },
      });
      await recordAuditLog({
        category: 'SETTINGS',
        action: 'CLIENT_CREATED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'Client',
        targetId: client.id,
        details: { email: client.email, name: client.name },
      });
      res.status(201).json({ ok: true, client });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.patch(
  '/clients/:id',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = clientSchema.partial().parse(req.body);
      const updated = await prisma.client.update({
        where: { id: param(req, 'id') },
        data: {
          ...body,
          email: body.email ? body.email.trim().toLowerCase() : undefined,
        },
      });
      res.json({ ok: true, client: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/clients/:id/suspend',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const updated = await prisma.client.update({
        where: { id: param(req, 'id') },
        data: { status: 'SUSPENDED' },
      });
      await recordAuditLog({
        category: 'LICENSE_MOD',
        action: 'CLIENT_SUSPENDED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'Client',
        targetId: updated.id,
      });
      res.json({ ok: true, client: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/clients/:id/reactivate',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const updated = await prisma.client.update({
        where: { id: param(req, 'id') },
        data: { status: 'ACTIVE' },
      });
      res.json({ ok: true, client: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 5. SERVERS & IP TRACKING
// ============================================================================
adminRouter.get('/servers', async (_req, res, next) => {
  try {
    const [activations, ipHistory] = await Promise.all([
      prisma.activation.findMany({
        include: {
          product: { select: { id: true, name: true, slug: true } },
          license: {
            select: {
              id: true,
              keyMasked: true,
              status: true,
              type: true,
              client: { select: { id: true, name: true, email: true } },
              authorizedIps: { where: { isActive: true } },
            },
          },
        },
        orderBy: { lastHeartbeatAt: 'desc' },
      }),
      prisma.licenseHistory.findMany({
        where: { action: { in: ['IP_ADDED', 'IP_CHANGED', 'IP_REMOVED'] } },
        include: {
          license: {
            select: {
              id: true,
              keyMasked: true,
              product: { select: { name: true, slug: true } },
              client: { select: { name: true } },
            },
          },
          performedByAdmin: { select: { username: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    res.json({ ok: true, servers: activations, ipHistory });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 6. SECURITY INCIDENTS
// ============================================================================
adminRouter.get('/security', async (req, res, next) => {
  try {
    const eventType = req.query.eventType ? String(req.query.eventType) : undefined;
    const severity = req.query.severity ? String(req.query.severity) : undefined;
    const resolvedParam = req.query.resolved;

    const where: Record<string, unknown> = {};
    if (eventType) where.eventType = eventType;
    if (severity) where.severity = severity;
    if (resolvedParam === 'true') where.resolved = true;
    if (resolvedParam === 'false') where.resolved = false;

    const [events, grouped] = await Promise.all([
      prisma.securityEvent.findMany({
        where,
        include: {
          license: { select: { id: true, keyMasked: true } },
          resolvedBy: { select: { id: true, username: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      prisma.securityEvent.groupBy({
        by: ['eventType'],
        _count: { _all: true },
      }),
    ]);

    res.json({
      ok: true,
      events,
      summary: grouped.map((g) => ({ eventType: g.eventType, count: g._count._all })),
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/security/:id/resolve',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const updated = await prisma.securityEvent.update({
        where: { id: param(req, 'id') },
        data: {
          resolved: true,
          resolvedById: req.admin!.id,
          resolvedAt: new Date(),
        },
      });
      res.json({ ok: true, event: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 7. AUDIT LOGS & LOGIN LOGS
// ============================================================================
adminRouter.get('/logs', async (req, res, next) => {
  try {
    const category = req.query.category ? String(req.query.category) : undefined;
    const search = req.query.search ? String(req.query.search).trim() : '';

    const where: Record<string, unknown> = {};
    if (category) where.category = category;
    if (search) {
      where.OR = [
        { action: { contains: search, mode: 'insensitive' } },
        { ipAddress: { contains: search } },
        { targetId: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [auditLogs, loginLogs] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
      prisma.adminLoginLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    res.json({ ok: true, auditLogs, loginLogs });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 8. SETTINGS, SIGNING KEYS & ADMIN USERS
// ============================================================================
adminRouter.get('/settings', async (_req, res, next) => {
  try {
    const [settings, signingKeys, adminUsers] = await Promise.all([
      getSecuritySettings(),
      getPublicVerificationKeys(),
      prisma.adminUser.findMany({
        select: {
          id: true,
          email: true,
          username: true,
          role: true,
          isActive: true,
          twoFactorEnabled: true,
          lastLoginAt: true,
          lastLoginIp: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    res.json({
      ok: true,
      settings,
      signingKeys,
      adminUsers,
      codexMarketConfigured: codexMarketAdapter.isConfigured(),
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch(
  '/settings',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const patchSchema = z.object({
        tokenTtlSeconds: z.coerce.number().int().min(60).max(86400).optional(),
        graceWindowHours: z.coerce.number().int().min(1).max(720).optional(),
        replayWindowSeconds: z.coerce.number().int().min(30).max(3600).optional(),
        strictIpBinding: z.boolean().optional(),
        autoBindPendingIp: z.boolean().optional(),
        defaultMaxServers: z.coerce.number().int().min(1).max(50).optional(),
        expiringSoonDays: z.coerce.number().int().min(1).max(90).optional(),
        allowedDomains: z.array(z.string()).optional(),
        apiBaseUrl: z.string().url().optional(),
        codexMarketEnabled: z.boolean().optional(),
      });

      const patch = patchSchema.parse(req.body);
      const updated = await updateSecuritySettings(patch, req.admin!.id);

      await recordAuditLog({
        category: 'SETTINGS',
        action: 'SETTINGS_UPDATED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        details: patch as Record<string, unknown>,
      });

      res.json({ ok: true, settings: updated });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/settings/rotate-key',
  requireRole('SUPER_ADMIN'),
  async (req, res, next) => {
    try {
      const key = await rotateSigningKey();
      await recordAuditLog({
        category: 'SETTINGS',
        action: 'SIGNING_KEY_ROTATED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'SigningKey',
        targetId: key.id,
      });

      res.json({
        ok: true,
        signingKey: {
          id: key.id,
          algorithm: key.algorithm,
          publicKeyHex: key.publicKeyHex,
          publicKeyPem: key.publicKeyPem,
          status: key.status,
          createdAt: key.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/users',
  requireRole('SUPER_ADMIN'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          email: z.string().email(),
          username: z.string().min(3).max(40),
          password: z.string().min(12),
          role: z.enum(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'AUDITOR']).default('OPERATOR'),
        })
        .parse(req.body);

      const user = await prisma.adminUser.create({
        data: {
          email: body.email.trim().toLowerCase(),
          username: body.username.trim(),
          passwordHash: await hashArgon2id(body.password),
          role: body.role,
        },
        select: {
          id: true,
          email: true,
          username: true,
          role: true,
          isActive: true,
          twoFactorEnabled: true,
          createdAt: true,
        },
      });

      await recordAuditLog({
        category: 'SETTINGS',
        action: 'ADMIN_USER_CREATED',
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        ipAddress: getRealClientIp(req),
        targetType: 'AdminUser',
        targetId: user.id,
        details: { email: user.email, role: user.role },
      });

      res.status(201).json({ ok: true, user });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.patch(
  '/users/:id',
  requireRole('SUPER_ADMIN'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          role: z.enum(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'AUDITOR']).optional(),
          isActive: z.boolean().optional(),
        })
        .parse(req.body);

      if (param(req, 'id') === req.admin!.id && body.isActive === false) {
        throw new AppError(400, 'CANNOT_DISABLE_SELF', 'You cannot disable your own account');
      }

      const user = await prisma.adminUser.update({
        where: { id: param(req, 'id') },
        data: body,
        select: {
          id: true,
          email: true,
          username: true,
          role: true,
          isActive: true,
          twoFactorEnabled: true,
        },
      });
      res.json({ ok: true, user });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 9. CODEX MARKET INTEGRATION ENDPOINTS
// ============================================================================
adminRouter.get('/codex-market/orders', async (_req, res, next) => {
  try {
    const orders = await listCodexOrders();
    res.json({
      ok: true,
      configured: codexMarketAdapter.isConfigured(),
      orders,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/codex-market/orders',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          externalOrderId: z.string().min(2),
          buyerEmail: z.string().email(),
          buyerName: z.string().min(2),
          productSlug: z.string().min(2),
          licenseType: z.enum(['TRIAL', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'PERMANENT']),
          amountCents: z.coerce.number().int().nonnegative().default(0),
          currency: z.string().length(3).default('USD'),
          authorizedIp: z.string().optional(),
        })
        .parse(req.body);

      const result = await provisionOrderAndLicense(body, req.admin!.id);
      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.patch(
  '/codex-market/orders/:id/status',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  async (req, res, next) => {
    try {
      const { status } = z
        .object({ status: z.enum(['PENDING', 'COMPLETED', 'REFUNDED', 'CANCELLED']) })
        .parse(req.body);
      const order = await updateCodexOrderStatus(param(req, 'id'), status, req.admin!.id);
      res.json({ ok: true, order });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 10. AUTOMATED MTA:SA RESOURCE PACKAGER & KEY INJECTOR
// ============================================================================
adminRouter.post(
  '/packager/protect',
  requireRole('SUPER_ADMIN', 'ADMIN', 'OPERATOR'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          productId: z.string().optional(),
          newProduct: z
            .object({
              name: z.string().min(2).max(120),
              slug: z.string().min(2).max(64),
              version: z.string().min(1).max(32).default('1.0.0'),
              category: z.string().max(64).optional(),
              description: z.string().max(1000).optional(),
            })
            .optional(),
          clientId: z.string().optional(),
          licenseType: z.enum(['TRIAL', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'PERMANENT']).default('MONTHLY'),
          maxServers: z.coerce.number().int().min(1).max(100).default(1),
          authorizedIp: z.string().optional(),
          manualKey: z.string().optional(),
          generateLicense: z.boolean().default(true),
          embedRuntime: z.boolean().default(true),
          obfuscate: z.boolean().default(true),
          registerManifest: z.boolean().default(true),
          autoGateServer: z.boolean().default(true),
          apiBaseUrl: z.string().url().optional(),
          files: z
            .array(
              z.object({
                path: z.string().min(1).max(260),
                content: z.string(),
              })
            )
            .min(1),
        })
        .parse(req.body);

      const result = await protectAndPackageResource({
        ...body,
        adminId: req.admin!.id,
        adminIp: getRealClientIp(req),
      });

      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof Error && (err.message.includes('meta.xml') || err.message.includes('Debes'))) {
        next(new AppError(400, 'PACKAGER_ERROR', err.message));
        return;
      }
      next(err);
    }
  }
);

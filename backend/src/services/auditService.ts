import type {
  ActorType,
  AuditCategory,
  LicenseAction,
  Prisma,
  SecurityEventType,
  SecuritySeverity,
} from '@prisma/client';
import { prisma } from '../db/prisma';

export async function recordAuditLog(params: {
  category: AuditCategory;
  action: string;
  actorType: ActorType;
  actorId?: string | null;
  ipAddress?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  details?: Record<string, unknown>;
}) {
  return prisma.auditLog.create({
    data: {
      category: params.category,
      action: params.action,
      actorType: params.actorType,
      actorId: params.actorId ?? null,
      ipAddress: params.ipAddress ?? null,
      targetType: params.targetType ?? null,
      targetId: params.targetId ?? null,
      details: (params.details ?? {}) as Prisma.InputJsonValue,
    },
  });
}

export async function recordSecurityEvent(params: {
  eventType: SecurityEventType;
  severity: SecuritySeverity;
  ipAddress: string;
  productSlug?: string | null;
  licenseId?: string | null;
  keyHint?: string | null;
  message: string;
  metadata?: Record<string, unknown>;
}) {
  return prisma.securityEvent.create({
    data: {
      eventType: params.eventType,
      severity: params.severity,
      ipAddress: params.ipAddress,
      productSlug: params.productSlug ?? null,
      licenseId: params.licenseId ?? null,
      keyHint: params.keyHint ?? null,
      message: params.message,
      metadata: (params.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}

export async function recordLicenseHistory(params: {
  licenseId: string;
  action: LicenseAction;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  reason?: string | null;
  performedByAdminId?: string | null;
  performedByIp?: string | null;
}) {
  return prisma.licenseHistory.create({
    data: {
      licenseId: params.licenseId,
      action: params.action,
      previousValue: (params.previousValue ?? undefined) as Prisma.InputJsonValue | undefined,
      newValue: (params.newValue ?? undefined) as Prisma.InputJsonValue | undefined,
      reason: params.reason ?? null,
      performedByAdminId: params.performedByAdminId ?? null,
      performedByIp: params.performedByIp ?? null,
    },
  });
}

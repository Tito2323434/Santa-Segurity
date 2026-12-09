import crypto from 'node:crypto';
import type { CodexOrderStatus, LicenseType, Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../db/prisma';
import { recordAuditLog, recordLicenseHistory } from '../../services/auditService';
import { createLicenseRecord } from '../../services/licenseService';
import { computeExpirationFromType } from '../../utils/licenseKey';
import type {
  CodexLicenseDeliveryPayload,
  CodexMarketAdapter,
  CodexOrderFilter,
  CodexPurchaseEvent,
} from './types';

/**
 * Default adapter for CODEX MARKET.
 * Uses environment credentials only if explicitly configured; never fabricates external endpoints.
 */
export const codexMarketAdapter: CodexMarketAdapter = {
  isConfigured(): boolean {
    return Boolean(env.CODEX_MARKET_WEBHOOK_SECRET || (env.CODEX_MARKET_API_URL && env.CODEX_MARKET_API_KEY));
  },

  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    if (!env.CODEX_MARKET_WEBHOOK_SECRET) {
      return false;
    }
    if (!signatureHeader) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', env.CODEX_MARKET_WEBHOOK_SECRET)
      .update(rawBody, 'utf8')
      .digest('hex');

    const provided = signatureHeader.replace(/^sha256=/i, '').trim();
    if (expected.length !== provided.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
  },

  async deliverLicense(payload: CodexLicenseDeliveryPayload) {
    if (!env.CODEX_MARKET_API_URL || !env.CODEX_MARKET_API_KEY) {
      return {
        delivered: false,
        detail: 'CODEX_MARKET_API_URL not configured; license stored locally for delivery.',
      };
    }

    // Standard outbound delivery hook when store endpoint is configured by the operator
    const res = await fetch(`${env.CODEX_MARKET_API_URL.replace(/\/$/, '')}/licenses/deliver`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.CODEX_MARKET_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

    return {
      delivered: res.ok,
      detail: res.ok ? 'Delivered to CODEX MARKET' : `CODEX MARKET responded with ${res.status}`,
    };
  },
};

/**
 * Provisions a client (if new), records a CodexOrder, and generates a bound license.
 */
export async function provisionOrderAndLicense(event: CodexPurchaseEvent, adminId?: string) {
  const existingOrder = await prisma.codexOrder.findUnique({
    where: { externalOrderId: event.externalOrderId },
    include: { license: true, client: true, product: true },
  });

  if (existingOrder) {
    return {
      order: existingOrder,
      license: existingOrder.license,
      rawKey: null,
      alreadyProvisioned: true,
    };
  }

  const product = await prisma.product.findUnique({ where: { slug: event.productSlug } });
  if (!product) {
    throw new Error(`Product not found for slug: ${event.productSlug}`);
  }

  // Upsert buyer as a Client
  const client = await prisma.client.upsert({
    where: { email: event.buyerEmail.toLowerCase() },
    update: {
      name: event.buyerName,
      codexCustomerId: event.codexCustomerId ?? undefined,
    },
    create: {
      name: event.buyerName,
      email: event.buyerEmail.toLowerCase(),
      codexCustomerId: event.codexCustomerId ?? null,
      status: 'ACTIVE',
    },
  });

  const order = await prisma.codexOrder.create({
    data: {
      externalOrderId: event.externalOrderId,
      clientId: client.id,
      productId: product.id,
      licenseType: event.licenseType,
      amountCents: event.amountCents,
      currency: event.currency,
      status: 'COMPLETED',
      buyerEmail: client.email,
      rawPayload: (event.rawPayload ?? {}) as Prisma.InputJsonValue,
      provisionedAt: new Date(),
    },
  });

  const { license, rawKey } = await createLicenseRecord({
    productId: product.id,
    clientId: client.id,
    type: event.licenseType,
    authorizedIp: event.authorizedIp,
    codexOrderId: order.id,
    notes: `Provisioned via CODEX MARKET order ${event.externalOrderId}`,
    adminId,
  });

  await recordAuditLog({
    category: 'CODEX_MARKET',
    action: 'ORDER_PROVISIONED',
    actorType: adminId ? 'ADMIN' : 'CODEX_WEBHOOK',
    actorId: adminId ?? null,
    targetType: 'CodexOrder',
    targetId: order.id,
    details: {
      externalOrderId: order.externalOrderId,
      productSlug: product.slug,
      clientEmail: client.email,
      licenseId: license.id,
    },
  });

  const deliveryPayload: CodexLicenseDeliveryPayload = {
    orderId: order.id,
    externalOrderId: order.externalOrderId,
    buyerEmail: client.email,
    productSlug: product.slug,
    productName: product.name,
    licenseKeyMasked: license.keyMasked,
    licenseKey: rawKey,
    licenseType: license.type,
    expiresAt: license.expiresAt ? license.expiresAt.toISOString() : null,
    provisionedAt: new Date().toISOString(),
  };

  const delivery = await codexMarketAdapter.deliverLicense?.(deliveryPayload);

  return {
    order,
    license,
    rawKey,
    delivery,
    alreadyProvisioned: false,
  };
}

export async function renewLicenseFromCodexOrder(params: {
  licenseId: string;
  licenseType: LicenseType;
  externalOrderId?: string;
  adminId?: string;
}) {
  const license = await prisma.license.findUnique({ where: { id: params.licenseId } });
  if (!license) {
    throw new Error('License not found');
  }

  const baseDate =
    license.expiresAt && license.expiresAt > new Date() ? license.expiresAt : new Date();
  const nextExpiry =
    params.licenseType === 'PERMANENT'
      ? null
      : computeExpirationFromType(params.licenseType, baseDate);

  const updated = await prisma.license.update({
    where: { id: license.id },
    data: {
      type: params.licenseType,
      expiresAt: nextExpiry,
      status: license.status === 'EXPIRED' ? 'ACTIVE' : license.status,
    },
    include: { product: true, client: true, authorizedIps: true },
  });

  await recordLicenseHistory({
    licenseId: license.id,
    action: 'RENEWED',
    previousValue: { expiresAt: license.expiresAt, status: license.status, type: license.type },
    newValue: { expiresAt: updated.expiresAt, status: updated.status, type: updated.type },
    reason: params.externalOrderId
      ? `Renewed via CODEX MARKET order ${params.externalOrderId}`
      : 'Manual / store renewal',
    performedByAdminId: params.adminId ?? null,
  });

  return updated;
}

export async function listCodexOrders(filter: CodexOrderFilter = {}) {
  return prisma.codexOrder.findMany({
    where: {
      status: filter.status,
      clientId: filter.clientId,
      productId: filter.productId,
    },
    include: {
      client: { select: { id: true, name: true, email: true } },
      product: { select: { id: true, name: true, slug: true } },
      license: { select: { id: true, keyMasked: true, status: true, type: true, expiresAt: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function updateCodexOrderStatus(orderId: string, status: CodexOrderStatus, adminId?: string) {
  const order = await prisma.codexOrder.update({
    where: { id: orderId },
    data: { status },
    include: { license: true },
  });

  // If refunded/cancelled and a license was provisioned, suspend it automatically
  if ((status === 'REFUNDED' || status === 'CANCELLED') && order.license) {
    await prisma.license.update({
      where: { id: order.license.id },
      data: { status: 'SUSPENDED' },
    });
    await recordLicenseHistory({
      licenseId: order.license.id,
      action: 'SUSPENDED',
      previousValue: { status: order.license.status },
      newValue: { status: 'SUSPENDED' },
      reason: `CODEX MARKET order marked ${status}`,
      performedByAdminId: adminId ?? null,
    });
  }

  return order;
}

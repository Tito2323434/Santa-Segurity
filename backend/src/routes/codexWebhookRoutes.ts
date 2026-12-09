import { Router } from 'express';
import { z } from 'zod';
import {
  codexMarketAdapter,
  provisionOrderAndLicense,
  updateCodexOrderStatus,
} from '../integrations/codex-market/codexMarketService';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errorHandler';

export const codexWebhookRouter = Router();

const webhookSchema = z.object({
  event: z.enum(['order.completed', 'order.refunded', 'order.cancelled']),
  externalOrderId: z.string().min(2),
  buyerEmail: z.string().email().optional(),
  buyerName: z.string().min(1).optional(),
  codexCustomerId: z.string().optional(),
  productSlug: z.string().min(2).optional(),
  licenseType: z.enum(['TRIAL', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'PERMANENT']).default('MONTHLY'),
  amountCents: z.number().int().nonnegative().default(0),
  currency: z.string().length(3).default('USD'),
  authorizedIp: z.string().optional(),
});

codexWebhookRouter.post('/integrations/codex-market/webhook', async (req, res, next) => {
  try {
    if (!codexMarketAdapter.isConfigured()) {
      throw new AppError(503, 'CODEX_NOT_CONFIGURED', 'CODEX MARKET webhook secret is not configured');
    }

    const rawBody = JSON.stringify(req.body);
    const sig = req.headers['x-codex-signature'] as string | undefined;
    if (!codexMarketAdapter.verifyWebhookSignature(rawBody, sig)) {
      throw new AppError(401, 'INVALID_SIGNATURE', 'Invalid CODEX MARKET webhook signature');
    }

    const payload = webhookSchema.parse(req.body);

    if (payload.event === 'order.completed') {
      if (!payload.buyerEmail || !payload.buyerName || !payload.productSlug) {
        throw new AppError(400, 'MISSING_FIELDS', 'buyerEmail, buyerName and productSlug are required');
      }
      const result = await provisionOrderAndLicense({
        externalOrderId: payload.externalOrderId,
        buyerEmail: payload.buyerEmail,
        buyerName: payload.buyerName,
        codexCustomerId: payload.codexCustomerId,
        productSlug: payload.productSlug,
        licenseType: payload.licenseType,
        amountCents: payload.amountCents,
        currency: payload.currency,
        authorizedIp: payload.authorizedIp,
        rawPayload: req.body as Record<string, unknown>,
      });

      res.status(201).json({
        ok: true,
        alreadyProvisioned: result.alreadyProvisioned,
        orderId: result.order.id,
        licenseId: result.license?.id ?? null,
        keyMasked: result.license?.keyMasked ?? null,
      });
      return;
    }

    const order = await prisma.codexOrder.findUnique({
      where: { externalOrderId: payload.externalOrderId },
    });
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    const nextStatus = payload.event === 'order.refunded' ? 'REFUNDED' : 'CANCELLED';
    const updated = await updateCodexOrderStatus(order.id, nextStatus);
    res.json({ ok: true, orderId: updated.id, status: updated.status });
  } catch (err) {
    next(err);
  }
});

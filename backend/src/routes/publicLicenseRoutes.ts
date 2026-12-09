import { Router } from 'express';
import { z } from 'zod';
import { getPublicVerificationKeys } from '../crypto/ed25519';
import { publicLicenseLimiter } from '../middleware/rateLimiter';
import { recordAuditLog, recordSecurityEvent } from '../services/auditService';
import { verifyIntegrityCheck } from '../services/integrityService';
import {
  deactivateLicenseSession,
  getLicensePublicStatus,
  verifyAndAuthorizeLicense,
} from '../services/licenseService';
import { getRealClientIp } from '../utils/ip';

export const publicLicenseRouter = Router();

publicLicenseRouter.use(publicLicenseLimiter);

const licensePayloadSchema = z.object({
  licenseKey: z.string().min(6).max(64),
  product: z.string().min(2).max(64),
  nonce: z.string().min(8).max(128).optional(),
  timestamp: z.coerce.number().int().optional(),
  serverName: z.string().max(128).optional(),
  serverPort: z.coerce.number().int().min(1).max(65535).optional(),
  resourceVersion: z.string().max(32).optional(),
  mtaVersion: z.string().max(32).optional(),
});

publicLicenseRouter.post('/license/activate', async (req, res, next) => {
  try {
    const body = licensePayloadSchema.parse(req.body);
    const clientIp = getRealClientIp(req);
    const result = await verifyAndAuthorizeLicense(
      {
        licenseKey: body.licenseKey,
        productSlug: body.product,
        clientIp,
        nonce: body.nonce,
        timestamp: body.timestamp,
        serverName: body.serverName,
        serverPort: body.serverPort,
        resourceVersion: body.resourceVersion,
        mtaVersion: body.mtaVersion,
      },
      'ACTIVATE'
    );
    res.status(result.authorized ? 200 : 403).json({
      ok: result.authorized,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

publicLicenseRouter.post('/license/validate', async (req, res, next) => {
  try {
    const body = licensePayloadSchema.parse(req.body);
    const clientIp = getRealClientIp(req);
    const result = await verifyAndAuthorizeLicense(
      {
        licenseKey: body.licenseKey,
        productSlug: body.product,
        clientIp,
        nonce: body.nonce,
        timestamp: body.timestamp,
        serverName: body.serverName,
        serverPort: body.serverPort,
        resourceVersion: body.resourceVersion,
        mtaVersion: body.mtaVersion,
      },
      'VALIDATE'
    );
    res.status(result.authorized ? 200 : 403).json({
      ok: result.authorized,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

publicLicenseRouter.post('/license/heartbeat', async (req, res, next) => {
  try {
    const body = licensePayloadSchema.parse(req.body);
    const clientIp = getRealClientIp(req);
    const result = await verifyAndAuthorizeLicense(
      {
        licenseKey: body.licenseKey,
        productSlug: body.product,
        clientIp,
        nonce: body.nonce,
        timestamp: body.timestamp,
        serverName: body.serverName,
        serverPort: body.serverPort,
        resourceVersion: body.resourceVersion,
        mtaVersion: body.mtaVersion,
      },
      'HEARTBEAT'
    );
    res.status(result.authorized ? 200 : 403).json({
      ok: result.authorized,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

const deactivateSchema = z.object({
  licenseKey: z.string().min(6).max(64),
  product: z.string().min(2).max(64),
});

publicLicenseRouter.post('/license/deactivate', async (req, res, next) => {
  try {
    const body = deactivateSchema.parse(req.body);
    const clientIp = getRealClientIp(req);
    const result = await deactivateLicenseSession({
      licenseKey: body.licenseKey,
      productSlug: body.product,
      clientIp,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    next(err);
  }
});

publicLicenseRouter.get('/license/status', async (req, res, next) => {
  try {
    const licenseKey = String(req.query.licenseKey || req.headers['x-santa-license'] || '');
    const productSlug = req.query.product ? String(req.query.product) : undefined;
    if (!licenseKey) {
      res.status(400).json({ ok: false, error: 'MISSING_KEY', message: 'licenseKey is required' });
      return;
    }
    const clientIp = getRealClientIp(req);
    const status = await getLicensePublicStatus({
      licenseKey,
      productSlug,
      clientIp,
    });
    res.json({ ok: status.found, ...status });
  } catch (err) {
    next(err);
  }
});

const integritySchema = z.object({
  product: z.string().min(2).max(64),
  version: z.string().min(1).max(32),
  files: z.record(z.string(), z.string().regex(/^[a-fA-F0-9]{64}$/)),
});

publicLicenseRouter.post('/integrity/check', async (req, res, next) => {
  try {
    const body = integritySchema.parse(req.body);
    const clientIp = getRealClientIp(req);
    const result = await verifyIntegrityCheck({
      productSlug: body.product,
      version: body.version,
      reportedFiles: body.files,
      clientIp,
    });
    res.status(result.deny ? 403 : 200).json({
      ok: !result.deny,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

const securityReportSchema = z.object({
  product: z.string().min(2).max(64),
  eventType: z
    .enum([
      'TAMPER_DETECTED',
      'SUSPICIOUS_EVENT',
      'REJECTED_CHECK',
      'AUTH_ERROR',
    ])
    .default('SUSPICIOUS_EVENT'),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  message: z.string().min(3).max(500),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

publicLicenseRouter.post('/security/report', async (req, res, next) => {
  try {
    const body = securityReportSchema.parse(req.body);
    const clientIp = getRealClientIp(req);

    const created = await recordSecurityEvent({
      eventType: body.eventType,
      severity: body.severity,
      ipAddress: clientIp,
      productSlug: body.product,
      message: body.message,
      metadata: body.metadata,
    });

    await recordAuditLog({
      category: 'INTEGRITY_ALERT',
      action: 'CLIENT_SECURITY_REPORT',
      actorType: 'MTA_SERVER',
      ipAddress: clientIp,
      targetType: 'SecurityEvent',
      targetId: created.id,
      details: { product: body.product, eventType: body.eventType },
    });

    res.status(201).json({ ok: true, id: created.id });
  } catch (err) {
    next(err);
  }
});

publicLicenseRouter.get('/license/public-keys', async (_req, res, next) => {
  try {
    const keys = await getPublicVerificationKeys();
    res.json({ ok: true, keys });
  } catch (err) {
    next(err);
  }
});

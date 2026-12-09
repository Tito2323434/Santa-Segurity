import crypto from 'node:crypto';
import type { LicenseStatus, LicenseType } from '@prisma/client';
import { verifyArgon2id, hashArgon2id } from '../crypto/argon2';
import { signPayloadWithActiveKey } from '../crypto/ed25519';
import { computeLicenseHmac } from '../crypto/hmac';
import { prisma } from '../db/prisma';
import {
  computeExpirationFromType,
  extractKeyMetadata,
  generateSantaKey,
  isValidSantaKeyFormat,
  normalizeSantaKey,
} from '../utils/licenseKey';
import { recordAuditLog, recordLicenseHistory, recordSecurityEvent } from './auditService';
import { getSecuritySettings } from './settingsService';

export interface LicenseCheckInput {
  licenseKey: string;
  productSlug: string;
  clientIp: string;
  nonce?: string;
  timestamp?: number;
  serverName?: string;
  serverPort?: number;
  resourceVersion?: string;
  mtaVersion?: string;
}

export interface LicenseAuthResult {
  authorized: boolean;
  code: string;
  message: string;
  revokeCache: boolean;
  token?: {
    kid: string;
    payloadB64: string;
    signatureHex: string;
    compact: string;
  };
  claims?: Record<string, unknown>;
}

/**
 * Validates anti-replay nonce + timestamp window.
 */
export async function checkAndConsumeReplayNonce(
  nonce: string | undefined,
  timestamp: number | undefined,
  clientIp: string,
  productSlug: string
): Promise<{ ok: boolean; reason?: string }> {
  const settings = await getSecuritySettings();
  const nowSec = Math.floor(Date.now() / 1000);

  if (!nonce || typeof nonce !== 'string' || nonce.length < 8 || nonce.length > 128) {
    return { ok: false, reason: 'MISSING_OR_INVALID_NONCE' };
  }

  if (typeof timestamp !== 'number' || Math.abs(nowSec - timestamp) > settings.replayWindowSeconds) {
    await recordSecurityEvent({
      eventType: 'REPLAY_ATTEMPT',
      severity: 'MEDIUM',
      ipAddress: clientIp,
      productSlug,
      message: 'Request timestamp outside allowed replay window',
      metadata: { timestamp, serverTime: nowSec, window: settings.replayWindowSeconds },
    });
    return { ok: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' };
  }

  const existing = await prisma.usedNonce.findUnique({ where: { nonce } });
  if (existing) {
    await recordSecurityEvent({
      eventType: 'REPLAY_ATTEMPT',
      severity: 'HIGH',
      ipAddress: clientIp,
      productSlug,
      message: 'Duplicate request nonce detected (possible replay attack)',
      metadata: { nonce },
    });
    return { ok: false, reason: 'NONCE_ALREADY_USED' };
  }

  const expiresAt = new Date((nowSec + settings.replayWindowSeconds + 60) * 1000);
  await prisma.usedNonce.create({
    data: { nonce, expiresAt },
  });

  // Probabilistic cleanup of expired nonces
  if (Math.random() < 0.05) {
    await prisma.usedNonce.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  }

  return { ok: true };
}

async function buildSignedDenial(params: {
  code: string;
  message: string;
  productSlug: string;
  clientIp: string;
  nonce?: string;
  revokeCache: boolean;
}): Promise<LicenseAuthResult> {
  const nowSec = Math.floor(Date.now() / 1000);
  const claims = {
    authorized: false,
    code: params.code,
    product: params.productSlug,
    ip: params.clientIp,
    nonce: params.nonce ?? null,
    iat: nowSec,
    revokeCache: params.revokeCache,
  };
  const envelope = await signPayloadWithActiveKey(claims);

  return {
    authorized: false,
    code: params.code,
    message: params.message,
    revokeCache: params.revokeCache,
    token: {
      kid: envelope.kid,
      payloadB64: envelope.payloadB64,
      signatureHex: envelope.signatureHex,
      compact: envelope.token,
    },
    claims,
  };
}

/**
 * Core license verification & activation flow used by /activate, /validate, and /heartbeat.
 */
export async function verifyAndAuthorizeLicense(
  input: LicenseCheckInput,
  mode: 'ACTIVATE' | 'VALIDATE' | 'HEARTBEAT'
): Promise<LicenseAuthResult> {
  const settings = await getSecuritySettings();
  const normalizedKey = normalizeSantaKey(input.licenseKey);

  if (!isValidSantaKeyFormat(normalizedKey)) {
    await recordSecurityEvent({
      eventType: 'INVALID_KEY',
      severity: 'LOW',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      message: 'Malformed license key format presented',
    });
    await recordAuditLog({
      category: 'BLOCK',
      action: `${mode}_REJECTED_MALFORMED_KEY`,
      actorType: 'MTA_SERVER',
      ipAddress: input.clientIp,
      details: { productSlug: input.productSlug },
    });
    return buildSignedDenial({
      code: 'INVALID_KEY',
      message: 'License key is invalid',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  if (input.nonce !== undefined || input.timestamp !== undefined) {
    const replay = await checkAndConsumeReplayNonce(
      input.nonce,
      input.timestamp,
      input.clientIp,
      input.productSlug
    );
    if (!replay.ok) {
      return buildSignedDenial({
        code: replay.reason ?? 'REPLAY_ATTEMPT',
        message: 'Request freshness verification failed',
        productSlug: input.productSlug,
        clientIp: input.clientIp,
        nonce: input.nonce,
        revokeCache: false,
      });
    }
  }

  const keyHmac = computeLicenseHmac(normalizedKey);
  const license = await prisma.license.findUnique({
    where: { keyHmac },
    include: {
      product: true,
      client: true,
      authorizedIps: { where: { isActive: true } },
    },
  });

  if (!license || !(await verifyArgon2id(normalizedKey, license.keyHash))) {
    await recordSecurityEvent({
      eventType: 'INVALID_KEY',
      severity: 'MEDIUM',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      keyHint: extractKeyMetadata(normalizedKey).keyMasked,
      message: 'Unknown or invalid license key attempt',
    });
    await recordAuditLog({
      category: 'BLOCK',
      action: `${mode}_INVALID_KEY`,
      actorType: 'MTA_SERVER',
      ipAddress: input.clientIp,
      details: { productSlug: input.productSlug },
    });
    return buildSignedDenial({
      code: 'INVALID_KEY',
      message: 'License key not recognized',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  // Product check
  if (license.product.slug !== input.productSlug) {
    await recordSecurityEvent({
      eventType: 'PRODUCT_MISMATCH',
      severity: 'HIGH',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: `License for ${license.product.slug} used on product ${input.productSlug}`,
    });
    return buildSignedDenial({
      code: 'PRODUCT_MISMATCH',
      message: 'License is not valid for this product',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  if (license.product.status === 'INACTIVE') {
    return buildSignedDenial({
      code: 'PRODUCT_DISABLED',
      message: 'Product is currently disabled',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  // Client check
  if (license.client.status === 'SUSPENDED') {
    await recordSecurityEvent({
      eventType: 'SUSPENDED_LICENSE',
      severity: 'MEDIUM',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: 'Client account is suspended',
    });
    return buildSignedDenial({
      code: 'CLIENT_SUSPENDED',
      message: 'Client account is suspended',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  // License status checks
  if (license.status === 'REVOKED') {
    await recordSecurityEvent({
      eventType: 'REVOKED_LICENSE',
      severity: 'HIGH',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: 'Attempted use of a revoked license',
    });
    return buildSignedDenial({
      code: 'REVOKED',
      message: 'This license has been revoked',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  if (license.status === 'SUSPENDED') {
    await recordSecurityEvent({
      eventType: 'SUSPENDED_LICENSE',
      severity: 'MEDIUM',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: 'Attempted use of a suspended license',
    });
    return buildSignedDenial({
      code: 'SUSPENDED',
      message: 'This license is currently suspended',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  const now = new Date();
  if (license.status === 'EXPIRED' || (license.expiresAt && license.expiresAt <= now)) {
    if (license.status !== 'EXPIRED') {
      await prisma.license.update({
        where: { id: license.id },
        data: { status: 'EXPIRED' },
      });
      await recordLicenseHistory({
        licenseId: license.id,
        action: 'UPDATED',
        previousValue: { status: license.status },
        newValue: { status: 'EXPIRED' },
        reason: 'Automatic expiration check',
      });
    }
    await recordSecurityEvent({
      eventType: 'EXPIRED_LICENSE',
      severity: 'LOW',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: 'Attempted use of an expired license',
    });
    return buildSignedDenial({
      code: 'EXPIRED',
      message: 'This license has expired',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  // IP binding check
  let isIpAuthorized = license.authorizedIps.some((ip) => ip.ipAddress === input.clientIp);

  if (!isIpAuthorized) {
    const canAutoBindFirst =
      license.authorizedIps.length === 0 &&
      (license.status === 'PENDING' || settings.autoBindPendingIp);
    const canAutoBindSlot =
      !settings.strictIpBinding && license.authorizedIps.length < license.maxServers;

    if (canAutoBindFirst || canAutoBindSlot) {
      await prisma.$transaction(async (tx) => {
        await tx.authorizedIp.upsert({
          where: {
            licenseId_ipAddress: {
              licenseId: license.id,
              ipAddress: input.clientIp,
            },
          },
          update: { isActive: true, revokedAt: null },
          create: {
            licenseId: license.id,
            ipAddress: input.clientIp,
            label: input.serverName ?? 'Auto-bound MTA Server',
            isPrimary: license.authorizedIps.length === 0,
            isActive: true,
          },
        });

        if (license.status === 'PENDING') {
          await tx.license.update({
            where: { id: license.id },
            data: { status: 'ACTIVE' },
          });
        }
      });

      await recordLicenseHistory({
        licenseId: license.id,
        action: 'IP_ADDED',
        newValue: { ipAddress: input.clientIp, autoBound: true },
        reason: 'First server activation auto-bound origin IP',
        performedByIp: input.clientIp,
      });

      isIpAuthorized = true;
    }
  }

  if (!isIpAuthorized) {
    await recordSecurityEvent({
      eventType: 'UNAUTHORIZED_IP',
      severity: 'HIGH',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: `Unauthorized server IP ${input.clientIp} attempted to use license ${license.keyMasked}`,
      metadata: {
        authorizedIps: license.authorizedIps.map((i) => i.ipAddress),
      },
    });
    await recordAuditLog({
      category: 'BLOCK',
      action: `${mode}_UNAUTHORIZED_IP`,
      actorType: 'MTA_SERVER',
      ipAddress: input.clientIp,
      targetType: 'License',
      targetId: license.id,
      details: { productSlug: input.productSlug },
    });
    return buildSignedDenial({
      code: 'UNAUTHORIZED_IP',
      message: 'Origin server IP is not authorized for this license',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: true,
    });
  }

  // Max servers concurrency check
  const activeServers = await prisma.activation.findMany({
    where: {
      licenseId: license.id,
      status: 'ONLINE',
      ipAddress: { not: input.clientIp },
    },
  });

  if (activeServers.length >= license.maxServers) {
    await recordSecurityEvent({
      eventType: 'MAX_SERVERS_EXCEEDED',
      severity: 'HIGH',
      ipAddress: input.clientIp,
      productSlug: input.productSlug,
      licenseId: license.id,
      keyHint: license.keyMasked,
      message: `Max concurrent servers (${license.maxServers}) exceeded`,
    });
    return buildSignedDenial({
      code: 'MAX_SERVERS_EXCEEDED',
      message: 'Maximum number of active servers reached for this license',
      productSlug: input.productSlug,
      clientIp: input.clientIp,
      nonce: input.nonce,
      revokeCache: false,
    });
  }

  // Issue signed Ed25519 temporary authorization token
  const nowSec = Math.floor(now.getTime() / 1000);
  const expSec = nowSec + settings.tokenTtlSeconds;
  const graceUntilSec = nowSec + settings.graceWindowHours * 3600;
  const jti = crypto.randomUUID();

  const claims: Record<string, unknown> = {
    authorized: true,
    jti,
    iss: 'santa-security',
    sub: license.keyMasked,
    licenseId: license.id,
    product: input.productSlug,
    ip: input.clientIp,
    type: license.type,
    status: 'ACTIVE',
    iat: nowSec,
    exp: expSec,
    graceUntil: graceUntilSec,
    licenseExpiresAt: license.expiresAt ? Math.floor(license.expiresAt.getTime() / 1000) : null,
    nonce: input.nonce ?? null,
  };

  const envelope = await signPayloadWithActiveKey(claims);

  await prisma.$transaction(async (tx) => {
    await tx.activation.upsert({
      where: {
        licenseId_ipAddress: {
          licenseId: license.id,
          ipAddress: input.clientIp,
        },
      },
      update: {
        status: 'ONLINE',
        lastHeartbeatAt: now,
        deactivatedAt: null,
        serverName: input.serverName ?? undefined,
        serverPort: input.serverPort ?? undefined,
        resourceVersion: input.resourceVersion ?? undefined,
        mtaVersion: input.mtaVersion ?? undefined,
        tokenJti: jti,
      },
      create: {
        licenseId: license.id,
        productId: license.productId,
        ipAddress: input.clientIp,
        serverName: input.serverName ?? null,
        serverPort: input.serverPort ?? null,
        resourceVersion: input.resourceVersion ?? null,
        mtaVersion: input.mtaVersion ?? null,
        status: 'ONLINE',
        tokenJti: jti,
      },
    });

    await tx.temporaryToken.create({
      data: {
        jti,
        licenseId: license.id,
        ipAddress: input.clientIp,
        productSlug: input.productSlug,
        signingKeyId: envelope.kid,
        nonce: input.nonce ?? jti,
        issuedAt: new Date(nowSec * 1000),
        expiresAt: new Date(expSec * 1000),
        graceUntil: new Date(graceUntilSec * 1000),
      },
    });
  });

  if (mode === 'ACTIVATE') {
    await recordLicenseHistory({
      licenseId: license.id,
      action: 'ACTIVATED',
      newValue: {
        ipAddress: input.clientIp,
        serverName: input.serverName ?? null,
        resourceVersion: input.resourceVersion ?? null,
      },
      performedByIp: input.clientIp,
    });
    await recordAuditLog({
      category: 'ACTIVATION',
      action: 'LICENSE_ACTIVATED',
      actorType: 'MTA_SERVER',
      ipAddress: input.clientIp,
      targetType: 'License',
      targetId: license.id,
      details: {
        productSlug: input.productSlug,
        keyMasked: license.keyMasked,
        serverName: input.serverName ?? null,
      },
    });
  }

  return {
    authorized: true,
    code: 'AUTHORIZED',
    message: 'License verified and authorized',
    revokeCache: false,
    token: {
      kid: envelope.kid,
      payloadB64: envelope.payloadB64,
      signatureHex: envelope.signatureHex,
      compact: envelope.token,
    },
    claims,
  };
}

/**
 * Deactivates an active server session cleanly (e.g. on MTA resource stop).
 */
export async function deactivateLicenseSession(params: {
  licenseKey: string;
  productSlug: string;
  clientIp: string;
}) {
  const normalizedKey = normalizeSantaKey(params.licenseKey);
  if (!isValidSantaKeyFormat(normalizedKey)) {
    return { ok: false, message: 'Invalid license key format' };
  }

  const keyHmac = computeLicenseHmac(normalizedKey);
  const license = await prisma.license.findUnique({
    where: { keyHmac },
    include: { product: true },
  });

  if (!license || !(await verifyArgon2id(normalizedKey, license.keyHash))) {
    return { ok: false, message: 'License not found' };
  }

  if (license.product.slug !== params.productSlug) {
    return { ok: false, message: 'Product mismatch' };
  }

  const now = new Date();
  await prisma.activation.updateMany({
    where: {
      licenseId: license.id,
      ipAddress: params.clientIp,
      status: 'ONLINE',
    },
    data: {
      status: 'DEACTIVATED',
      deactivatedAt: now,
    },
  });

  await prisma.temporaryToken.updateMany({
    where: {
      licenseId: license.id,
      ipAddress: params.clientIp,
      revokedAt: null,
    },
    data: { revokedAt: now },
  });

  await recordLicenseHistory({
    licenseId: license.id,
    action: 'DEACTIVATED',
    newValue: { ipAddress: params.clientIp },
    performedByIp: params.clientIp,
  });

  await recordAuditLog({
    category: 'DEACTIVATION',
    action: 'LICENSE_DEACTIVATED',
    actorType: 'MTA_SERVER',
    ipAddress: params.clientIp,
    targetType: 'License',
    targetId: license.id,
    details: { productSlug: params.productSlug, keyMasked: license.keyMasked },
  });

  return { ok: true, message: 'License session deactivated' };
}

/**
 * Queries non-sensitive license status for a key + product + origin IP.
 */
export async function getLicensePublicStatus(params: {
  licenseKey: string;
  productSlug?: string;
  clientIp: string;
}) {
  const normalizedKey = normalizeSantaKey(params.licenseKey);
  if (!isValidSantaKeyFormat(normalizedKey)) {
    return { found: false, status: 'INVALID' };
  }
  const keyHmac = computeLicenseHmac(normalizedKey);
  const license = await prisma.license.findUnique({
    where: { keyHmac },
    include: {
      product: { select: { slug: true, name: true, currentVersion: true } },
      authorizedIps: { where: { isActive: true }, select: { ipAddress: true } },
    },
  });

  if (!license || !(await verifyArgon2id(normalizedKey, license.keyHash))) {
    return { found: false, status: 'INVALID' };
  }

  if (params.productSlug && license.product.slug !== params.productSlug) {
    return { found: false, status: 'PRODUCT_MISMATCH' };
  }

  const now = new Date();
  const effectiveStatus: LicenseStatus =
    license.status === 'ACTIVE' && license.expiresAt && license.expiresAt <= now
      ? 'EXPIRED'
      : license.status;

  return {
    found: true,
    keyMasked: license.keyMasked,
    product: license.product,
    type: license.type,
    status: effectiveStatus,
    expiresAt: license.expiresAt,
    maxServers: license.maxServers,
    ipAuthorized: license.authorizedIps.some((ip) => ip.ipAddress === params.clientIp),
  };
}

/**
 * Creates a new license in the database and returns both the DB record and the raw plaintext key (shown once!).
 */
export async function createLicenseRecord(params: {
  manualKey?: string;
  productId: string;
  clientId: string;
  type: LicenseType;
  status?: LicenseStatus;
  maxServers?: number;
  expiresAt?: Date | null;
  authorizedIp?: string;
  notes?: string;
  codexOrderId?: string;
  adminId?: string;
  adminIp?: string;
}) {
  const rawKey = params.manualKey
    ? normalizeSantaKey(params.manualKey)
    : generateSantaKey();

  if (!isValidSantaKeyFormat(rawKey)) {
    throw new Error('License key must match format SANTA-XXXX-XXXX-XXXX');
  }

  const keyHmac = computeLicenseHmac(rawKey);
  const existing = await prisma.license.findUnique({ where: { keyHmac } });
  if (existing) {
    throw new Error('A license with this key already exists');
  }

  const keyHash = await hashArgon2id(rawKey);
  const meta = extractKeyMetadata(rawKey);
  const resolvedExpiry =
    params.type === 'PERMANENT'
      ? null
      : params.expiresAt !== undefined
        ? params.expiresAt
        : computeExpirationFromType(params.type);

  const initialStatus: LicenseStatus =
    params.status ?? (params.authorizedIp ? 'ACTIVE' : 'PENDING');

  const created = await prisma.$transaction(async (tx) => {
    const lic = await tx.license.create({
      data: {
        keyPrefix: meta.keyPrefix,
        keySuffix: meta.keySuffix,
        keyMasked: meta.keyMasked,
        keyHmac,
        keyHash,
        productId: params.productId,
        clientId: params.clientId,
        type: params.type,
        status: initialStatus,
        maxServers: params.maxServers ?? 1,
        expiresAt: resolvedExpiry,
        notes: params.notes ?? null,
        codexOrderId: params.codexOrderId ?? null,
      },
      include: {
        product: true,
        client: true,
        authorizedIps: true,
      },
    });

    if (params.authorizedIp) {
      await tx.authorizedIp.create({
        data: {
          licenseId: lic.id,
          ipAddress: params.authorizedIp,
          label: 'Initial Authorized IP',
          isPrimary: true,
          isActive: true,
          addedByAdminId: params.adminId ?? null,
        },
      });
    }

    return tx.license.findUniqueOrThrow({
      where: { id: lic.id },
      include: {
        product: true,
        client: true,
        authorizedIps: true,
      },
    });
  });

  await recordLicenseHistory({
    licenseId: created.id,
    action: 'CREATED',
    newValue: {
      keyMasked: created.keyMasked,
      type: created.type,
      status: created.status,
      authorizedIp: params.authorizedIp ?? null,
      expiresAt: created.expiresAt,
    },
    performedByAdminId: params.adminId ?? null,
    performedByIp: params.adminIp ?? null,
  });

  await recordAuditLog({
    category: 'LICENSE_MOD',
    action: 'LICENSE_CREATED',
    actorType: params.adminId ? 'ADMIN' : 'SYSTEM',
    actorId: params.adminId ?? null,
    ipAddress: params.adminIp ?? null,
    targetType: 'License',
    targetId: created.id,
    details: {
      keyMasked: created.keyMasked,
      productId: created.productId,
      clientId: created.clientId,
      type: created.type,
    },
  });

  return { license: created, rawKey };
}

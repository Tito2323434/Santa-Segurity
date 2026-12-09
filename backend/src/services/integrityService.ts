import type { DenyPolicy, Prisma } from '@prisma/client';
import { signCanonicalMessage } from '../crypto/ed25519';
import { hashSha256 } from '../crypto/hmac';
import { prisma } from '../db/prisma';
import { recordAuditLog, recordSecurityEvent } from './auditService';

export function buildCanonicalManifestString(
  productSlug: string,
  version: string,
  files: Record<string, string>
): string {
  const sortedEntries = Object.keys(files)
    .sort()
    .map((filePath) => `${filePath}:${files[filePath].toLowerCase()}`);
  return `${productSlug}@${version}\n${sortedEntries.join('\n')}`;
}

export async function createOrUpdateIntegrityManifest(params: {
  productId: string;
  version: string;
  files: Record<string, string>;
  denyPolicy: DenyPolicy;
  adminId?: string;
  ipAddress?: string;
}) {
  const product = await prisma.product.findUnique({ where: { id: params.productId } });
  if (!product) {
    throw new Error('Product not found');
  }

  const normalizedFiles: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.files)) {
    normalizedFiles[k] = v.trim().toLowerCase();
  }

  const canonical = buildCanonicalManifestString(product.slug, params.version, normalizedFiles);
  const manifestHash = hashSha256(canonical);
  const { kid, signatureHex } = await signCanonicalMessage(canonical);

  const manifest = await prisma.$transaction(async (tx) => {
    await tx.integrityManifest.updateMany({
      where: { productId: params.productId, isActive: true },
      data: { isActive: false },
    });

    await tx.productVersion.upsert({
      where: { productId_version: { productId: params.productId, version: params.version } },
      update: { isLatest: true },
      create: {
        productId: params.productId,
        version: params.version,
        isLatest: true,
      },
    });

    return tx.integrityManifest.upsert({
      where: { productId_version: { productId: params.productId, version: params.version } },
      update: {
        files: normalizedFiles as Prisma.InputJsonValue,
        manifestHash,
        signature: signatureHex,
        signingKeyId: kid,
        denyPolicy: params.denyPolicy,
        isActive: true,
      },
      create: {
        productId: params.productId,
        version: params.version,
        files: normalizedFiles as Prisma.InputJsonValue,
        manifestHash,
        signature: signatureHex,
        signingKeyId: kid,
        denyPolicy: params.denyPolicy,
        isActive: true,
      },
    });
  });

  await recordAuditLog({
    category: 'INTEGRITY_ALERT',
    action: 'MANIFEST_PUBLISHED',
    actorType: 'ADMIN',
    actorId: params.adminId ?? null,
    ipAddress: params.ipAddress ?? null,
    targetType: 'IntegrityManifest',
    targetId: manifest.id,
    details: { productSlug: product.slug, version: params.version, fileCount: Object.keys(normalizedFiles).length },
  });

  return manifest;
}

export async function verifyIntegrityCheck(params: {
  productSlug: string;
  version: string;
  reportedFiles: Record<string, string>;
  clientIp: string;
  licenseId?: string;
  keyHint?: string;
}) {
  const product = await prisma.product.findUnique({ where: { slug: params.productSlug } });
  if (!product) {
    return {
      verified: false,
      deny: true,
      reason: 'UNKNOWN_PRODUCT',
      mismatches: [],
    };
  }

  const manifest = await prisma.integrityManifest.findFirst({
    where: {
      productId: product.id,
      version: params.version,
    },
  });

  if (!manifest) {
    // Fall back to latest active manifest if version not explicitly registered
    const activeManifest = await prisma.integrityManifest.findFirst({
      where: { productId: product.id, isActive: true },
      orderBy: { createdAt: 'desc' },
    });

    if (!activeManifest) {
      return {
        verified: true,
        deny: false,
        reason: 'NO_MANIFEST_CONFIGURED',
        mismatches: [],
      };
    }

    await recordSecurityEvent({
      eventType: 'TAMPER_DETECTED',
      severity: 'HIGH',
      ipAddress: params.clientIp,
      productSlug: params.productSlug,
      licenseId: params.licenseId ?? null,
      keyHint: params.keyHint ?? null,
      message: `Unregistered resource version ${params.version} checked against product ${params.productSlug}`,
      metadata: { reportedVersion: params.version, expectedVersion: activeManifest.version },
    });

    return {
      verified: false,
      deny: activeManifest.denyPolicy === 'STRICT',
      reason: 'UNREGISTERED_VERSION',
      denyPolicy: activeManifest.denyPolicy,
      mismatches: [{ file: 'version', expected: activeManifest.version, actual: params.version }],
    };
  }

  const expectedFiles = manifest.files as Record<string, string>;
  const mismatches: Array<{ file: string; expected: string; actual: string | null }> = [];

  for (const [filePath, expectedHash] of Object.entries(expectedFiles)) {
    const actualHash = params.reportedFiles[filePath]?.trim().toLowerCase() ?? null;
    if (!actualHash || actualHash !== expectedHash.toLowerCase()) {
      mismatches.push({
        file: filePath,
        expected: expectedHash,
        actual: actualHash,
      });
    }
  }

  if (mismatches.length > 0) {
    await recordSecurityEvent({
      eventType: 'TAMPER_DETECTED',
      severity: 'CRITICAL',
      ipAddress: params.clientIp,
      productSlug: params.productSlug,
      licenseId: params.licenseId ?? null,
      keyHint: params.keyHint ?? null,
      message: `File integrity mismatch detected on ${params.productSlug}@${params.version}`,
      metadata: { mismatches },
    });

    await recordAuditLog({
      category: 'INTEGRITY_ALERT',
      action: 'INTEGRITY_CHECK_FAILED',
      actorType: 'MTA_SERVER',
      ipAddress: params.clientIp,
      targetType: 'Product',
      targetId: product.id,
      details: { version: params.version, mismatches },
    });

    return {
      verified: false,
      deny: manifest.denyPolicy === 'STRICT',
      reason: 'INTEGRITY_MISMATCH',
      denyPolicy: manifest.denyPolicy,
      mismatches,
    };
  }

  await recordAuditLog({
    category: 'API_QUERY',
    action: 'INTEGRITY_CHECK_PASSED',
    actorType: 'MTA_SERVER',
    ipAddress: params.clientIp,
    targetType: 'Product',
    targetId: product.id,
    details: { version: params.version },
  });

  return {
    verified: true,
    deny: false,
    reason: 'INTEGRITY_VERIFIED',
    manifestHash: manifest.manifestHash,
    signature: manifest.signature,
    signingKeyId: manifest.signingKeyId,
    mismatches: [],
  };
}

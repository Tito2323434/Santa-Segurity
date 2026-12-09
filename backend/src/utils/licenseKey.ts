import crypto from 'node:crypto';
import type { LicenseType } from '@prisma/client';

// Unambiguous uppercase alphanumeric alphabet (excludes 0/O, 1/I/L for readability)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomSegment(length = 4): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

/**
 * Generates a unique license key in SANTA-XXXX-XXXX-XXXX format.
 */
export function generateSantaKey(): string {
  return `SANTA-${randomSegment(4)}-${randomSegment(4)}-${randomSegment(4)}`;
}

/**
 * Normalizes and validates a SANTA license key format.
 */
export function normalizeSantaKey(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidSantaKeyFormat(key: string): boolean {
  return /^SANTA-[A-Z0-9]{4,8}-[A-Z0-9]{4,8}-[A-Z0-9]{4,8}$/.test(key);
}

export function extractKeyMetadata(normalizedKey: string): {
  keyPrefix: string;
  keySuffix: string;
  keyMasked: string;
} {
  const parts = normalizedKey.split('-');
  if (parts.length >= 4) {
    const keyPrefix = `${parts[0]}-${parts[1]}`;
    const keySuffix = parts[parts.length - 1];
    const maskedMiddle = parts
      .slice(2, -1)
      .map((seg) => '*'.repeat(seg.length))
      .join('-');
    return {
      keyPrefix,
      keySuffix,
      keyMasked: `${keyPrefix}-${maskedMiddle}-${keySuffix}`,
    };
  }
  return {
    keyPrefix: normalizedKey.slice(0, 10),
    keySuffix: normalizedKey.slice(-4),
    keyMasked: `${normalizedKey.slice(0, 10)}-****-${normalizedKey.slice(-4)}`,
  };
}

export function computeExpirationFromType(type: LicenseType, fromDate = new Date()): Date | null {
  const d = new Date(fromDate.getTime());
  switch (type) {
    case 'TRIAL':
      d.setDate(d.getDate() + 3);
      return d;
    case 'WEEKLY':
      d.setDate(d.getDate() + 7);
      return d;
    case 'MONTHLY':
      d.setMonth(d.getMonth() + 1);
      return d;
    case 'QUARTERLY':
      d.setMonth(d.getMonth() + 3);
      return d;
    case 'PERMANENT':
      return null;
  }
}

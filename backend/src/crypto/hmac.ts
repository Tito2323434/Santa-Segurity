import crypto from 'node:crypto';
import { env } from '../config/env';

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

/**
 * Computes a deterministic HMAC-SHA256 blind index for fast license key lookup
 * without storing plaintext keys in the database.
 */
export function computeLicenseHmac(normalizedKey: string): string {
  return crypto
    .createHmac('sha256', env.LICENSE_HMAC_SECRET)
    .update(normalizedKey, 'utf8')
    .digest('hex');
}

export function hashSha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Encrypts sensitive key material (e.g. Ed25519 private keys, TOTP secrets) at rest using AES-256-GCM.
 */
export function encryptAtRest(plaintext: string): string {
  const key = deriveAesKey(env.MASTER_ENCRYPTION_KEY);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptAtRest(ciphertext: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveAesKey(env.MASTER_ENCRYPTION_KEY);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

import crypto from 'node:crypto';
import { prisma } from '../db/prisma';
import { encryptAtRest, decryptAtRest } from './hmac';

export interface SignedTokenEnvelope {
  kid: string;
  payloadB64: string;
  signatureHex: string;
  token: string; // "<kid>.<payloadB64>.<signatureHex>"
}

function generateEd25519Keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const publicKeyDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  // Raw 32-byte Ed25519 public key is the last 32 bytes of SPKI DER
  const publicKeyHex = publicKeyDer.subarray(publicKeyDer.length - 32).toString('hex');
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  return { publicKeyPem, publicKeyHex, privateKeyPem };
}

/**
 * Ensures at least one ACTIVE Ed25519 signing key exists in the database.
 */
export async function ensureActiveSigningKey() {
  const active = await prisma.signingKey.findFirst({
    where: { status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
  });
  if (active) {
    return active;
  }

  const kid = `santa-ed25519-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const { publicKeyPem, publicKeyHex, privateKeyPem } = generateEd25519Keypair();

  return prisma.signingKey.create({
    data: {
      id: kid,
      algorithm: 'Ed25519',
      publicKeyPem,
      publicKeyHex,
      privateKeyEncrypted: encryptAtRest(privateKeyPem),
      status: 'ACTIVE',
    },
  });
}

/**
 * Rotates the active Ed25519 signing key.
 * Previous active keys move to VERIFY_ONLY so already-issued tokens remain verifiable until expiration.
 */
export async function rotateSigningKey() {
  const kid = `santa-ed25519-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const { publicKeyPem, publicKeyHex, privateKeyPem } = generateEd25519Keypair();

  return prisma.$transaction(async (tx) => {
    await tx.signingKey.updateMany({
      where: { status: 'ACTIVE' },
      data: { status: 'VERIFY_ONLY', rotatedAt: new Date() },
    });

    return tx.signingKey.create({
      data: {
        id: kid,
        algorithm: 'Ed25519',
        publicKeyPem,
        publicKeyHex,
        privateKeyEncrypted: encryptAtRest(privateKeyPem),
        status: 'ACTIVE',
      },
    });
  });
}

/**
 * Signs an authorization payload using the current active Ed25519 private key.
 * Signs the exact ASCII bytes of payloadB64 so Lua clients verify identically without JSON canonicalization drift.
 */
export async function signPayloadWithActiveKey(payload: Record<string, unknown>): Promise<SignedTokenEnvelope> {
  const keyRecord = await ensureActiveSigningKey();
  const privateKeyPem = decryptAtRest(keyRecord.privateKeyEncrypted);
  const privateKey = crypto.createPrivateKey(privateKeyPem);

  const payloadJson = JSON.stringify(payload);
  const payloadB64 = Buffer.from(payloadJson, 'utf8').toString('base64');
  const signature = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), privateKey);
  const signatureHex = signature.toString('hex');

  return {
    kid: keyRecord.id,
    payloadB64,
    signatureHex,
    token: `${keyRecord.id}.${payloadB64}.${signatureHex}`,
  };
}

/**
 * Signs an arbitrary canonical UTF-8 string (e.g., integrity manifest) using the active Ed25519 key.
 */
export async function signCanonicalMessage(message: string): Promise<{ kid: string; signatureHex: string }> {
  const keyRecord = await ensureActiveSigningKey();
  const privateKeyPem = decryptAtRest(keyRecord.privateKeyEncrypted);
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const signature = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey);
  return {
    kid: keyRecord.id,
    signatureHex: signature.toString('hex'),
  };
}

/**
 * Verifies a signed token envelope against ACTIVE or VERIFY_ONLY keys in the database.
 */
export async function verifyTokenEnvelope<T = Record<string, unknown>>(
  token: string
): Promise<{ valid: boolean; kid?: string; payload?: T; reason?: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'Malformed token format' };
  }
  const [kid, payloadB64, signatureHex] = parts;

  const keyRecord = await prisma.signingKey.findUnique({ where: { id: kid } });
  if (!keyRecord || keyRecord.status === 'RETIRED') {
    return { valid: false, reason: 'Unknown or retired signing key' };
  }

  try {
    const publicKey = crypto.createPublicKey(keyRecord.publicKeyPem);
    const sigBuf = Buffer.from(signatureHex, 'hex');
    const ok = crypto.verify(null, Buffer.from(payloadB64, 'utf8'), publicKey, sigBuf);
    if (!ok) {
      return { valid: false, reason: 'Invalid Ed25519 signature' };
    }
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64').toString('utf8')) as T;
    return { valid: true, kid, payload: decoded };
  } catch {
    return { valid: false, reason: 'Signature verification failed' };
  }
}

export async function getPublicVerificationKeys() {
  return prisma.signingKey.findMany({
    where: { status: { in: ['ACTIVE', 'VERIFY_ONLY'] } },
    select: {
      id: true,
      algorithm: true,
      publicKeyHex: true,
      publicKeyPem: true,
      status: true,
      createdAt: true,
      rotatedAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

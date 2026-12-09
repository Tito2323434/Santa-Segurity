import crypto from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

interface Argon2Options {
  message: string | Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  memory: number;
  passes: number;
}

const argon2SyncFn = (
  crypto as unknown as {
    argon2Sync?: (algorithm: 'argon2id' | 'argon2i' | 'argon2d', options: Argon2Options) => Buffer;
  }
).argon2Sync;

const ARGON2_MEMORY_KIB = 65536; // 64 MiB
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;

/**
 * Hashes a secret (admin password or license key) using Argon2id
 * and encodes it in standard PHC string format.
 */
export async function hashArgon2id(secret: string): Promise<string> {
  const salt = crypto.randomBytes(16);

  if (typeof argon2SyncFn === 'function') {
    const hash = argon2SyncFn('argon2id', {
      message: secret,
      nonce: salt,
      parallelism: ARGON2_PARALLELISM,
      tagLength: ARGON2_TAG_LENGTH,
      memory: ARGON2_MEMORY_KIB,
      passes: ARGON2_PASSES,
    });
    const saltB64 = salt.toString('base64').replace(/=+$/, '');
    const hashB64 = hash.toString('base64').replace(/=+$/, '');
    return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${saltB64}$${hashB64}`;
  }

  return argon2id({
    password: secret,
    salt,
    parallelism: ARGON2_PARALLELISM,
    iterations: ARGON2_PASSES,
    memorySize: ARGON2_MEMORY_KIB,
    hashLength: ARGON2_TAG_LENGTH,
    outputType: 'encoded',
  });
}

/**
 * Verifies a plaintext secret against a stored Argon2id PHC hash in constant time.
 */
export async function verifyArgon2id(secret: string, phcHash: string): Promise<boolean> {
  try {
    if (typeof argon2SyncFn === 'function') {
      const parts = phcHash.split('$');
      if (parts.length !== 6 || parts[1] !== 'argon2id') {
        return false;
      }

      const paramsStr = parts[3];
      const params: Record<string, number> = {};
      for (const pair of paramsStr.split(',')) {
        const [k, v] = pair.split('=');
        params[k] = Number(v);
      }

      if (!params.m || !params.t || !params.p) {
        return false;
      }

      const salt = Buffer.from(parts[4], 'base64');
      const expectedHash = Buffer.from(parts[5], 'base64');

      const derived = argon2SyncFn('argon2id', {
        message: secret,
        nonce: salt,
        parallelism: params.p,
        tagLength: expectedHash.length,
        memory: params.m,
        passes: params.t,
      });

      if (derived.length !== expectedHash.length) {
        return false;
      }

      return crypto.timingSafeEqual(derived, expectedHash);
    }

    return await argon2Verify({
      password: secret,
      hash: phcHash,
    });
  } catch {
    return false;
  }
}

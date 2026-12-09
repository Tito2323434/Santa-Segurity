import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as fengari from 'fengari';
import request from 'supertest';
import { startTestPostgres, type TestDbInstance } from './pgliteHarness';

let pgInstance: TestDbInstance;
let cachedLuaState: ReturnType<typeof fengari.lauxlib.luaL_newstate> | null = null;

function verifyInLua(payloadB64: string, signatureHex: string, publicKeyHex: string): boolean {
  const { lua, lauxlib, lualib } = fengari;
  if (!cachedLuaState) {
    cachedLuaState = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(cachedLuaState);
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../mta-module/santa_security/crypto.lua'),
      'utf8'
    );
    lauxlib.luaL_dostring(cachedLuaState, fengari.to_luastring(code));
  }
  const L = cachedLuaState;
  const st = lauxlib.luaL_dostring(
    L,
    fengari.to_luastring(
      `return SantaCrypto.verifyEd25519("${payloadB64}", "${signatureHex}", "${publicKeyHex}")`
    )
  );
  if (st !== 0) {
    throw new Error(fengari.to_jsstring(lua.lua_tostring(L, -1)));
  }
  const ok = lua.lua_toboolean(L, -1);
  lua.lua_pop(L, 1);
  return ok;
}

test('SANTA SECURITY End-to-End Platform Verification', async (t) => {
  pgInstance = await startTestPostgres();
  process.env.DATABASE_URL = pgInstance.databaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY = '1';
  process.env.LICENSE_HMAC_SECRET = 'test-license-hmac-secret-at-least-32-chars-long';
  process.env.MASTER_ENCRYPTION_KEY = 'test-master-encryption-key-at-least-32-chars';
  process.env.JWT_ADMIN_SECRET = 'test-jwt-admin-secret-at-least-32-chars-long';

  const { prisma } = await import('../src/db/prisma');
  const { createApp } = await import('../src/app');
  const { hashArgon2id } = await import('../src/crypto/argon2');
  const { ensureActiveSigningKey } = await import('../src/crypto/ed25519');
  const { generateTotpCode } = await import('../src/crypto/totp');
  const { updateSecuritySettings, DEFAULT_SECURITY_SETTINGS } = await import(
    '../src/services/settingsService'
  );

  await prisma.$connect();
  const initialKey = await ensureActiveSigningKey();
  await updateSecuritySettings(DEFAULT_SECURITY_SETTINGS);

  const adminPassword = 'UltraSecureAdminPassword#2026';
  const adminEmail = 'super@codexmarket.test';
  await prisma.adminUser.create({
    data: {
      email: adminEmail,
      username: 'santa_root',
      passwordHash: await hashArgon2id(adminPassword),
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  });

  const app = createApp();
  const agent = request.agent(app);

  t.after(async () => {
    await prisma.$disconnect();
    await pgInstance.stop();
  });

  // 1. Unauthenticated admin check
  const unauthRes = await request(app).get('/api/admin/dashboard');
  assert.equal(unauthRes.status, 401);

  // 2. Admin login + CSRF + 2FA TOTP flow
  const loginRes = await agent
    .post('/api/admin/auth/login')
    .send({ email: adminEmail, password: adminPassword });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.ok, true);
  let csrfToken = loginRes.body.csrfToken as string;
  assert.ok(csrfToken.length > 10);

  // CSRF check: mutation without token must be rejected
  const noCsrfRes = await agent
    .post('/api/admin/products')
    .send({ name: 'Should Fail', slug: 'fail_prod' });
  assert.equal(noCsrfRes.status, 403);
  assert.equal(noCsrfRes.body.error, 'CSRF_INVALID');

  // Setup & enable 2FA
  const setup2faRes = await agent
    .post('/api/admin/auth/2fa/setup')
    .set('X-CSRF-Token', csrfToken)
    .send({});
  assert.equal(setup2faRes.status, 200);
  const totpSecret = setup2faRes.body.secret as string;
  const code = generateTotpCode(totpSecret);

  const enable2faRes = await agent
    .post('/api/admin/auth/2fa/enable')
    .set('X-CSRF-Token', csrfToken)
    .send({ code });
  assert.equal(enable2faRes.status, 200);
  assert.equal(enable2faRes.body.twoFactorEnabled, true);

  // Logout & login again verifying 2FA enforcement
  await agent.post('/api/admin/auth/logout').set('X-CSRF-Token', csrfToken).send({});
  const step1Login = await agent
    .post('/api/admin/auth/login')
    .send({ email: adminEmail, password: adminPassword });
  assert.equal(step1Login.body.requiresTwoFactor, true);

  const step2Login = await agent
    .post('/api/admin/auth/login')
    .send({ email: adminEmail, password: adminPassword, totpCode: generateTotpCode(totpSecret) });
  assert.equal(step2Login.status, 200);
  assert.equal(step2Login.body.ok, true);
  csrfToken = step2Login.body.csrfToken;

  // 3. Create Product, Integrity Manifest, Client, and License
  const prodRes = await agent
    .post('/api/admin/products')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: 'Codex Loading Screen',
      slug: 'loading_screen',
      currentVersion: '1.2.0',
      category: 'UI',
      compatibleResources: ['santa_security'],
    });
  assert.equal(prodRes.status, 201);
  const productId = prodRes.body.product.id as string;

  const validServerSha = crypto.createHash('sha256').update('print("ok")').digest('hex');
  const manifestRes = await agent
    .post(`/api/admin/products/${productId}/manifests`)
    .set('X-CSRF-Token', csrfToken)
    .send({
      version: '1.2.0',
      files: { 'server.lua': validServerSha },
      denyPolicy: 'STRICT',
    });
  assert.equal(manifestRes.status, 201);

  const clientRes = await agent
    .post('/api/admin/clients')
    .set('X-CSRF-Token', csrfToken)
    .send({
      name: 'Nova Roleplay',
      email: 'nova@roleplay.test',
      discordTag: 'nova#0001',
    });
  assert.equal(clientRes.status, 201);
  const clientId = clientRes.body.client.id as string;

  const licRes = await agent
    .post('/api/admin/licenses')
    .set('X-CSRF-Token', csrfToken)
    .send({
      productId,
      clientId,
      type: 'MONTHLY',
      maxServers: 1,
    });
  assert.equal(licRes.status, 201);
  const licenseId = licRes.body.license.id as string;
  const rawKey = licRes.body.rawKey as string;
  assert.match(rawKey, /^SANTA-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  // Ensure DB does NOT store plaintext key
  const dbLic = await prisma.license.findUniqueOrThrow({ where: { id: licenseId } });
  assert.ok(dbLic.keyHash.startsWith('$argon2id$'));
  assert.notEqual(dbLic.keyHash, rawKey);

  // 4. Online Activation from MTA Server IP 198.51.100.10 + Lua Ed25519 verification
  const nonce1 = crypto.randomBytes(16).toString('hex');
  const nowSec = Math.floor(Date.now() / 1000);
  const activateRes = await request(app)
    .post('/api/license/activate')
    .set('X-Forwarded-For', '198.51.100.10')
    .send({
      licenseKey: rawKey,
      product: 'loading_screen',
      nonce: nonce1,
      timestamp: nowSec,
      serverName: 'Nova RP Official',
      serverPort: 22003,
      resourceVersion: '1.2.0',
    });
  assert.equal(activateRes.status, 200);
  assert.equal(activateRes.body.authorized, true);
  assert.equal(activateRes.body.claims.ip, '198.51.100.10');

  const luaVerified = verifyInLua(
    activateRes.body.token.payloadB64,
    activateRes.body.token.signatureHex,
    initialKey.publicKeyHex
  );
  assert.equal(luaVerified, true, 'Lua module must verify backend Ed25519 token');

  // 5. Anti-Replay test (reusing nonce1 must be rejected)
  const replayRes = await request(app)
    .post('/api/license/validate')
    .set('X-Forwarded-For', '198.51.100.10')
    .send({
      licenseKey: rawKey,
      product: 'loading_screen',
      nonce: nonce1,
      timestamp: nowSec,
    });
  assert.equal(replayRes.status, 403);
  assert.equal(replayRes.body.code, 'NONCE_ALREADY_USED');

  // 6. Unauthorized IP test
  const badIpRes = await request(app)
    .post('/api/license/validate')
    .set('X-Forwarded-For', '203.0.113.77')
    .send({
      licenseKey: rawKey,
      product: 'loading_screen',
      nonce: crypto.randomBytes(16).toString('hex'),
      timestamp: Math.floor(Date.now() / 1000),
    });
  assert.equal(badIpRes.status, 403);
  assert.equal(badIpRes.body.code, 'UNAUTHORIZED_IP');

  // 7. Integrity check (valid & tampered)
  const okIntegrity = await request(app)
    .post('/api/integrity/check')
    .set('X-Forwarded-For', '198.51.100.10')
    .send({
      product: 'loading_screen',
      version: '1.2.0',
      files: { 'server.lua': validServerSha },
    });
  assert.equal(okIntegrity.status, 200);
  assert.equal(okIntegrity.body.verified, true);

  const badIntegrity = await request(app)
    .post('/api/integrity/check')
    .set('X-Forwarded-For', '198.51.100.10')
    .send({
      product: 'loading_screen',
      version: '1.2.0',
      files: { 'server.lua': 'f'.repeat(64) },
    });
  assert.equal(badIntegrity.status, 403);
  assert.equal(badIntegrity.body.verified, false);
  assert.equal(badIntegrity.body.deny, true);

  // 8. Suspend -> Signed denial with revokeCache -> Reactivate -> Replace IP -> Rotate Key -> Revoke
  await agent
    .post(`/api/admin/licenses/${licenseId}/suspend`)
    .set('X-CSRF-Token', csrfToken)
    .send({ reason: 'Payment hold' });

  const suspendedCheck = await request(app)
    .post('/api/license/heartbeat')
    .set('X-Forwarded-For', '198.51.100.10')
    .send({
      licenseKey: rawKey,
      product: 'loading_screen',
      nonce: crypto.randomBytes(16).toString('hex'),
      timestamp: Math.floor(Date.now() / 1000),
    });
  assert.equal(suspendedCheck.status, 403);
  assert.equal(suspendedCheck.body.code, 'SUSPENDED');
  assert.equal(suspendedCheck.body.revokeCache, true);
  assert.equal(
    verifyInLua(
      suspendedCheck.body.token.payloadB64,
      suspendedCheck.body.token.signatureHex,
      initialKey.publicKeyHex
    ),
    true,
    'Lua must verify authentic signed revocation/suspension directive'
  );

  await agent
    .post(`/api/admin/licenses/${licenseId}/reactivate`)
    .set('X-CSRF-Token', csrfToken)
    .send({});

  // Replace IP to 198.51.100.20
  const ipChangeRes = await agent
    .post(`/api/admin/licenses/${licenseId}/ips`)
    .set('X-CSRF-Token', csrfToken)
    .send({
      ipAddress: '198.51.100.20',
      replaceExisting: true,
      reason: 'Server host migration',
    });
  assert.equal(ipChangeRes.status, 201);

  // Rotate Ed25519 key
  const rotateRes = await agent
    .post('/api/admin/settings/rotate-key')
    .set('X-CSRF-Token', csrfToken)
    .send({});
  assert.equal(rotateRes.status, 200);
  const rotatedPubHex = rotateRes.body.signingKey.publicKeyHex as string;
  assert.notEqual(rotatedPubHex, initialKey.publicKeyHex);

  // Validate from new IP using new rotated key
  const newIpCheck = await request(app)
    .post('/api/license/validate')
    .set('X-Forwarded-For', '198.51.100.20')
    .send({
      licenseKey: rawKey,
      product: 'loading_screen',
      nonce: crypto.randomBytes(16).toString('hex'),
      timestamp: Math.floor(Date.now() / 1000),
    });
  assert.equal(newIpCheck.status, 200);
  assert.equal(
    verifyInLua(
      newIpCheck.body.token.payloadB64,
      newIpCheck.body.token.signatureHex,
      rotatedPubHex
    ),
    true
  );

  // Deactivate cleanly
  const deactRes = await request(app)
    .post('/api/license/deactivate')
    .set('X-Forwarded-For', '198.51.100.20')
    .send({ licenseKey: rawKey, product: 'loading_screen' });
  assert.equal(deactRes.status, 200);

  // 9. CODEX MARKET Order Provisioning & Refund auto-suspension
  const orderRes = await agent
    .post('/api/admin/codex-market/orders')
    .set('X-CSRF-Token', csrfToken)
    .send({
      externalOrderId: 'CM-ORDER-9001',
      buyerEmail: 'buyer@codex.test',
      buyerName: 'Codex Buyer',
      productSlug: 'loading_screen',
      licenseType: 'PERMANENT',
      amountCents: 2500,
    });
  assert.equal(orderRes.status, 201);
  assert.match(orderRes.body.rawKey, /^SANTA-/);
  const orderId = orderRes.body.order.id as string;
  const orderLicId = orderRes.body.license.id as string;

  await agent
    .patch(`/api/admin/codex-market/orders/${orderId}/status`)
    .set('X-CSRF-Token', csrfToken)
    .send({ status: 'REFUNDED' });

  const refundedLic = await prisma.license.findUniqueOrThrow({ where: { id: orderLicId } });
  assert.equal(refundedLic.status, 'SUSPENDED');

  // 10. Dashboard, Security & Audit Logs verification
  const dashRes = await agent.get('/api/admin/dashboard');
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.body.kpis.totalLicenses, 2);
  assert.equal(dashRes.body.kpis.totalProducts, 1);

  const secRes = await agent.get('/api/admin/security');
  assert.equal(secRes.status, 200);
  assert.ok(secRes.body.events.length >= 3);

  const logsRes = await agent.get('/api/admin/logs');
  assert.equal(logsRes.status, 200);
  assert.ok(logsRes.body.auditLogs.length >= 5);
  assert.ok(logsRes.body.loginLogs.length >= 2);
});

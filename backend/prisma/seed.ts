import dotenv from 'dotenv';
import { hashArgon2id } from '../src/crypto/argon2';
import { ensureActiveSigningKey } from '../src/crypto/ed25519';
import { prisma } from '../src/db/prisma';
import { createOrUpdateIntegrityManifest } from '../src/services/integrityService';
import { createLicenseRecord } from '../src/services/licenseService';
import { DEFAULT_SECURITY_SETTINGS, updateSecuritySettings } from '../src/services/settingsService';

dotenv.config();

async function seed() {
  console.log('[SEED] Initializing SANTA SECURITY (CODEX MARKET) database...');

  const signingKey = await ensureActiveSigningKey();
  await updateSecuritySettings(DEFAULT_SECURITY_SETTINGS);

  const adminEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'admin@codexmarket.local').toLowerCase();
  const adminPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || 'SantaSecurity#2026!';
  const adminUsername = process.env.ADMIN_BOOTSTRAP_USERNAME || 'codex_admin';

  const admin = await prisma.adminUser.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      username: adminUsername,
      passwordHash: await hashArgon2id(adminPassword),
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  });

  const existingProducts = await prisma.product.count();
  if (existingProducts === 0) {
    const loadingScreen = await prisma.product.create({
      data: {
        name: 'Codex Loading Screen Pro',
        slug: 'loading_screen',
        description: 'Animated DX/CEF loading screen for MTA:SA servers with music & news feed.',
        currentVersion: '1.2.0',
        category: 'UI / Interface',
        status: 'ACTIVE',
        compatibleResources: ['santa_security', 'codex_core'],
        priceCents: 2500,
        versions: {
          create: {
            version: '1.2.0',
            changelog: 'Integrated Santa Security Ed25519 verification',
            isLatest: true,
          },
        },
      },
    });

    const hudSystem = await prisma.product.create({
      data: {
        name: 'Codex Tactical HUD',
        slug: 'tactical_hud',
        description: 'Modern dark HUD & minimap suite for Roleplay & Freeroam servers.',
        currentVersion: '2.0.1',
        category: 'UI / Interface',
        status: 'ACTIVE',
        compatibleResources: ['santa_security'],
        priceCents: 3500,
        versions: {
          create: {
            version: '2.0.1',
            changelog: 'Added anti-tampering manifest',
            isLatest: true,
          },
        },
      },
    });

    await createOrUpdateIntegrityManifest({
      productId: loadingScreen.id,
      version: '1.2.0',
      files: {
        'server.lua': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
      denyPolicy: 'STRICT',
      adminId: admin.id,
    });

    const client = await prisma.client.create({
      data: {
        name: 'Valhalla Roleplay',
        email: 'owner@valhallarp.example',
        discordTag: 'valhalla_dev',
        company: 'Valhalla Network',
        status: 'ACTIVE',
      },
    });

    const { rawKey } = await createLicenseRecord({
      productId: loadingScreen.id,
      clientId: client.id,
      type: 'MONTHLY',
      maxServers: 1,
      authorizedIp: '127.0.0.1',
      notes: 'Initial seed license for local MTA integration verification',
      adminId: admin.id,
    });

    await createLicenseRecord({
      productId: hudSystem.id,
      clientId: client.id,
      type: 'PERMANENT',
      maxServers: 2,
      notes: 'Pending first server activation',
      adminId: admin.id,
    });

    console.log(`[SEED] Admin email: ${adminEmail}`);
    console.log(`[SEED] Sample License Key (loading_screen): ${rawKey}`);
  }

  console.log(`[SEED] Active Signing Key ID: ${signingKey.id}`);
  console.log(`[SEED] Active Ed25519 Public Key (Hex): ${signingKey.publicKeyHex}`);
  await prisma.$disconnect();
}

seed().catch((err) => {
  console.error('[SEED] Failed:', err);
  process.exit(1);
});

import { createApp } from './app';
import { env } from './config/env';
import { hashArgon2id } from './crypto/argon2';
import { ensureActiveSigningKey } from './crypto/ed25519';
import { prisma } from './db/prisma';
import { getSecuritySettings, updateSecuritySettings } from './services/settingsService';

async function bootstrap() {
  await prisma.$connect();

  // Ensure an active Ed25519 signing key is present
  const key = await ensureActiveSigningKey();
  console.log(`[SANTA SECURITY] Active Ed25519 signing key: ${key.id}`);

  // Ensure default settings row exists
  const current = await getSecuritySettings();
  await updateSecuritySettings(current);

  // Bootstrap initial SUPER_ADMIN if env credentials are provided and no admins exist
  const adminCount = await prisma.adminUser.count();
  if (
    adminCount === 0 &&
    env.ADMIN_BOOTSTRAP_EMAIL &&
    env.ADMIN_BOOTSTRAP_PASSWORD
  ) {
    await prisma.adminUser.create({
      data: {
        email: env.ADMIN_BOOTSTRAP_EMAIL.trim().toLowerCase(),
        username: env.ADMIN_BOOTSTRAP_USERNAME?.trim() || 'santa_admin',
        passwordHash: await hashArgon2id(env.ADMIN_BOOTSTRAP_PASSWORD),
        role: 'SUPER_ADMIN',
      },
    });
    console.log(`[SANTA SECURITY] Bootstrapped SUPER_ADMIN: ${env.ADMIN_BOOTSTRAP_EMAIL}`);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`[SANTA SECURITY] CODEX MARKET License API listening on port ${env.PORT}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[SANTA SECURITY] Fatal startup error:', err);
  process.exit(1);
});

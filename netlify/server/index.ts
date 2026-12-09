import type { Config } from '@netlify/server';
import { onStart, onShutdown } from '@netlify/server';

// Ensure Prisma receives Netlify Database's NETLIFY_DB_URL before loading modules
if (!process.env.DATABASE_URL && process.env.NETLIFY_DB_URL) {
  process.env.DATABASE_URL = process.env.NETLIFY_DB_URL;
}
if (!process.env.TRUST_PROXY) {
  process.env.TRUST_PROXY = '1';
}

import { createApp } from '../../backend/src/app';
import { ensureActiveSigningKey } from '../../backend/src/crypto/ed25519';
import { prisma } from '../../backend/src/db/prisma';
import { getSecuritySettings, updateSecuritySettings } from '../../backend/src/services/settingsService';

const app = createApp();
let server: ReturnType<typeof app.listen> | null = null;

onStart(async () => {
  if (!process.env.DATABASE_URL && process.env.NETLIFY_DB_URL) {
    process.env.DATABASE_URL = process.env.NETLIFY_DB_URL;
  }
  await prisma.$connect();
  await ensureActiveSigningKey();
  const current = await getSecuritySettings();
  await updateSecuritySettings(current);

  const port = Number(process.env.PORT) || 4000;
  await new Promise<void>((resolve) => {
    server = app.listen(port, () => {
      console.log(`[SANTA SECURITY] Netlify Server listening on port ${port}`);
      resolve();
    });
  });
});

onShutdown(async ({ drained }) => {
  await drained;
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  await prisma.$disconnect();
});

export const config: Config = {
  path: ['/api/*', '/health'],
  region: 'cmh',
  size: 'small',
  scale: { min: 0, max: 1 },
  includedFiles: [
    '../../backend/prisma/**',
    '../../backend/node_modules/.prisma/**',
    '../../node_modules/.prisma/**',
    '../../mta-module/santa_security/*.lua',
  ],
};

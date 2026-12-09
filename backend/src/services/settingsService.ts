import { env } from '../config/env';
import { prisma } from '../db/prisma';

export interface SecuritySettings {
  tokenTtlSeconds: number;
  graceWindowHours: number;
  replayWindowSeconds: number;
  strictIpBinding: boolean;
  autoBindPendingIp: boolean;
  defaultMaxServers: number;
  expiringSoonDays: number;
  allowedDomains: string[];
  apiBaseUrl: string;
  codexMarketEnabled: boolean;
}

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  tokenTtlSeconds: env.TOKEN_TTL_SECONDS,
  graceWindowHours: env.GRACE_WINDOW_HOURS,
  replayWindowSeconds: env.REPLAY_WINDOW_SECONDS,
  strictIpBinding: true,
  autoBindPendingIp: true,
  defaultMaxServers: 1,
  expiringSoonDays: 7,
  allowedDomains: env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  apiBaseUrl: `http://localhost:${env.PORT}`,
  codexMarketEnabled: Boolean(env.CODEX_MARKET_WEBHOOK_SECRET || env.CODEX_MARKET_API_URL),
};

const SETTINGS_KEY = 'security_policy';

export async function getSecuritySettings(): Promise<SecuritySettings> {
  const row = await prisma.systemSetting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row || typeof row.value !== 'object' || row.value === null) {
    return { ...DEFAULT_SECURITY_SETTINGS };
  }
  return {
    ...DEFAULT_SECURITY_SETTINGS,
    ...(row.value as Partial<SecuritySettings>),
  };
}

export async function updateSecuritySettings(
  patch: Partial<SecuritySettings>,
  adminId?: string
): Promise<SecuritySettings> {
  const current = await getSecuritySettings();
  const next: SecuritySettings = {
    ...current,
    ...patch,
  };

  await prisma.systemSetting.upsert({
    where: { key: SETTINGS_KEY },
    update: {
      value: next as unknown as object,
      updatedByAdminId: adminId ?? null,
    },
    create: {
      key: SETTINGS_KEY,
      value: next as unknown as object,
      description: 'Global Santa Security licensing, grace window, and API policy configuration',
      updatedByAdminId: adminId ?? null,
    },
  });

  return next;
}

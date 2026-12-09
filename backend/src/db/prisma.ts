import { PrismaClient } from '@prisma/client';

if (!process.env.DATABASE_URL && process.env.NETLIFY_DB_URL) {
  process.env.DATABASE_URL = process.env.NETLIFY_DB_URL;
}

declare global {
  // eslint-disable-next-line no-var
  var __santaPrisma: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  global.__santaPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  global.__santaPrisma = prisma;
}

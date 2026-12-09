import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export interface TestDbInstance {
  databaseUrl: string;
  stop: () => Promise<void>;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to get free port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export async function startTestPostgres(): Promise<TestDbInstance> {
  const db = new PGlite();
  await db.waitReady;

  const migrationPath = path.resolve(
    __dirname,
    '../prisma/migrations/20261205000000_init/migration.sql'
  );
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  await db.exec(migrationSql);

  const port = await getFreePort();
  const server = new PGLiteSocketServer({
    db,
    port,
    host: '127.0.0.1',
  });
  await server.start();

  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable&connection_limit=1`;

  return {
    databaseUrl,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}

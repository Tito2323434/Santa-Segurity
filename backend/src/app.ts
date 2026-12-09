import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env, getTrustProxySetting } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { adminAuthRouter } from './routes/adminAuthRoutes';
import { adminRouter } from './routes/adminRoutes';
import { codexWebhookRouter } from './routes/codexWebhookRoutes';
import { publicLicenseRouter } from './routes/publicLicenseRoutes';
import { getSecuritySettings } from './services/settingsService';

export function createApp() {
  const app = express();

  app.set('trust proxy', getTrustProxySetting());
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: async (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        try {
          const settings = await getSecuritySettings().catch(() => null);
          const envOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
          const allowed = new Set([...envOrigins, ...(settings?.allowedDomains ?? [])]);
          if (allowed.has(origin) || allowed.has('*')) {
            callback(null, true);
          } else {
            callback(new Error('Origin not allowed by CORS policy'));
          }
        } catch {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(morgan('combined'));
  }

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'santa-security-api',
      brand: 'CODEX MARKET',
      timestamp: new Date().toISOString(),
    });
  });

  // Public MTA:SA License & Integrity & Security API
  app.use('/api', publicLicenseRouter);

  // CODEX MARKET Inbound Webhook Layer
  app.use('/api', codexWebhookRouter);

  // Admin Authentication & Protected Admin Panel API
  app.use('/api/admin', adminAuthRouter);
  app.use('/api/admin', adminRouter);

  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: 'NOT_FOUND', message: 'Endpoint not found' });
  });

  app.use(errorHandler);

  return app;
}

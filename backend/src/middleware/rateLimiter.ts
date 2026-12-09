import rateLimit from 'express-rate-limit';
import { getRealClientIp } from '../utils/ip';

const isTest = process.env.NODE_ENV === 'test';

export const publicLicenseLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 1000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => getRealClientIp(req),
  message: {
    ok: false,
    error: 'RATE_LIMITED',
    message: 'Too many license requests from this IP. Please slow down.',
  },
});

export const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 500 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => getRealClientIp(req),
  message: {
    ok: false,
    error: 'RATE_LIMITED',
    message: 'Too many login attempts. Please wait 15 minutes.',
  },
});

export const adminApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 2000 : 240,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => getRealClientIp(req),
  message: {
    ok: false,
    error: 'RATE_LIMITED',
    message: 'Rate limit exceeded.',
  },
});

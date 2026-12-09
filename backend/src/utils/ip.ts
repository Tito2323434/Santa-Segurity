import net from 'node:net';
import type { Request } from 'express';

/**
 * Normalizes an IP address string (strips IPv6-mapped IPv4 prefix ::ffff:).
 */
export function normalizeIp(rawIp: string | undefined | null): string {
  if (!rawIp) return '0.0.0.0';
  let ip = rawIp.trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (ip === '::1') {
    return '127.0.0.1';
  }
  // Handle IPv4 with port if ever encountered in non-standard sockets
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  return ip;
}

/**
 * Extracts the real client IP from the incoming Express connection.
 * Relies strictly on Express's `trust proxy` configuration (never trusts arbitrary body fields).
 */
export function getRealClientIp(req: Request): string {
  const nfIp = req.headers['x-nf-client-connection-ip'];
  const candidate =
    (typeof nfIp === 'string' && nfIp.trim() ? nfIp : undefined) ||
    req.ip ||
    req.socket.remoteAddress ||
    '0.0.0.0';
  return normalizeIp(candidate);
}

export function isValidIpAddress(ip: string): boolean {
  return net.isIP(ip) !== 0;
}

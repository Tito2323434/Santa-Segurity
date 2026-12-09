export type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'OPERATOR' | 'AUDITOR';
export type LicenseType = 'TRIAL' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'PERMANENT';
export type LicenseStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED' | 'REVOKED' | 'EXPIRED';
export type ClientStatus = 'ACTIVE' | 'SUSPENDED';
export type ProductStatus = 'ACTIVE' | 'INACTIVE' | 'DEPRECATED';

export interface AdminUser {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  isActive?: boolean;
  twoFactorEnabled: boolean;
  lastLoginAt?: string | null;
  lastLoginIp?: string | null;
  createdAt?: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  currentVersion: string;
  category: string;
  status: ProductStatus;
  compatibleResources: string[];
  priceCents: number;
  createdAt: string;
  versions?: Array<{ id: string; version: string; changelog?: string | null; releasedAt: string }>;
  manifests?: Array<{
    id: string;
    version: string;
    manifestHash: string;
    signature: string;
    signingKeyId: string;
    denyPolicy: 'STRICT' | 'WARN_ONLY';
    files: Record<string, string>;
    isActive: boolean;
    createdAt: string;
  }>;
  _count?: { licenses: number; activations: number };
}

export interface Client {
  id: string;
  name: string;
  email: string;
  discordId?: string | null;
  discordTag?: string | null;
  company?: string | null;
  notes?: string | null;
  status: ClientStatus;
  codexCustomerId?: string | null;
  createdAt: string;
  _count?: { licenses: number; orders: number };
}

export interface AuthorizedIp {
  id: string;
  licenseId: string;
  ipAddress: string;
  label?: string | null;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
  revokedAt?: string | null;
}

export interface Activation {
  id: string;
  licenseId: string;
  productId: string;
  ipAddress: string;
  serverName?: string | null;
  serverPort?: number | null;
  resourceVersion?: string | null;
  mtaVersion?: string | null;
  status: 'ONLINE' | 'OFFLINE' | 'BLOCKED' | 'DEACTIVATED';
  firstActivatedAt: string;
  lastHeartbeatAt: string;
  deactivatedAt?: string | null;
  product?: { id?: string; name: string; slug: string };
  license?: {
    id: string;
    keyMasked: string;
    type: LicenseType;
    status: LicenseStatus;
    client: { id: string; name: string; email?: string };
    authorizedIps?: AuthorizedIp[];
  };
}

export interface LicenseHistoryEntry {
  id: string;
  licenseId: string;
  action: string;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  reason?: string | null;
  performedByIp?: string | null;
  createdAt: string;
  performedByAdmin?: { id: string; username: string; email?: string } | null;
  license?: {
    id: string;
    keyMasked: string;
    product?: { name: string; slug: string };
    client?: { name: string };
  };
}

export interface License {
  id: string;
  keyPrefix: string;
  keySuffix: string;
  keyMasked: string;
  productId: string;
  clientId: string;
  type: LicenseType;
  status: LicenseStatus;
  maxServers: number;
  expiresAt: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  product: { id: string; name: string; slug: string; currentVersion?: string };
  client: { id: string; name: string; email: string; status: ClientStatus };
  authorizedIps: AuthorizedIp[];
  activations?: Activation[];
  history?: LicenseHistoryEntry[];
  securityEvents?: SecurityEvent[];
  _count?: { activations: number; history: number };
}

export interface SecurityEvent {
  id: string;
  eventType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  ipAddress: string;
  productSlug?: string | null;
  licenseId?: string | null;
  keyHint?: string | null;
  message: string;
  metadata?: Record<string, unknown>;
  resolved: boolean;
  resolvedAt?: string | null;
  createdAt: string;
  license?: { id: string; keyMasked: string } | null;
  resolvedBy?: { id: string; username: string } | null;
}

export interface AuditLog {
  id: string;
  category: string;
  action: string;
  actorType: string;
  actorId?: string | null;
  ipAddress?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface AdminLoginLog {
  id: string;
  email: string;
  ipAddress: string;
  userAgent?: string | null;
  success: boolean;
  reason?: string | null;
  createdAt: string;
}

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

export interface SigningKeyPublic {
  id: string;
  algorithm: string;
  publicKeyHex: string;
  publicKeyPem: string;
  status: 'ACTIVE' | 'VERIFY_ONLY' | 'RETIRED';
  createdAt: string;
  rotatedAt?: string | null;
}

export interface CodexOrder {
  id: string;
  externalOrderId: string;
  licenseType: LicenseType;
  amountCents: number;
  currency: string;
  status: 'PENDING' | 'COMPLETED' | 'REFUNDED' | 'CANCELLED';
  buyerEmail: string;
  provisionedAt?: string | null;
  createdAt: string;
  client: { id: string; name: string; email: string };
  product: { id: string; name: string; slug: string };
  license?: {
    id: string;
    keyMasked: string;
    status: LicenseStatus;
    type: LicenseType;
    expiresAt: string | null;
  } | null;
}

export interface DashboardData {
  kpis: {
    totalLicenses: number;
    activeLicenses: number;
    suspendedLicenses: number;
    revokedLicenses: number;
    pendingLicenses: number;
    expiredLicenses: number;
    expiringSoonLicenses: number;
    totalClients: number;
    totalProducts: number;
    onlineServers: number;
  };
  recentActivations: Activation[];
  recentSecurityEvents: SecurityEvent[];
  chartSeries: Array<{
    date: string;
    label: string;
    activations: number;
    blocks: number;
  }>;
}

import type { CodexOrderStatus, LicenseType } from '@prisma/client';

export interface CodexPurchaseEvent {
  externalOrderId: string;
  buyerEmail: string;
  buyerName: string;
  codexCustomerId?: string;
  productSlug: string;
  licenseType: LicenseType;
  amountCents: number;
  currency: string;
  authorizedIp?: string;
  rawPayload?: Record<string, unknown>;
}

export interface CodexRenewalEvent {
  externalOrderId: string;
  licenseId: string;
  licenseType: LicenseType;
  amountCents: number;
  currency: string;
}

export interface CodexLicenseDeliveryPayload {
  orderId: string;
  externalOrderId: string;
  buyerEmail: string;
  productSlug: string;
  productName: string;
  licenseKeyMasked: string;
  licenseKey?: string;
  licenseType: LicenseType;
  expiresAt: string | null;
  provisionedAt: string;
}

export interface CodexMarketAdapter {
  isConfigured(): boolean;
  deliverLicense?(payload: CodexLicenseDeliveryPayload): Promise<{ delivered: boolean; detail: string }>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean;
}

export interface CodexOrderFilter {
  status?: CodexOrderStatus;
  clientId?: string;
  productId?: string;
}

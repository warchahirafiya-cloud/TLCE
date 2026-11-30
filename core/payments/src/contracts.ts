export const PAYMENT_PROVIDERS = ["guiddini_pay", "paddle", "paypal"] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const PAYMENT_STATUSES = [
  "created", "requires_action", "processing", "authorized", "settled",
  "failed", "cancelled", "refunded", "partially_refunded", "disputed",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type PaymentMethod = "card" | "paypal_wallet" | "unknown";

export interface CreateCheckoutRequest {
  orderId: string;
  idempotencyKey: string;
  amountMinor: number;
  currency: string;
  currencyExponent: number;
  productName: string;
  successUrl: string;
  cancelUrl: string;
  customerReference?: string;
}

export interface CheckoutSession {
  provider: PaymentProvider;
  providerSessionId: string;
  checkoutUrl: string;
  expiresAt?: string;
}

export interface VerifiedPaymentEvent {
  provider: PaymentProvider;
  providerEventId: string;
  providerTransactionId: string;
  orderId: string;
  status: PaymentStatus;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  refundAmountMinor?: number;
  signatureVerified: boolean;
}

export interface PaymentProviderAdapter {
  readonly provider: PaymentProvider;
  createCheckout(request: CreateCheckoutRequest): Promise<CheckoutSession>;
  verifyWebhook(rawBody: Uint8Array, headers: Record<string, string>): Promise<VerifiedPaymentEvent>;
}

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

/**
 * Validate untrusted checkout input before calling a provider adapter.
 * Callers must additionally enforce an application-owned redirect-host allowlist;
 * HTTPS alone does not establish that a redirect destination is trusted.
 */
export function validateCheckoutRequest(request: CreateCheckoutRequest): string[] {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return ["request must be an object"];
  }

  const errors: string[] = [];
  if (!isNonEmptyString(request.orderId, 128)) errors.push("orderId must be a non-empty string of at most 128 characters");
  if (!isNonEmptyString(request.idempotencyKey, 128)) errors.push("idempotencyKey must be a non-empty string of at most 128 characters");
  if (!Number.isSafeInteger(request.amountMinor) || request.amountMinor <= 0) errors.push("amountMinor must be a positive safe integer");
  if (typeof request.currency !== "string" || !/^[A-Z]{3}$/.test(request.currency)) errors.push("currency must be a three-letter uppercase ISO code");
  if (!Number.isInteger(request.currencyExponent) || request.currencyExponent < 0 || request.currencyExponent > 3) errors.push("currencyExponent must be between 0 and 3");

  for (const [name, value] of [["successUrl", request.successUrl], ["cancelUrl", request.cancelUrl]] as const) {
    if (!isNonEmptyString(value, 2048)) {
      errors.push(name + " must be a non-empty URL string of at most 2048 characters");
      continue;
    }
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
        errors.push(name + " must use HTTPS and must not contain URL credentials");
      }
    } catch {
      errors.push(name + " must be a valid URL");
    }
  }

  if (!isNonEmptyString(request.productName, 128)) errors.push("productName must be a non-empty string of at most 128 characters");
  if (request.customerReference !== undefined &&
      !isNonEmptyString(request.customerReference, 128)) {
    errors.push("customerReference must be a non-empty string of at most 128 characters when provided");
  }
  return errors;
}

/**
 * A browser redirect is never proof of payment. This predicate is a final
 * consistency gate, not a webhook signature verifier or a substitute for
 * checking the stored order amount/currency and provider-event idempotency.
 */
export function maySettlePayment(event: VerifiedPaymentEvent): boolean {
  if (!event || typeof event !== "object" || Array.isArray(event)) return false;
  return PAYMENT_PROVIDERS.includes(event.provider)
    && event.signatureVerified === true
    && event.status === "settled"
    && Number.isSafeInteger(event.amountMinor)
    && event.amountMinor > 0
    && typeof event.currency === "string"
    && /^[A-Z]{3}$/.test(event.currency)
    && isNonEmptyString(event.providerEventId, 128)
    && isNonEmptyString(event.providerTransactionId, 128)
    && isNonEmptyString(event.orderId, 128)
    && typeof event.occurredAt === "string"
    && event.occurredAt.length <= 64
    && Number.isFinite(Date.parse(event.occurredAt));
}

/**
 * Stripe webhook signature check (https://docs.stripe.com/webhooks#verify-manually),
 * with WebCrypto only so it runs in Deno (Edge Functions) and in Jest
 * (lib/__tests__/stripeSignature-test.ts). No Deno or npm imports here.
 *
 * Header: `Stripe-Signature: t=<unix seconds>,v1=<hex hmac>[,v1=…][,v0=…]`
 * Signed payload: `${t}.${rawBody}`, HMAC-SHA256 keyed with the endpoint secret (whsec_…).
 */

/** Stripe's default tolerance: 5 minutes. */
export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

export interface ParsedStripeSignature {
  timestamp: number;
  signatures: string[];
}

export function parseStripeSignatureHeader(header: string | null | undefined): ParsedStripeSignature | null {
  if (!header) return null;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    if (key === 'v1' && /^[0-9a-f]+$/i.test(value)) signatures.push(value.toLowerCase());
  }
  if (timestamp === null || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Same-length strings compared without an early exit. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function computeStripeSignature(secret: string, timestamp: number, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${payload}`));
  return toHex(signature);
}

export type StripeSignatureCheck = 'valid' | 'missing' | 'mismatch' | 'expired';

/**
 * Checks the raw request body (exactly as received) against the Stripe-Signature header.
 * `nowSeconds` is for tests.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null | undefined,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds: number = STRIPE_SIGNATURE_TOLERANCE_SECONDS
): Promise<StripeSignatureCheck> {
  const parsed = parseStripeSignatureHeader(header);
  if (!parsed || !secret) return 'missing';
  const expected = await computeStripeSignature(secret, parsed.timestamp, payload);
  if (!parsed.signatures.some(signature => constantTimeEqual(signature, expected))) return 'mismatch';
  if (Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) return 'expired';
  return 'valid';
}

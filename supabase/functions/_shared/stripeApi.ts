// Stripe REST helpers for the Edge Functions (Deno). Form-encoded, no SDK.

import { requireEnv } from './http.ts';

export class StripeApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
    this.name = 'StripeApiError';
  }
}

export async function stripeRequest(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  form?: URLSearchParams,
  idempotencyKey?: string
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { Authorization: `Bearer ${requireEnv('STRIPE_SECRET_KEY')}` };
  if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const response = await fetch(`https://api.stripe.com/v1/${path}`, { method, headers, body: form });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || typeof body !== 'object') {
    throw new StripeApiError(`Stripe ${method} ${path} failed (${response.status})`, response.status, body);
  }
  return body as Record<string, unknown>;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** The web app origin to come back to: the caller's, if allowed, else SITE_URL. */
export function pickReturnOrigin(requested: unknown): string {
  const siteUrl = trimSlash(requireEnv('SITE_URL'));
  const allowed = new Set(
    [siteUrl, ...(Deno.env.get('ALLOWED_RETURN_ORIGINS') ?? '').split(',')]
      .map(origin => trimSlash(origin.trim()))
      .filter(Boolean)
  );
  if (typeof requested === 'string' && allowed.has(trimSlash(requested))) return trimSlash(requested);
  return siteUrl;
}

/** The signed-in user from the request's Bearer token, or null. */
export async function getUserFromRequest(
  // deno-lint-ignore no-explicit-any
  admin: any,
  request: Request
): Promise<{ id: string; email?: string | null } | null> {
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data?.user ? null : data.user;
}

// Shared HTTP helpers for the Edge Functions (Deno).

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret ${name}`);
  return value;
}

/**
 * Test mode only for now: refuse live keys unless STRIPE_ALLOW_LIVE=true is set on purpose.
 */
export function assertStripeTestMode(secretKey: string): void {
  if (secretKey.startsWith('sk_test_') || secretKey.startsWith('rk_test_')) return;
  if (Deno.env.get('STRIPE_ALLOW_LIVE') === 'true') return;
  throw new Error('STRIPE_SECRET_KEY is not a test key (set STRIPE_ALLOW_LIVE=true to allow live mode).');
}

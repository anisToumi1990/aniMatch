/**
 * Paid match details (€1.99 per match, per user). Pure helpers, no Supabase import.
 * Data access: lib/supabase/matches.ts. Enforcement: supabase/migrations/*_match_unlocks.sql.
 */

/** Shown on the unlock button. The real amount is set server-side (Stripe price / Edge Function). */
export const MATCH_UNLOCK_PRICE_LABEL = '€1.99';

/** How long the app waits for the Stripe webhook after Checkout (attempts × interval ≈ 12 s). */
export const UNLOCK_POLL_ATTEMPTS = 8;
export const UNLOCK_POLL_INTERVAL_MS = 1500;

export interface PollOptions {
  attempts?: number;
  intervalMs?: number;
  /** For tests. */
  wait?: (ms: number) => Promise<void>;
  /** Stops early (e.g. the screen was left). */
  isCancelled?: () => boolean;
}

function defaultWait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calls `check` until it resolves true, up to `attempts` times with `intervalMs` between
 * tries. Errors count as "not yet". Resolves true as soon as a check passes.
 */
export async function pollUntil(check: () => Promise<boolean>, options: PollOptions = {}): Promise<boolean> {
  const attempts = options.attempts ?? UNLOCK_POLL_ATTEMPTS;
  const intervalMs = options.intervalMs ?? UNLOCK_POLL_INTERVAL_MS;
  const wait = options.wait ?? defaultWait;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (options.isCancelled?.()) return false;
    try {
      if (await check()) return true;
    } catch (error) {
      console.warn('Unlock check failed, retrying:', error);
    }
    if (attempt < attempts - 1) await wait(intervalMs);
  }
  return false;
}

/** What the Checkout return URL says: `?checkout=success|cancel`. */
export type CheckoutReturn = 'success' | 'cancel' | null;

export function parseCheckoutReturn(value: string | string[] | null | undefined): CheckoutReturn {
  const first = Array.isArray(value) ? value[0] : value;
  return first === 'success' || first === 'cancel' ? first : null;
}

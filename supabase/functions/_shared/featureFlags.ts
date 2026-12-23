/**
 * Server-side switches (Supabase secrets). Pure, no Deno imports, so Jest can test them
 * (lib/__tests__/featureFlags-test.ts).
 *
 * Only the exact value "true" turns a switch on; unset, "TRUE", "1", "yes" or "" are off.
 */
export function isSwitchOn(value: string | null | undefined): boolean {
  return value === 'true';
}

/**
 * An invite link opened before sign-up travels with the account: at sign-up its token goes into
 * the user's metadata (`user_metadata.pending_invite`, next to `pending_quiz`), so it survives a
 * confirmation link opened in another browser or on another device. The token kept on this device
 * (lib/pendingInvite.ts) is only a fallback, and only while it is fresh: a phone may be shared, and
 * a leftover token must never connect someone else's account.
 * Pure (no storage, no Supabase) so Jest can test it.
 */
import { parseInviteToken } from './inviteLink';
import type { PendingInvite } from './pendingInvite';

export const PENDING_INVITE_METADATA_KEY = 'pending_invite';

/**
 * The device copy is used as a fallback only this long after the link was opened (log in or
 * Google / Apple right after the invite screen). Sign-ups don't need it: the token is in the account.
 */
export const LOCAL_INVITE_FALLBACK_MAX_AGE_MS = 60 * 60 * 1000;

/** What goes into the sign-up metadata for an invite (nothing to add when there is none). */
export function buildPendingInviteMetadata(invite: PendingInvite | null): Record<string, unknown> {
  if (!invite) return {};
  return { [PENDING_INVITE_METADATA_KEY]: { token: invite.token, savedAt: invite.savedAt } };
}

export interface MetadataInviteReading {
  /** True when metadata holds a pending_invite entry, usable or not (it must be cleared afterwards). */
  hasEntry: boolean;
  /** The token; null when there is no entry or it is malformed. Not age-checked: the server says "expired". */
  token: string | null;
}

export function readPendingInviteMetadata(userMetadata: unknown): MetadataInviteReading {
  if (!userMetadata || typeof userMetadata !== 'object') return { hasEntry: false, token: null };
  const entry = (userMetadata as Record<string, unknown>)[PENDING_INVITE_METADATA_KEY];
  if (entry === undefined || entry === null) return { hasEntry: false, token: null };
  const token =
    entry && typeof entry === 'object'
      ? parseInviteToken((entry as Record<string, unknown>).token as string | undefined)
      : null;
  return { hasEntry: true, token };
}

/**
 * At sign-up: the newest invite wins. `local` is the link opened on this device, `held` is the one
 * kept for this same email from an earlier sign-up that was never confirmed. With no new invite the
 * earlier one is kept, whatever Supabase does with the metadata of the second sign-up.
 */
export function chooseInviteForSignUp(input: {
  local: PendingInvite | null;
  held: PendingInvite | null;
}): PendingInvite | null {
  const { local, held } = input;
  if (local && held) return Date.parse(local.savedAt) >= Date.parse(held.savedAt) ? local : held;
  return local ?? held;
}

export type PendingInviteDecision =
  | { action: 'none' }
  | { action: 'claim'; source: 'metadata' | 'local'; token: string }
  /** The account carries an entry that can't be used: drop it, never fall back to this device. */
  | { action: 'discard' };

/**
 * Which invite token (if any) to claim after sign-in with a confirmed email.
 * 1. The account's own metadata wins (an unusable entry is discarded, never replaced by the device copy).
 * 2. Otherwise the device copy, but only while fresh (shared phones).
 */
export function decidePendingInvite(input: {
  metadata: MetadataInviteReading;
  local: PendingInvite | null;
  now?: number;
}): PendingInviteDecision {
  const { metadata, local } = input;
  const now = input.now ?? Date.now();
  if (metadata.hasEntry) {
    return metadata.token ? { action: 'claim', source: 'metadata', token: metadata.token } : { action: 'discard' };
  }
  if (!local) return { action: 'none' };
  const age = now - Date.parse(local.savedAt);
  if (Number.isNaN(age) || age > LOCAL_INVITE_FALLBACK_MAX_AGE_MS || age < -60 * 1000) return { action: 'none' };
  return { action: 'claim', source: 'local', token: local.token };
}

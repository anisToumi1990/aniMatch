/**
 * A quiz taken before sign-up travels with the account: at sign-up it goes into the user's
 * metadata (`user_metadata.pending_quiz`), so it survives a confirmation link opened in
 * another browser or on another device. The copy on this device (lib/guestQuiz.ts) is only a
 * fallback, because a phone may be shared and a leftover local result must not end up on
 * someone else's account.
 */
import { PendingGuestResult, validatePendingGuestResult } from './guestQuiz';
import type { PendingInvite } from './pendingInvite';
import { buildPendingInviteMetadata } from './pendingInviteSignup';

export const PENDING_QUIZ_METADATA_KEY = 'pending_quiz';

/** The `data` sent with sign-up (becomes user_metadata). */
export function buildSignUpMetadata(
  fullName: string,
  pending: PendingGuestResult | null,
  invite: PendingInvite | null = null
): Record<string, unknown> {
  const data: Record<string, unknown> = { full_name: fullName, ...buildPendingInviteMetadata(invite) };
  if (pending) {
    data[PENDING_QUIZ_METADATA_KEY] = {
      auraId: pending.auraId,
      answers: pending.answers,
      traitScores: pending.traitScores,
      completedAt: pending.completedAt,
    };
  }
  return data;
}

export interface MetadataQuizReading {
  /** True when the metadata holds a pending_quiz entry, valid or not (it must be cleared afterwards). */
  hasEntry: boolean;
  /** The validated result; null when there is none, or it is malformed or expired. */
  result: PendingGuestResult | null;
}

export function readPendingQuizMetadata(userMetadata: unknown, now: number = Date.now()): MetadataQuizReading {
  if (!userMetadata || typeof userMetadata !== 'object') return { hasEntry: false, result: null };
  const entry = (userMetadata as Record<string, unknown>)[PENDING_QUIZ_METADATA_KEY];
  if (entry === undefined || entry === null) return { hasEntry: false, result: null };
  return { hasEntry: true, result: validatePendingGuestResult(entry, now) };
}

export type PendingQuizDecision =
  | { action: 'none' }
  /** Save it as the account's first result. */
  | { action: 'save'; source: 'metadata' | 'local'; result: PendingGuestResult }
  /** The account already has a result and the data is from this device: ask first. */
  | { action: 'ask'; source: 'local'; result: PendingGuestResult }
  /** The account already has a result: never overwrite it, never ask, discard the metadata. */
  | { action: 'discard'; source: 'metadata' };

/**
 * Which pending result (if any) to use after sign-in with a confirmed email.
 * 1. The account's own metadata wins. If the account already has a result it is discarded.
 * 2. Only when the account carries none, the result stored on this device is used (accounts made
 *    with Google / Apple, or before this existed). With an existing result the user is asked.
 */
export function decidePendingQuiz(input: {
  metadata: MetadataQuizReading;
  local: PendingGuestResult | null;
  hasExistingResult: boolean;
}): PendingQuizDecision {
  const { metadata, local, hasExistingResult } = input;
  if (metadata.hasEntry) {
    if (hasExistingResult) return { action: 'discard', source: 'metadata' };
    if (metadata.result) return { action: 'save', source: 'metadata', result: metadata.result };
    // Malformed or expired entry: nothing to save from the account; don't fall back to this device,
    // the local copy may belong to someone else.
    return { action: 'discard', source: 'metadata' };
  }
  if (!local) return { action: 'none' };
  if (hasExistingResult) return { action: 'ask', source: 'local', result: local };
  return { action: 'save', source: 'local', result: local };
}

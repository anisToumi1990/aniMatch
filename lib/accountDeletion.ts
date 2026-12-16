/**
 * Delete my account: pure client helpers (no Supabase import, so Jest can test them).
 * Server side: supabase/functions/delete-account, migration *_delete_account.sql.
 */

/** The word the user types to enable the delete button (also sent to the server). */
export const DELETE_CONFIRMATION_WORD = 'DELETE';

/** Whether the typed text enables the button: the word, any case, surrounding spaces ignored. */
export function isDeleteConfirmed(input: string): boolean {
  return input.trim().toUpperCase() === DELETE_CONFIRMATION_WORD;
}

/** User-facing message for an error code from the delete-account function. */
export function getDeleteAccountErrorMessage(code: string | null | undefined): string {
  switch (code) {
    case 'not_signed_in':
      return 'Your session expired. Log in again, then delete your account.';
    case 'stripe_cancel_failed':
      return "We couldn't cancel your subscription, so nothing was deleted. Please try again in a minute.";
    case 'auth_delete_failed':
      return 'Your data is deleted, but we couldn’t finish closing your login. Please try again.';
    default:
      return 'Something went wrong and nothing was deleted. Please try again.';
  }
}

// Notice on the welcome screen after a deletion. In memory, kept for a minute (or until
// dismissed), so it survives the welcome screen mounting twice (AuthGuard's redirect on
// sign-out + our own navigation).
export const DELETED_NOTICE_MS = 60_000;
let deletedNoticeAt: number | null = null;

export function setAccountDeletedNotice(now: number = Date.now()): void {
  deletedNoticeAt = now;
}

export function hasAccountDeletedNotice(now: number = Date.now()): boolean {
  return deletedNoticeAt !== null && now - deletedNoticeAt >= 0 && now - deletedNoticeAt < DELETED_NOTICE_MS;
}

export function dismissAccountDeletedNotice(): void {
  deletedNoticeAt = null;
}

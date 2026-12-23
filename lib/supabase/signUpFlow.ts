import { Platform } from 'react-native';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './index';
import { DEFAULT_INVITE_ORIGIN } from '../inviteLink';
import { PENDING_QUIZ_METADATA_KEY } from '../pendingQuiz';
import { PENDING_INVITE_METADATA_KEY } from '../pendingInviteSignup';
import { buildResendRequest, getEmailConfirmationRedirect } from '../signUpFlow';

/** Web: this site. Native: the hosted web app (the confirmation page is always the web app). */
export function getConfirmationRedirectUrl(): string {
  const origin =
    Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : DEFAULT_INVITE_ORIGIN;
  return getEmailConfirmationRedirect(origin);
}

/** Sends the confirmation email again (supabase-js v1 has no resend(), so this calls the Auth API). */
export async function resendConfirmationEmail(email: string): Promise<{ error: string | null }> {
  const { url, init } = buildResendRequest(SUPABASE_URL, SUPABASE_ANON_KEY, email, getConfirmationRedirectUrl());
  try {
    const response = await fetch(url, init);
    if (response.ok) return { error: null };
    if (response.status === 429) return { error: 'Please wait a minute before asking for another email.' };
    return { error: 'Could not send the email. Please try again.' };
  } catch {
    return { error: 'Could not send the email. Check your connection and try again.' };
  }
}

/** Removes pending_quiz from the signed-in user's metadata (null deletes the key). */
export async function clearPendingQuizMetadata(): Promise<void> {
  const { error } = await supabase.auth.update({ data: { [PENDING_QUIZ_METADATA_KEY]: null } });
  if (error) console.warn('Could not clear the pending quiz from the account:', error.message);
}

/** Removes pending_invite from the signed-in user's metadata (null deletes the key). */
export async function clearPendingInviteMetadata(): Promise<void> {
  const { error } = await supabase.auth.update({ data: { [PENDING_INVITE_METADATA_KEY]: null } });
  if (error) console.warn('Could not clear the pending invite from the account:', error.message);
}

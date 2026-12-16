import { callFunction } from './subscription';
import { DELETE_CONFIRMATION_WORD, getDeleteAccountErrorMessage } from '@/lib/accountDeletion';

export interface DeleteAccountResult {
  subscriptionCancelled: boolean;
  emailSent: boolean;
}

/**
 * Deletes the signed-in user's account (Edge Function delete-account): cancels an open
 * subscription, deletes all their data and their login, emails a confirmation.
 * Throws an Error with a user-facing message.
 */
export async function deleteMyAccount(): Promise<DeleteAccountResult> {
  let response: { status: number; body: any };
  try {
    response = await callFunction('delete-account', { confirm: DELETE_CONFIRMATION_WORD });
  } catch (error) {
    console.error('delete-account request failed:', error);
    throw new Error("We couldn't reach the server, so nothing was deleted. Check your connection and try again.");
  }
  const { status, body } = response;
  if (status !== 200 || body?.deleted !== true) {
    console.error('delete-account failed:', status, body);
    throw new Error(getDeleteAccountErrorMessage(body?.error));
  }
  return { subscriptionCancelled: body.subscriptionCancelled === true, emailSent: body.emailSent === true };
}

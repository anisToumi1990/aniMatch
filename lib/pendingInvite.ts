/**
 * An invite link opened while signed out, kept on this device (AsyncStorage = localStorage
 * on web) across sign-up / login, like the guest quiz result. PendingInviteClaimer claims it
 * once the email is confirmed; a failed claim (network) keeps it for the next sign-in.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { INVITE_LINK_TTL_DAYS, parseInviteToken } from './inviteLink';

const STORAGE_KEY = 'pendingInviteToken';

/** The link itself expires after 14 days; the stored copy can't outlive it. */
export const PENDING_INVITE_TTL_MS = INVITE_LINK_TTL_DAYS * 24 * 60 * 60 * 1000;

export interface PendingInvite {
  token: string;
  /** ISO date the link was opened on this device. */
  savedAt: string;
}

/** Parses what's stored; null when it's missing, malformed or too old. */
export function parsePendingInvite(raw: string | null, now: number = Date.now()): PendingInvite | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const token = parseInviteToken(typeof record.token === 'string' ? record.token : null);
  if (!token || typeof record.savedAt !== 'string') return null;
  const savedAt = Date.parse(record.savedAt);
  if (Number.isNaN(savedAt)) return null;
  // Too old, or in the future (clock changed).
  if (now - savedAt > PENDING_INVITE_TTL_MS || savedAt - now > 60 * 1000) return null;
  return { token, savedAt: record.savedAt };
}

export async function savePendingInvite(token: string): Promise<void> {
  const pending: PendingInvite = { token, savedAt: new Date().toISOString() };
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch (error) {
    console.warn('Could not keep the invite link on this device:', error);
  }
}

/** The pending invite, or null. Removes it when it's expired or unreadable. */
export async function loadPendingInvite(): Promise<PendingInvite | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not read the pending invite:', error);
    return null;
  }
  const pending = parsePendingInvite(raw);
  if (raw && !pending) await clearPendingInvite();
  return pending;
}

/** Removes the pending invite; with a token, only if it's still that one. */
export async function clearPendingInvite(token?: string): Promise<void> {
  try {
    if (token) {
      const current = parsePendingInvite(await AsyncStorage.getItem(STORAGE_KEY));
      if (current && current.token !== token) return;
    }
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not clear the pending invite:', error);
  }
}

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

// Held for an email: the invite sent along with a sign-up that isn't confirmed yet. Signing up
// again with the same email and no new link sends it again (the newest link wins otherwise).
// Keyed by email so a different person on a shared phone never picks it up.
const HELD_KEY = 'pendingInviteForSignUp';

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Parses the held invite; null unless it is for this email and still within the link's lifetime. */
export function parseHeldInvite(raw: string | null, email: string, now: number = Date.now()): PendingInvite | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.email !== 'string' || normaliseEmail(record.email) !== normaliseEmail(email)) return null;
  return parsePendingInvite(JSON.stringify({ token: record.token, savedAt: record.savedAt }), now);
}

export async function saveHeldInvite(email: string, invite: PendingInvite): Promise<void> {
  try {
    await AsyncStorage.setItem(HELD_KEY, JSON.stringify({ email: normaliseEmail(email), ...invite }));
  } catch (error) {
    console.warn('Could not keep the invite for this sign-up:', error);
  }
}

export async function loadHeldInvite(email: string): Promise<PendingInvite | null> {
  try {
    return parseHeldInvite(await AsyncStorage.getItem(HELD_KEY), email);
  } catch (error) {
    console.warn('Could not read the held invite:', error);
    return null;
  }
}

export async function clearHeldInvite(): Promise<void> {
  try {
    await AsyncStorage.removeItem(HELD_KEY);
  } catch (error) {
    console.warn('Could not clear the held invite:', error);
  }
}

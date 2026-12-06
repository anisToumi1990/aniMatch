/**
 * "Start 2-week plan" before subscribing: the match + focus are kept on this device
 * (AsyncStorage = localStorage on web) while the user goes through the subscription
 * Checkout, so CoachingSection can start that plan once the subscription is active.
 * Cleared when the paywall is dismissed, Checkout is cancelled, or the plan is started.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CoachingFocus, isCoachingFocus } from './coaching';

const STORAGE_KEY = 'coachingPendingStart';

/** Long enough for Checkout + a slow webhook, short enough not to surprise anyone later. */
export const PENDING_COACHING_START_TTL_MS = 60 * 60 * 1000;

export interface PendingCoachingStart {
  userId: string;
  resultId: string;
  focus: CoachingFocus;
  /** ISO date "Start 2-week plan" was pressed. */
  savedAt: string;
}

/** Parses what's stored; null when it's missing, malformed, expired or set in the future. */
export function parsePendingCoachingStart(raw: string | null, now: number = Date.now()): PendingCoachingStart | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.userId !== 'string' || item.userId === '') return null;
  if (typeof item.resultId !== 'string' || item.resultId === '') return null;
  if (!isCoachingFocus(item.focus)) return null;
  if (typeof item.savedAt !== 'string') return null;
  const savedAt = Date.parse(item.savedAt);
  if (Number.isNaN(savedAt)) return null;
  if (now - savedAt > PENDING_COACHING_START_TTL_MS || savedAt - now > 60 * 1000) return null;
  return { userId: item.userId, resultId: item.resultId, focus: item.focus, savedAt: item.savedAt };
}

/** The pending start for this user + match, or null. */
export function matchPendingCoachingStart(
  pending: PendingCoachingStart | null,
  userId: string | null,
  resultId: string
): PendingCoachingStart | null {
  if (!pending || !userId) return null;
  return pending.userId === userId && pending.resultId === String(resultId) ? pending : null;
}

export async function savePendingCoachingStart(pending: PendingCoachingStart): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch (error) {
    console.warn('Could not save the pending coaching plan:', error);
  }
}

export async function loadPendingCoachingStart(): Promise<PendingCoachingStart | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not read the pending coaching plan:', error);
    return null;
  }
  const pending = parsePendingCoachingStart(raw);
  if (raw && !pending) await clearPendingCoachingStart();
  return pending;
}

export async function clearPendingCoachingStart(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not clear the pending coaching plan:', error);
  }
}

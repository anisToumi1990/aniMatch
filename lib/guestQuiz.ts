/**
 * Guest quiz: a quiz v2 result taken before signing in, kept on this device only
 * (AsyncStorage = localStorage on web) until the user signs up or logs in.
 * Nothing is written to Supabase before that; QuizContext saves it after sign-in.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QUIZ_V2_TRAITS, TraitScores } from './quizV2Scoring';
import type { QuizV2AnswerRecord } from './supabase/quizV2';

const STORAGE_KEY = 'guestQuizPendingResult';

/** A pending result is dropped after 7 days. */
export const PENDING_GUEST_RESULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface PendingGuestResult {
  auraId: number;
  answers: QuizV2AnswerRecord[];
  traitScores: TraitScores;
  /** ISO date the guest finished the quiz. */
  completedAt: string;
}

function isAnswerRecord(value: unknown): value is QuizV2AnswerRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return Number.isInteger(record.question_id) && Number.isInteger(record.option_id);
}

function isTraitScores(value: unknown): value is TraitScores {
  if (!value || typeof value !== 'object') return false;
  const scores = value as Record<string, unknown>;
  return QUIZ_V2_TRAITS.every(trait => typeof scores[trait] === 'number' && Number.isFinite(scores[trait]));
}

/** Checks an unknown value (stored JSON, or user metadata); null when malformed or older than 7 days. */
export function validatePendingGuestResult(value: unknown, now: number = Date.now()): PendingGuestResult | null {
  if (!value || typeof value !== 'object') return null;
  const result = value as Record<string, unknown>;

  if (!Number.isInteger(result.auraId)) return null;
  if (!Array.isArray(result.answers) || result.answers.length === 0 || !result.answers.every(isAnswerRecord)) return null;
  if (!isTraitScores(result.traitScores)) return null;
  if (typeof result.completedAt !== 'string') return null;

  const completedAt = Date.parse(result.completedAt);
  if (Number.isNaN(completedAt)) return null;
  if (isPendingGuestResultExpired(completedAt, now)) return null;

  return {
    auraId: result.auraId as number,
    answers: (result.answers as QuizV2AnswerRecord[]).map(a => ({ question_id: a.question_id, option_id: a.option_id })),
    traitScores: result.traitScores as TraitScores,
    completedAt: result.completedAt,
  };
}

/** Parses what's stored; null when it's missing, malformed or older than 7 days. */
export function parsePendingGuestResult(raw: string | null, now: number = Date.now()): PendingGuestResult | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  return validatePendingGuestResult(value, now);
}

export function isPendingGuestResultExpired(completedAt: number, now: number = Date.now()): boolean {
  // A date in the future (clock changed) counts as invalid too.
  return now - completedAt > PENDING_GUEST_RESULT_TTL_MS || completedAt - now > 60 * 1000;
}

export async function savePendingGuestResult(result: PendingGuestResult): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(result));
}

/** The pending result, or null. Removes it when it's expired or unreadable. */
export async function loadPendingGuestResult(): Promise<PendingGuestResult | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not read the guest quiz result:', error);
    return null;
  }
  const result = parsePendingGuestResult(raw);
  if (raw && !result) await clearPendingGuestResult();
  return result;
}

export async function clearPendingGuestResult(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not clear the guest quiz result:', error);
  }
}

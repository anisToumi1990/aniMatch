import { PendingGuestResult } from '../guestQuiz';
import {
  PENDING_QUIZ_METADATA_KEY,
  buildSignUpMetadata,
  decidePendingQuiz,
  readPendingQuizMetadata,
} from '../pendingQuiz';
import { QUIZ_V2_MAIN_QUESTION_COUNT, QUIZ_V2_TRAITS } from '../quizV2Scoring';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const NOW = Date.parse('2026-12-23T12:00:00Z');

function makeResult(auraId: number, completedAt = '2026-12-23T10:00:00Z'): PendingGuestResult {
  return {
    auraId,
    answers: [
      { question_id: 1, option_id: 11 },
      { question_id: 2, option_id: 22 },
    ],
    traitScores: { social: 50, curiosity: 60, organization: 70, kindness: 80, chill: 90 },
    completedAt,
  };
}

/** What Supabase hands back in user.user_metadata after a sign-up with buildSignUpMetadata. */
function metadataOf(result: PendingGuestResult | null) {
  return JSON.parse(JSON.stringify(buildSignUpMetadata('Ana', result)));
}

describe('sign-up metadata', () => {
  it('stores the quiz next to the name, and nothing when there is no quiz', () => {
    const data = buildSignUpMetadata('Ana', makeResult(3));
    expect(data.full_name).toBe('Ana');
    expect(data[PENDING_QUIZ_METADATA_KEY]).toMatchObject({ auraId: 3 });
    expect(buildSignUpMetadata('Ana', null)).toEqual({ full_name: 'Ana' });
  });

  it('round-trips through metadata', () => {
    const result = makeResult(3);
    const reading = readPendingQuizMetadata(metadataOf(result), NOW);
    expect(reading).toEqual({ hasEntry: true, result });
  });

  it('flags a malformed or expired entry, so it still gets cleared', () => {
    expect(readPendingQuizMetadata({ pending_quiz: { auraId: 'x' } }, NOW)).toEqual({ hasEntry: true, result: null });
    const old = makeResult(3, '2026-12-01T10:00:00Z');
    expect(readPendingQuizMetadata(metadataOf(old), NOW)).toEqual({ hasEntry: true, result: null });
  });

  it('reads no entry from empty or missing metadata (and a cleared null)', () => {
    expect(readPendingQuizMetadata(undefined, NOW)).toEqual({ hasEntry: false, result: null });
    expect(readPendingQuizMetadata({ full_name: 'Ana' }, NOW)).toEqual({ hasEntry: false, result: null });
    expect(readPendingQuizMetadata({ pending_quiz: null }, NOW)).toEqual({ hasEntry: false, result: null });
  });
});

describe('decidePendingQuiz: priority rule', () => {
  const mine = makeResult(3);
  const leftover = makeResult(9, '2026-12-23T09:00:00Z');

  it('metadata wins over a local result', () => {
    const decision = decidePendingQuiz({
      metadata: readPendingQuizMetadata(metadataOf(mine), NOW),
      local: leftover,
      hasExistingResult: false,
    });
    expect(decision).toEqual({ action: 'save', source: 'metadata', result: mine });
  });

  it('uses the local result only when the account carries nothing', () => {
    const decision = decidePendingQuiz({
      metadata: readPendingQuizMetadata({ full_name: 'Ana' }, NOW),
      local: leftover,
      hasExistingResult: false,
    });
    expect(decision).toEqual({ action: 'save', source: 'local', result: leftover });
  });

  it('does nothing without any pending result', () => {
    expect(
      decidePendingQuiz({ metadata: { hasEntry: false, result: null }, local: null, hasExistingResult: false })
    ).toEqual({ action: 'none' });
  });

  it('never overwrites an existing result from metadata, and does not ask', () => {
    const decision = decidePendingQuiz({
      metadata: readPendingQuizMetadata(metadataOf(mine), NOW),
      local: null,
      hasExistingResult: true,
    });
    expect(decision).toEqual({ action: 'discard', source: 'metadata' });
  });

  it('asks before replacing an existing result with one from this device', () => {
    expect(
      decidePendingQuiz({ metadata: { hasEntry: false, result: null }, local: leftover, hasExistingResult: true })
    ).toEqual({ action: 'ask', source: 'local', result: leftover });
  });
});

describe('decidePendingQuiz: shared device', () => {
  const friendLeftover = makeResult(9, '2026-12-23T09:00:00Z');

  it('Ana signs up without a quiz on a phone where a friend left a local result: it is saved only as the documented fallback, never over her own metadata entry', () => {
    // Ana took the quiz herself: her metadata wins, the friend's local copy is ignored.
    const anaQuiz = makeResult(3);
    const decision = decidePendingQuiz({
      metadata: readPendingQuizMetadata(metadataOf(anaQuiz), NOW),
      local: friendLeftover,
      hasExistingResult: false,
    });
    expect(decision).toMatchObject({ action: 'save', source: 'metadata' });
    expect((decision as { result: PendingGuestResult }).result.auraId).toBe(3);
  });

  it('an unusable metadata entry never falls back to the local copy of someone else', () => {
    const decision = decidePendingQuiz({
      metadata: readPendingQuizMetadata({ pending_quiz: { auraId: 'broken' } }, NOW),
      local: friendLeftover,
      hasExistingResult: false,
    });
    expect(decision).toEqual({ action: 'discard', source: 'metadata' });
  });

  it('an existing account on the shared phone is asked, not overwritten, about a leftover local result', () => {
    const decision = decidePendingQuiz({
      metadata: { hasEntry: false, result: null },
      local: friendLeftover,
      hasExistingResult: true,
    });
    expect(decision.action).toBe('ask');
  });
});

describe('sign-up clears the local copy only on success (AuthContext.signUp rules)', () => {
  // classifySignUp decides it; signUp clears local for needsEmailConfirmation / signedIn only.
  const { classifySignUp } = jest.requireActual('../signUpFlow') as typeof import('../signUpFlow');
  const clearsLocal = (outcome: ReturnType<typeof classifySignUp>) =>
    outcome === 'needsEmailConfirmation' || outcome === 'signedIn';

  it('clears after a sign-up that stored the quiz', () => {
    expect(clearsLocal(classifySignUp({ error: null, user: { identities: [{}] }, session: null }))).toBe(true);
  });
  it('keeps it when the email already exists or sign-up fails', () => {
    expect(clearsLocal(classifySignUp({ error: null, user: { identities: [] }, session: null }))).toBe(false);
    expect(clearsLocal(classifySignUp({ error: { message: 'boom' }, user: null, session: null }))).toBe(false);
  });
});

describe('question count', () => {
  it('is 3 per trait, 15 in all', () => {
    expect(QUIZ_V2_MAIN_QUESTION_COUNT).toBe(15);
    expect(QUIZ_V2_MAIN_QUESTION_COUNT).toBe(QUIZ_V2_TRAITS.length * 3);
  });
});

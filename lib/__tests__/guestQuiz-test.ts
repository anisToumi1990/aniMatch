import { AnimalTraitProfile, QUIZ_V2_TRAITS, QuizV2Trait, TraitScores, evaluateQuizV2, roundTraitScores } from '../quizV2Scoring';
import {
  EMPTY_QUIZ_V2_SESSION,
  QuizV2SessionState,
  getAnswerRecords,
  getQuizV2Outcome,
  getScoredAnswers,
  quizV2SessionReducer as reduce,
} from '../quizV2Session';
import { PENDING_GUEST_RESULT_TTL_MS, PendingGuestResult, parsePendingGuestResult } from '../guestQuiz';
import type { QuizV2Question } from '../supabase/quizV2';

// lib/guestQuiz.ts imports AsyncStorage (jest hoists this above the imports).
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

/** 3 main questions per trait (ids 1-15) + 1 tie-breaker per trait (ids 16-20); option id = q*10 + (4 - points). */
function buildQuestions(): QuizV2Question[] {
  const question = (id: number, trait: QuizV2Trait, isTiebreaker: boolean): QuizV2Question => ({
    id,
    trait,
    text: `Question ${id}`,
    isTiebreaker,
    sortOrder: id,
    options: [3, 2, 1, 0].map(points => ({ id: id * 10 + (4 - points), text: `${points} points`, points })),
  });
  const main = QUIZ_V2_TRAITS.flatMap((trait, t) => [1, 2, 3].map(n => question(t * 3 + n, trait, false)));
  const tieBreakers = QUIZ_V2_TRAITS.map((trait, t) => question(16 + t, trait, true));
  return [...main, ...tieBreakers];
}

function profile(auraId: number, overrides: Partial<TraitScores>, base = 66.7): AnimalTraitProfile {
  const scores = Object.fromEntries(QUIZ_V2_TRAITS.map(trait => [trait, base])) as TraitScores;
  return { auraId, scores: { ...scores, ...overrides } };
}

function loaded(profiles: AnimalTraitProfile[]): QuizV2SessionState {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return reduce(EMPTY_QUIZ_V2_SESSION, { type: 'loaded', questions: buildQuestions(), profiles, random });
}

/** Answers every unanswered step with the option worth `points`. */
function answerAll(state: QuizV2SessionState, points: number): QuizV2SessionState {
  return state.steps.reduce((current, step) => {
    if (current.answers[step.questionId] !== undefined) return current;
    const option = step.options.find(o => o.points === points)!;
    return reduce(current, { type: 'select', questionId: step.questionId, optionId: option.id });
  }, state);
}

describe('getQuizV2Outcome (shared by the signed-in and guest quiz)', () => {
  it('is incomplete until every step is answered', () => {
    expect(getQuizV2Outcome(loaded([profile(1, {})]))).toEqual({ status: 'incomplete' });
  });

  it('gives the same aura, answers and rounded scores as evaluateQuizV2', () => {
    const profiles = [profile(1, {}), profile(2, {}, 0), profile(3, {}, 100)];
    const state = answerAll(loaded(profiles), 2);
    const evaluation = evaluateQuizV2(getScoredAnswers(state), profiles);

    const outcome = getQuizV2Outcome(state);
    expect(evaluation.status).toBe('done');
    expect(outcome).toEqual({
      status: 'done',
      auraId: evaluation.ranking[0].auraId,
      answers: getAnswerRecords(state),
      traitScores: roundTraitScores(evaluation.traitScores),
    });
    expect(outcome.status === 'done' && outcome.auraId).toBe(1);
    expect(outcome.status === 'done' && outcome.answers).toHaveLength(15);
  });

  it('asks a tie-breaker on a near tie, then settles it with the tie-breaker answer', () => {
    // Same distance from both after the main questions; they differ only on social.
    const profiles = [profile(1, { social: 76.7 }), profile(2, { social: 56.7 })];
    let state = answerAll(loaded(profiles), 2);

    expect(getQuizV2Outcome(state)).toEqual({ status: 'needsTieBreaker', trait: 'social' });

    state = reduce(state, { type: 'addTieBreaker', trait: 'social' });
    state = answerAll(state, 3);
    const outcome = getQuizV2Outcome(state);
    expect(outcome.status).toBe('done');
    if (outcome.status !== 'done') return;
    expect(outcome.auraId).toBe(1);
    expect(outcome.traitScores.social).toBe(75);
    expect(outcome.answers).toHaveLength(16);
    expect(outcome.answers[15]).toEqual({ question_id: 16, option_id: 161 });
  });
});

describe('parsePendingGuestResult', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const result: PendingGuestResult = {
    auraId: 4,
    answers: [{ question_id: 1, option_id: 11 }],
    traitScores: { social: 50, curiosity: 66.7, organization: 33.3, kindness: 100, chill: 0 },
    completedAt: '2026-12-01T12:00:00.000Z',
  };

  it('reads back a saved result', () => {
    expect(parsePendingGuestResult(JSON.stringify(result), now)).toEqual(result);
  });

  it('expires after 7 days', () => {
    const justInTime = new Date(now - PENDING_GUEST_RESULT_TTL_MS + 1000).toISOString();
    const expired = new Date(now - PENDING_GUEST_RESULT_TTL_MS - 1000).toISOString();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, completedAt: justInTime }), now)).not.toBeNull();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, completedAt: expired }), now)).toBeNull();
  });

  it('rejects a date in the future', () => {
    const future = new Date(now + 60 * 60 * 1000).toISOString();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, completedAt: future }), now)).toBeNull();
  });

  it('rejects missing or malformed data', () => {
    expect(parsePendingGuestResult(null, now)).toBeNull();
    expect(parsePendingGuestResult('not json', now)).toBeNull();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, auraId: '4' }), now)).toBeNull();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, answers: [] }), now)).toBeNull();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, answers: [{ question_id: 1 }] }), now)).toBeNull();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, traitScores: { social: 50 } }), now)).toBeNull();
    expect(parsePendingGuestResult(JSON.stringify({ ...result, completedAt: 'yesterday' }), now)).toBeNull();
  });
});

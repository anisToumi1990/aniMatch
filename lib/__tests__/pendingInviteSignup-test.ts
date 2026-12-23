import { buildSignUpMetadata } from '../pendingQuiz';
import { getInviteProblem, isFinalClaimStatus } from '../inviteLink';
import { PendingInvite, parseHeldInvite } from '../pendingInvite';
import {
  LOCAL_INVITE_FALLBACK_MAX_AGE_MS,
  PENDING_INVITE_METADATA_KEY,
  buildPendingInviteMetadata,
  chooseInviteForSignUp,
  decidePendingInvite,
  readPendingInviteMetadata,
} from '../pendingInviteSignup';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const NOW = Date.parse('2026-12-23T12:00:00Z');
const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);

function invite(token: string, savedAt: string): PendingInvite {
  return { token, savedAt };
}
const justNow = (token: string) => invite(token, new Date(NOW - 5 * 60 * 1000).toISOString());
const leftover = (token: string) => invite(token, new Date(NOW - 3 * 60 * 60 * 1000).toISOString());

/** What Supabase hands back as user.user_metadata after sign-up with buildSignUpMetadata. */
const metadataOf = (inv: PendingInvite | null) => JSON.parse(JSON.stringify(buildSignUpMetadata('Ana', null, inv)));

describe('sign-up metadata', () => {
  it('carries the invite next to the name, and the quiz key is independent', () => {
    const data = buildSignUpMetadata('Ana', null, justNow(TOKEN_A));
    expect(data.full_name).toBe('Ana');
    expect(data[PENDING_INVITE_METADATA_KEY]).toEqual({ token: TOKEN_A, savedAt: justNow(TOKEN_A).savedAt });
    expect(PENDING_INVITE_METADATA_KEY in buildSignUpMetadata('Ana', null)).toBe(false);
    expect(buildPendingInviteMetadata(null)).toEqual({});
  });

  it('reads the token back, and flags a broken entry so it still gets cleared', () => {
    expect(readPendingInviteMetadata(metadataOf(justNow(TOKEN_A)))).toEqual({ hasEntry: true, token: TOKEN_A });
    expect(readPendingInviteMetadata({ pending_invite: { token: 'not-a-token' } })).toEqual({ hasEntry: true, token: null });
    expect(readPendingInviteMetadata({ pending_invite: 'junk' })).toEqual({ hasEntry: true, token: null });
    expect(readPendingInviteMetadata({ full_name: 'Ana' })).toEqual({ hasEntry: false, token: null });
    expect(readPendingInviteMetadata({ pending_invite: null })).toEqual({ hasEntry: false, token: null });
    expect(readPendingInviteMetadata(undefined)).toEqual({ hasEntry: false, token: null });
  });

  it('keeps an old link in the account: the server, not the client, says "expired"', () => {
    const old = invite(TOKEN_A, '2026-10-01T10:00:00Z');
    expect(decidePendingInvite({ metadata: readPendingInviteMetadata(metadataOf(old)), local: null, now: NOW })).toEqual({
      action: 'claim',
      source: 'metadata',
      token: TOKEN_A,
    });
  });
});

describe('decidePendingInvite: metadata first, device copy only as a fallback', () => {
  it('metadata wins over a local token', () => {
    const decision = decidePendingInvite({
      metadata: readPendingInviteMetadata(metadataOf(justNow(TOKEN_A))),
      local: justNow(TOKEN_B),
      now: NOW,
    });
    expect(decision).toEqual({ action: 'claim', source: 'metadata', token: TOKEN_A });
  });

  it('uses a fresh local token when the account carries none (log in, Google / Apple)', () => {
    expect(
      decidePendingInvite({ metadata: { hasEntry: false, token: null }, local: justNow(TOKEN_B), now: NOW })
    ).toEqual({ action: 'claim', source: 'local', token: TOKEN_B });
  });

  it('does nothing without any token', () => {
    expect(decidePendingInvite({ metadata: { hasEntry: false, token: null }, local: null, now: NOW })).toEqual({ action: 'none' });
  });
});

describe('decidePendingInvite: shared phone', () => {
  it('a leftover local token (opened hours ago) never connects another account', () => {
    expect(
      decidePendingInvite({ metadata: { hasEntry: false, token: null }, local: leftover(TOKEN_A), now: NOW })
    ).toEqual({ action: 'none' });
    const edge = invite(TOKEN_A, new Date(NOW - LOCAL_INVITE_FALLBACK_MAX_AGE_MS - 1000).toISOString());
    expect(decidePendingInvite({ metadata: { hasEntry: false, token: null }, local: edge, now: NOW })).toEqual({ action: 'none' });
  });

  it('a clock-skewed token from the future is ignored too', () => {
    const future = invite(TOKEN_A, new Date(NOW + 10 * 60 * 1000).toISOString());
    expect(decidePendingInvite({ metadata: { hasEntry: false, token: null }, local: future, now: NOW })).toEqual({ action: 'none' });
  });

  it("an account with its own (even broken) entry never falls back to the phone's token", () => {
    const broken = readPendingInviteMetadata({ pending_invite: { token: 'broken' } });
    expect(decidePendingInvite({ metadata: broken, local: justNow(TOKEN_B), now: NOW })).toEqual({ action: 'discard' });
  });

  it("the token held for one email is never used for another person's sign-up", () => {
    const raw = JSON.stringify({ email: 'ana@example.com', ...justNow(TOKEN_A) });
    expect(parseHeldInvite(raw, 'ana@example.com', NOW)).toEqual(justNow(TOKEN_A));
    expect(parseHeldInvite(raw, ' ANA@example.com ', NOW)).toEqual(justNow(TOKEN_A));
    expect(parseHeldInvite(raw, 'ben@example.com', NOW)).toBeNull();
    expect(parseHeldInvite(null, 'ana@example.com', NOW)).toBeNull();
    expect(parseHeldInvite('{broken', 'ana@example.com', NOW)).toBeNull();
  });
});

describe('signing up again before confirming', () => {
  const earlier = invite(TOKEN_A, new Date(NOW - 2 * 60 * 60 * 1000).toISOString());
  const newer = justNow(TOKEN_B);

  it('the newest invite wins', () => {
    expect(chooseInviteForSignUp({ local: newer, held: earlier })).toEqual(newer);
    expect(chooseInviteForSignUp({ local: earlier, held: newer })).toEqual(newer);
  });

  it('without a new invite the earlier one is kept', () => {
    expect(chooseInviteForSignUp({ local: null, held: earlier })).toEqual(earlier);
  });

  it('a first sign-up uses the link opened now; no link at all means none', () => {
    expect(chooseInviteForSignUp({ local: newer, held: null })).toEqual(newer);
    expect(chooseInviteForSignUp({ local: null, held: null })).toBeNull();
  });
});

describe('expired, used or own invite: a clear message, and nothing blocks sign-in', () => {
  it.each(['expired', 'used', 'own_invite', 'not_found', 'already_matched'] as const)(
    '%s has a message, is final (the token is dropped) and is only a message',
    status => {
      const problem = getInviteProblem(status, 'Sam');
      expect(problem).not.toBeNull();
      expect(problem?.title.length).toBeGreaterThan(0);
      expect(problem?.message.length).toBeGreaterThan(0);
      expect(isFinalClaimStatus(status)).toBe(true);
    }
  );

  it('an unconfirmed email is the only claim result that keeps the token', () => {
    expect(isFinalClaimStatus('email_not_confirmed')).toBe(false);
  });
});

describe('order: quiz result first, then the invite', () => {
  const read = (path: string) => require('fs').readFileSync(require('path').join(__dirname, '../..', path), 'utf8') as string;

  it('the claimer waits until QuizContext has saved or dropped the pending quiz', () => {
    const claimer = read('components/invite/PendingInviteClaimer.tsx');
    expect(claimer).toContain('isSignInSettled');
    expect(claimer.indexOf('!isSignInSettled')).toBeGreaterThan(-1);
    expect(claimer.indexOf('!isSignInSettled')).toBeLessThan(claimer.indexOf('claimInvite(decision.token)'));
  });

  it('QuizContext settles only after the save has finished (.finally of the whole sign-in chain)', () => {
    const quiz = read('context/QuizContext.tsx');
    const save = quiz.indexOf('await saveQuizResult(userId, auraId, answers, traitScores);');
    const settle = quiz.indexOf('setSettledKey(`${userId}:${isEmailConfirmed}`)');
    expect(save).toBeGreaterThan(-1);
    expect(settle).toBeGreaterThan(save);
  });
});

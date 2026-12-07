import {
  buildInviteShareMessage,
  buildInviteUrl,
  getClaimDestination,
  getInviteProblem,
  isFinalClaimStatus,
  parseInviteClaimResult,
  parseInvitePreview,
  parseInviteToken,
} from '../inviteLink';
import { PENDING_INVITE_TTL_MS, parsePendingInvite } from '../pendingInvite';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const TOKEN = 'ab'.repeat(32);
const INVITER = '11111111-1111-1111-1111-111111111111';

describe('parseInviteToken', () => {
  it('accepts 64 hex characters, case-insensitively and trimmed', () => {
    expect(parseInviteToken(TOKEN)).toBe(TOKEN);
    expect(parseInviteToken(` ${TOKEN.toUpperCase()} `)).toBe(TOKEN);
    expect(parseInviteToken([TOKEN, 'other'])).toBe(TOKEN);
  });

  it('rejects anything else', () => {
    expect(parseInviteToken(undefined)).toBeNull();
    expect(parseInviteToken('')).toBeNull();
    expect(parseInviteToken('123')).toBeNull();
    expect(parseInviteToken(TOKEN.slice(1))).toBeNull();
    expect(parseInviteToken(`${TOKEN.slice(1)}z`)).toBeNull();
  });
});

describe('buildInviteUrl / buildInviteShareMessage', () => {
  it('builds the static /invite?t= route', () => {
    expect(buildInviteUrl('https://animatch-df5b1.web.app/', TOKEN)).toBe(
      `https://animatch-df5b1.web.app/invite?t=${TOKEN}`
    );
  });

  it('uses the agreed message', () => {
    expect(buildInviteShareMessage('Lina', 'https://x/invite?t=1')).toBe(
      'Lina invited you to see how you two match on AniMatch Aura: https://x/invite?t=1'
    );
  });
});

describe('parseInvitePreview', () => {
  it('reads a valid preview', () => {
    expect(
      parseInvitePreview({ status: 'valid', inviter_first_name: 'Lina', relationship_type: 'business_partner' })
    ).toEqual({ status: 'valid', inviterFirstName: 'Lina', relationshipType: 'business_partner' });
  });

  it('treats unknown shapes as not_found and never shows a name for not_found', () => {
    expect(parseInvitePreview(null).status).toBe('not_found');
    expect(parseInvitePreview({ status: 'weird' }).status).toBe('not_found');
    expect(parseInvitePreview({ status: 'not_found', inviter_first_name: 'X' }).inviterFirstName).toBeNull();
  });

  it('drops unknown relationship types', () => {
    expect(parseInvitePreview({ status: 'valid', relationship_type: 'enemy' }).relationshipType).toBeNull();
  });
});

describe('parseInviteClaimResult', () => {
  it('reads a claim', () => {
    expect(
      parseInviteClaimResult({
        status: 'claimed',
        inviter_first_name: 'Lina',
        inviter_user_id: INVITER,
        relationship_type: 'lover',
        compatibility_result_id: 42,
        has_quiz_result: true,
      })
    ).toEqual({
      status: 'claimed',
      inviterFirstName: 'Lina',
      inviterUserId: INVITER,
      relationshipType: 'lover',
      compatibilityResultId: 42,
      hasQuizResult: true,
    });
  });

  it('throws on an unknown status (retried later)', () => {
    expect(() => parseInviteClaimResult({ status: 'nope' })).toThrow();
    expect(() => parseInviteClaimResult(null)).toThrow();
  });
});

describe('isFinalClaimStatus', () => {
  it('keeps the link only while the email is not confirmed', () => {
    expect(isFinalClaimStatus('email_not_confirmed')).toBe(false);
    for (const status of ['claimed', 'expired', 'used', 'not_found', 'own_invite', 'already_matched'] as const) {
      expect(isFinalClaimStatus(status)).toBe(true);
    }
  });
});

describe('getClaimDestination', () => {
  const base = {
    status: 'claimed' as const,
    inviterFirstName: 'Lina',
    inviterUserId: INVITER,
    relationshipType: 'family' as const,
    compatibilityResultId: null,
    hasQuizResult: true,
  };

  it('opens the quiz when the claimer has no result yet', () => {
    expect(getClaimDestination({ ...base, hasQuizResult: false })).toEqual({ pathname: '/quiz' });
  });

  it('opens the match by id when it exists', () => {
    expect(getClaimDestination({ ...base, compatibilityResultId: 7 })).toEqual({
      pathname: '/compatibility',
      params: { resultId: '7' },
    });
  });

  it('falls back to the person + type', () => {
    expect(getClaimDestination(base)).toEqual({
      pathname: '/compatibility',
      params: { withUser: INVITER, relationshipType: 'family' },
    });
  });
});

describe('getInviteProblem', () => {
  it('has friendly copy for every unusable state, none for valid / claimed', () => {
    expect(getInviteProblem('valid', 'Lina')).toBeNull();
    expect(getInviteProblem('claimed', 'Lina')).toBeNull();
    for (const status of ['expired', 'used', 'not_found', 'own_invite', 'already_matched', 'email_not_confirmed'] as const) {
      const problem = getInviteProblem(status, 'Lina');
      expect(problem?.title).toBeTruthy();
      expect(problem?.message).toBeTruthy();
    }
    expect(getInviteProblem('expired', 'Lina')?.message).toContain('Ask Lina');
    expect(getInviteProblem('expired', null)?.message).toContain('Ask them');
  });
});

describe('parsePendingInvite', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');

  it('reads a fresh token', () => {
    const raw = JSON.stringify({ token: TOKEN, savedAt: '2026-12-07T11:00:00Z' });
    expect(parsePendingInvite(raw, now)).toEqual({ token: TOKEN, savedAt: '2026-12-07T11:00:00Z' });
  });

  it('drops missing, malformed, expired and future entries', () => {
    expect(parsePendingInvite(null, now)).toBeNull();
    expect(parsePendingInvite('{', now)).toBeNull();
    expect(parsePendingInvite(JSON.stringify({ token: 'x', savedAt: '2026-12-07T11:00:00Z' }), now)).toBeNull();
    const old = new Date(now - PENDING_INVITE_TTL_MS - 1000).toISOString();
    expect(parsePendingInvite(JSON.stringify({ token: TOKEN, savedAt: old }), now)).toBeNull();
    const future = new Date(now + 5 * 60 * 1000).toISOString();
    expect(parsePendingInvite(JSON.stringify({ token: TOKEN, savedAt: future }), now)).toBeNull();
  });
});

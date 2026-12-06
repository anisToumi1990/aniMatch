import {
  PENDING_COACHING_START_TTL_MS,
  PendingCoachingStart,
  matchPendingCoachingStart,
  parsePendingCoachingStart,
} from '../coachingPendingStart';
import { COACHING_FOCUSES } from '../coaching';

// lib/coachingPendingStart.ts imports AsyncStorage (jest hoists this above the imports).
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const NOW = Date.parse('2026-12-06T12:00:00Z');
const pending: PendingCoachingStart = {
  userId: 'user-1',
  resultId: '42',
  focus: COACHING_FOCUSES[0],
  savedAt: new Date(NOW - 5 * 60 * 1000).toISOString(),
};

describe('parsePendingCoachingStart', () => {
  it('reads a valid pending start', () => {
    expect(parsePendingCoachingStart(JSON.stringify(pending), NOW)).toEqual(pending);
  });

  it('rejects missing, malformed or unknown values', () => {
    expect(parsePendingCoachingStart(null, NOW)).toBeNull();
    expect(parsePendingCoachingStart('not json', NOW)).toBeNull();
    expect(parsePendingCoachingStart('[]', NOW)).toBeNull();
    expect(parsePendingCoachingStart(JSON.stringify({ ...pending, focus: 'astrology' }), NOW)).toBeNull();
    expect(parsePendingCoachingStart(JSON.stringify({ ...pending, resultId: 42 }), NOW)).toBeNull();
    expect(parsePendingCoachingStart(JSON.stringify({ ...pending, userId: '' }), NOW)).toBeNull();
    expect(parsePendingCoachingStart(JSON.stringify({ ...pending, savedAt: 'yesterday-ish' }), NOW)).toBeNull();
  });

  it('expires after the TTL and rejects dates in the future', () => {
    const old = { ...pending, savedAt: new Date(NOW - PENDING_COACHING_START_TTL_MS - 1).toISOString() };
    const future = { ...pending, savedAt: new Date(NOW + 5 * 60 * 1000).toISOString() };
    expect(parsePendingCoachingStart(JSON.stringify(old), NOW)).toBeNull();
    expect(parsePendingCoachingStart(JSON.stringify(future), NOW)).toBeNull();
  });
});

describe('matchPendingCoachingStart', () => {
  it('only matches the same user and match', () => {
    expect(matchPendingCoachingStart(pending, 'user-1', '42')).toBe(pending);
    expect(matchPendingCoachingStart(pending, 'user-2', '42')).toBeNull();
    expect(matchPendingCoachingStart(pending, 'user-1', '43')).toBeNull();
    expect(matchPendingCoachingStart(pending, null, '42')).toBeNull();
    expect(matchPendingCoachingStart(null, 'user-1', '42')).toBeNull();
  });
});

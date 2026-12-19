import fixture from './fixtures/coaching-fixture.json';
import library from '../../supabase/content/coaching/library.json';
import {
  COACHING_FOCUSES,
  COACHING_PLAN_DAYS,
  coachingActionPosition,
  coachingCheckinWeek,
  coachingDayInfo,
  coachingStreak,
  feedbackLevel,
  fillCoachingText,
  parseCoachingOverview,
  parseCoachingPlanState,
  parseCoachingToday,
  possessiveName,
  suggestCoachingFocuses,
} from '../coaching';
import { AreaScores, RelationshipType } from '../compatibilityV2';
import { TraitScores } from '../quizV2Scoring';

// Same cases as supabase/migrations/20261206100300_coaching_check.sql (scripts/coaching-build.js).
describe('coaching fixture', () => {
  it.each(fixture.suggestions.map(item => [item.name, item] as const))('suggestions: %s', (_name, item) => {
    expect(
      suggestCoachingFocuses(
        item.me as TraitScores,
        item.them as TraitScores,
        item.areas as AreaScores | null,
        item.type as RelationshipType
      )
    ).toEqual(item.expected);
  });

  it('action positions', () => {
    for (const item of fixture.positions) {
      expect(item.days.map((_, day) => coachingActionPosition(item.seed, day, item.n))).toEqual(item.days);
    }
  });

  it.each(fixture.streaks.map(item => [item.name, item] as const))('streak: %s', (_name, item) => {
    expect(coachingStreak(item.done, item.day)).toBe(item.expected);
  });

  it.each(fixture.checkins.map(item => [item.name, item] as const))('check-in: %s', (_name, item) => {
    expect(coachingCheckinWeek(item.day, item.answered)).toEqual(item.expected);
  });

  it.each(fixture.fills.map(item => [item.name, item] as const))('fill: %s', (_name, item) => {
    expect(fillCoachingText(item.text, item.personName, item.focus)).toBe(item.expected);
  });
});

describe('possessiveName', () => {
  it('adds \'s, or just \' after an s', () => {
    expect(possessiveName('Bibo')).toBe("Bibo's");
    expect(possessiveName('James')).toBe("James'");
    expect(possessiveName('Chris')).toBe("Chris'");
    expect(possessiveName('Ines')).toBe("Ines'");
    expect(possessiveName('')).toBe('');
  });
});

describe('coachingActionPosition', () => {
  it('never repeats within a pool and covers all of it', () => {
    for (const seed of [0, 3, 17, 123456, 999999]) {
      for (let block = 0; block < 3; block += 1) {
        const days = Array.from({ length: 14 }, (_, r) => coachingActionPosition(seed, block * 14 + r, 14));
        expect(new Set(days).size).toBe(14);
        expect(Math.min(...days)).toBe(1);
        expect(Math.max(...days)).toBe(14);
      }
    }
  });

  it('is the same for the same day', () => {
    expect(coachingActionPosition(42, 5, 14)).toBe(coachingActionPosition(42, 5, 14));
  });
});

describe('coachingDayInfo', () => {
  it('counts days within the 14-day cycle', () => {
    expect(coachingDayInfo(0)).toEqual({ day: 1, cycle: 1 });
    expect(coachingDayInfo(13)).toEqual({ day: 14, cycle: 1 });
    expect(coachingDayInfo(14)).toEqual({ day: 1, cycle: 2 });
  });
});

describe('content library', () => {
  it('has a full pool for every focus and relationship type', () => {
    expect(Object.keys(library.focuses)).toEqual([...COACHING_FOCUSES]);
    for (const focus of COACHING_FOCUSES) {
      for (const type of ['lover', 'business_partner', 'family'] as const) {
        expect(library.focuses[focus].actions[type].length).toBeGreaterThanOrEqual(COACHING_PLAN_DAYS);
      }
    }
  });
});

describe('content placeholders', () => {
  it('actions only use {name} and {name_possessive}', () => {
    for (const focus of COACHING_FOCUSES) {
      for (const type of ['lover', 'business_partner', 'family'] as const) {
        for (const [action] of library.focuses[focus].actions[type]) {
          const tokens = action.match(/\{[^}]*\}/g) ?? [];
          for (const token of tokens) expect(['{name}', '{name_possessive}']).toContain(token);
        }
      }
    }
  });
});

describe('feedbackLevel', () => {
  it('maps 1-2 / 3 / 4-5', () => {
    expect([1, 2, 3, 4, 5].map(feedbackLevel)).toEqual(['low', 'low', 'mid', 'high', 'high']);
  });
});

const PLAN = {
  plan_id: 7,
  result_id: 12,
  name: 'Sam',
  relationship_type: 'lover',
  focus: 'conflict',
  focus_label: 'Handling conflict',
  started_on: '2026-12-01',
  day: 6,
  cycle: 1,
  plan_days: 14,
  action: { id: 'conflict.lover.03', text: 'Do a thing with Sam.', why: 'Because.' },
  today_outcome: null,
  streak: 2,
  done_in_cycle: 4,
  ratings: [{ week: 1, rating: 4 }],
  checkin: null,
};

describe('parsers', () => {
  it('reads a plan', () => {
    expect(parseCoachingPlanState(PLAN)).toMatchObject({ planId: 7, resultId: 12, focus: 'conflict', streak: 2, ratings: [{ week: 1, rating: 4 }] });
  });

  it('rejects an unknown focus or outcome', () => {
    expect(parseCoachingPlanState({ ...PLAN, focus: 'zodiac' })).toBeNull();
    expect(parseCoachingPlanState({ ...PLAN, today_outcome: 'maybe' })).toBeNull();
  });

  it('reads an end-of-cycle check-in', () => {
    const checkin = {
      week: 2,
      is_end_of_cycle: true,
      question: 'How did handling conflict go with Sam this week?',
      scale: ['1', '2', '3', '4', '5'],
      keep: 'Keep focus',
      switch: 'Switch focus',
      feedback: { low: 'a', mid: 'b', high: 'c' },
      end: { title: 't', body: 'b', keep: 'k', keep_hint: 'kh', switch: 's', switch_hint: 'sh', stop: 'x', stop_hint: 'xh' },
    };
    const plan = parseCoachingPlanState({ ...PLAN, checkin });
    expect(plan?.checkin).toMatchObject({ week: 2, isEndOfCycle: true, end: { keepHint: 'kh' } });
  });

  it('reads the overview and today', () => {
    const overview = parseCoachingOverview({
      is_subscribed: true,
      is_unlocked: true,
      suggestions: [{ focus: 'planning', label: 'Planning', blurb: 'B', reason: 'R' }],
      focuses: [{ focus: 'planning', label: 'Planning', blurb: 'B' }],
      plan: null,
    });
    expect(overview).toMatchObject({ isSubscribed: true, suggestions: [{ focus: 'planning', reason: 'R' }], plan: null });
    expect(parseCoachingToday({ is_subscribed: true, plans: [PLAN, { nope: 1 }] }).plans).toHaveLength(1);
    expect(parseCoachingToday(null)).toEqual({ isSubscribed: false, plans: [] });
  });
});

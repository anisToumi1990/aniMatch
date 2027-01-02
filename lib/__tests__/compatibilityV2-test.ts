import fixture from './fixtures/compatibilityV2-fixture.json';
import {
  AreaScores,
  COMPATIBILITY_AREAS,
  DEFAULT_COMPATIBILITY_V2_SETTINGS,
  RELATIONSHIP_TYPES,
  computeCompatibilityV2,
  areaRankKey,
  getAreaLevel,
  getClickAndClash,
  getStoredAreaScores,
  getWeakestArea,
  getAreaScoreWord,
  isRelationshipType,
  rawAreaScore,
  roundScore,
} from '../compatibilityV2';
import type { TraitScores } from '../quizV2Scoring';
import { AREA_COPY, AREA_LABELS, getScoreWeightingNote, getTopWeightedAreas } from '../../constants/compatibilityCopy';
import { getMatchLevel } from '../compatibility';

interface FixtureCase {
  name: string;
  a: TraitScores;
  b: TraitScores;
  areas: AreaScores;
  areasRounded: AreaScores;
  overall: Record<string, number>;
  overallRounded: Record<string, number>;
}

const cases = (fixture as { cases: FixtureCase[] }).cases;

function traits(social: number, curiosity: number, organization: number, kindness: number, chill: number): TraitScores {
  return { social, curiosity, organization, kindness, chill };
}

describe('computeCompatibilityV2 matches the shared fixture (also checked in SQL)', () => {
  it('has cases', () => {
    expect(cases.length).toBeGreaterThan(10);
  });

  for (const c of cases) {
    for (const type of RELATIONSHIP_TYPES) {
      it(`${c.name} / ${type}`, () => {
        const result = computeCompatibilityV2(c.a, c.b, type);
        for (const area of COMPATIBILITY_AREAS) {
          expect(result.areas[area]).toBeCloseTo(c.areas[area], 6);
          expect(result.rounded.areas[area]).toBe(c.areasRounded[area]);
        }
        expect(result.overall).toBeCloseTo(c.overall[type], 6);
        expect(result.rounded.overall).toBe(c.overallRounded[type]);
      });
    }
  }
});

describe('computeCompatibilityV2 behaviour', () => {
  const a = traits(70, 40, 60, 65, 55);
  const b = traits(45, 75, 30, 50, 70);

  it('is symmetric', () => {
    for (const type of RELATIONSHIP_TYPES) {
      expect(computeCompatibilityV2(a, b, type).overall).toBeCloseTo(computeCompatibilityV2(b, a, type).overall, 10);
    }
  });

  it('uses the raw area scores and their weighted average, with no stretching', () => {
    for (const type of RELATIONSHIP_TYPES) {
      const result = computeCompatibilityV2(a, b, type);
      let average = 0;
      for (const area of COMPATIBILITY_AREAS) {
        expect(result.areas[area]).toBeCloseTo(rawAreaScore(area, a, b), 10);
        average += DEFAULT_COMPATIBILITY_V2_SETTINGS[type].weights[area] * result.areas[area];
      }
      expect(result.overall).toBeCloseTo(average, 10);
    }
  });

  it('gives identical kind, calm, organized people 100', () => {
    const best = traits(50, 50, 100, 100, 100);
    for (const type of RELATIONSHIP_TYPES) expect(computeCompatibilityV2(best, best, type).rounded.overall).toBe(100);
  });

  it('has weights that sum to 1 for every relationship type', () => {
    for (const type of RELATIONSHIP_TYPES) {
      const sum = COMPATIBILITY_AREAS.reduce((total, area) => total + DEFAULT_COMPATIBILITY_V2_SETTINGS[type].weights[area], 0);
      expect(sum).toBeCloseTo(1, 10);
    }
  });

  it('rounds like round(x::numeric) in SQL (15 significant digits)', () => {
    expect(roundScore(66.49999999999999)).toBe(67);
    expect(roundScore(66.4999)).toBe(66);
    expect(roundScore(66.5)).toBe(67);
  });

  it('keeps every score between 0 and 100', () => {
    const extremes = [traits(0, 0, 0, 0, 0), traits(100, 100, 100, 100, 100), traits(0, 100, 0, 100, 0)];
    for (const x of extremes) {
      for (const y of extremes) {
        const result = computeCompatibilityV2(x, y, 'lover');
        for (const area of COMPATIBILITY_AREAS) {
          expect(result.areas[area]).toBeGreaterThanOrEqual(0);
          expect(result.areas[area]).toBeLessThanOrEqual(100);
        }
        expect(result.overall).toBeGreaterThanOrEqual(0);
        expect(result.overall).toBeLessThanOrEqual(100);
      }
    }
  });

  it('rewards both people being kind and chill, not just being alike', () => {
    const kindAndChill = traits(50, 50, 50, 90, 90);
    const unkindAndTense = traits(50, 50, 50, 10, 10);
    const together = computeCompatibilityV2(kindAndChill, kindAndChill, 'family');
    const alikeButTense = computeCompatibilityV2(unkindAndTense, unkindAndTense, 'family');
    expect(together.areas.conflict).toBeGreaterThan(alikeButTense.areas.conflict + 30);
    expect(together.overall).toBeGreaterThan(alikeButTense.overall);
  });

  it('weights areas differently per relationship type', () => {
    const results = RELATIONSHIP_TYPES.map(type => computeCompatibilityV2(a, b, type).overall);
    expect(new Set(results.map(Math.round)).size).toBeGreaterThan(1);
  });

  it('throws on a missing trait', () => {
    const broken = { ...a, chill: undefined } as unknown as TraitScores;
    expect(() => computeCompatibilityV2(broken, b, 'lover')).toThrow();
  });
});

describe('levels and click / clash', () => {
  it('names area scores by distance from the area\'s typical score', () => {
    // conflict typical = 54
    expect(getAreaScoreWord('conflict', 70)).toBe('Excellent');
    expect(getAreaScoreWord('conflict', 69)).toBe('Strong');
    expect(getAreaScoreWord('conflict', 60)).toBe('Strong');
    expect(getAreaScoreWord('conflict', 59)).toBe('Good');
    expect(getAreaScoreWord('conflict', 49)).toBe('Good');
    expect(getAreaScoreWord('conflict', 48)).toBe('Fair');
    expect(getAreaScoreWord('conflict', 39)).toBe('Fair');
    expect(getAreaScoreWord('conflict', 38)).toBe('Needs care');
  });

  it('maps scores to levels relative to each area\'s typical score (+-7)', () => {
    expect(getAreaLevel('energy', 85)).toBe('high');
    expect(getAreaLevel('energy', 84)).toBe('medium');
    expect(getAreaLevel('energy', 71)).toBe('medium');
    expect(getAreaLevel('energy', 70)).toBe('low');
    expect(getAreaLevel('conflict', 61)).toBe('high');
    expect(getAreaLevel('conflict', 60)).toBe('medium');
    expect(getAreaLevel('conflict', 47)).toBe('medium');
    expect(getAreaLevel('conflict', 46)).toBe('low');
    expect(getAreaLevel('communication', 72)).toBe('high');
    expect(getAreaLevel('values', 58)).toBe('low');
  });

  it('ranks areas by how far they are from their typical score', () => {
    expect(areaRankKey('conflict', 54)).toBe(0);
    expect(areaRankKey('energy', 70)).toBe(-80);
    expect(areaRankKey('values', 66.4)).toBe(4);
  });

  it('picks the area furthest above its typical score to click and the one furthest below to clash', () => {
    // Energy has the highest number but is below typical; conflict is lower but well above typical.
    const result = getClickAndClash({ communication: 64, energy: 72, conflict: 62, values: 66 });
    expect(result.click).toEqual({ area: 'conflict', score: 62, level: 'high' });
    expect(result.clash).toEqual({ area: 'energy', score: 72, level: 'medium' });
    expect(getWeakestArea({ communication: 64, energy: 72, conflict: 62, values: 66 })).toBe('energy');
  });

  it('has no clash when every area is high, and breaks ties in area order', () => {
    const allHigh = { communication: 80, energy: 90, conflict: 70, values: 80 };
    const result = getClickAndClash(allHigh);
    expect(result.click.area).toBe('conflict');
    expect(result.clash).toBeNull();
    const typical = { communication: 65, energy: 78, conflict: 54, values: 66 };
    expect(getClickAndClash(typical).click.area).toBe('communication');
    expect(getClickAndClash(typical).clash?.area).toBe('communication');
    expect(getWeakestArea(typical)).toBe('communication');
  });

  it('reads area scores only from v2 rows', () => {
    const row = { compatibility_version: 2, communication_score: 1, energy_score: 2, conflict_score: 3, values_score: 4 };
    expect(getStoredAreaScores(row)).toEqual({ communication: 1, energy: 2, conflict: 3, values: 4 });
    expect(getStoredAreaScores({ ...row, compatibility_version: 1 })).toBeNull();
    expect(getStoredAreaScores({ ...row, values_score: null })).toBeNull();
    expect(getStoredAreaScores({})).toBeNull();
  });

  it('accepts only the 3 relationship types', () => {
    expect(isRelationshipType('lover')).toBe(true);
    expect(isRelationshipType('friend')).toBe(false);
    expect(isRelationshipType(null)).toBe(false);
  });
});

describe('copy', () => {
  it('has a label and a text for every area and level, short enough for a card', () => {
    for (const area of COMPATIBILITY_AREAS) {
      expect(AREA_LABELS[area].length).toBeGreaterThan(0);
      for (const level of ['high', 'medium', 'low'] as const) {
        const text = AREA_COPY[area][level];
        expect(text.length).toBeGreaterThan(10);
        expect(text.length).toBeLessThanOrEqual(110);
      }
    }
  });
});

describe('overall labels', () => {
  it('uses Strong >= 70, Good >= 55, Needs effort below', () => {
    expect(getMatchLevel(70).label).toBe('Strong match');
    expect(getMatchLevel(69).label).toBe('Good match');
    expect(getMatchLevel(55).label).toBe('Good match');
    expect(getMatchLevel(54).label).toBe('Needs effort');
  });
});

describe('score weighting note', () => {
  it('names the 2 biggest weights per relationship type', () => {
    expect(getTopWeightedAreas('lover')).toEqual(['communication', 'energy']);
    expect(getTopWeightedAreas('business_partner')).toEqual(['values', 'communication']);
    expect(getTopWeightedAreas('family')).toEqual(['conflict', 'values']);
  });

  it('reads as one sentence, and is null for an unknown type', () => {
    expect(getScoreWeightingNote('lover')).toBe(
      'Weighted for your relationship type: for lovers, communication and energy count most.'
    );
    expect(getScoreWeightingNote('business_partner')).toBe(
      'Weighted for your relationship type: for business partners, shared values and communication count most.'
    );
    expect(getScoreWeightingNote('family')).toBe(
      'Weighted for your relationship type: for family, handling conflict and shared values count most.'
    );
    expect(getScoreWeightingNote('friend')).toBeNull();
  });
});

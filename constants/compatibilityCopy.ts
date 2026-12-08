import {
  COMPATIBILITY_AREAS,
  DEFAULT_COMPATIBILITY_V2_SETTINGS,
  isRelationshipType,
  type AreaLevel,
  type CompatibilityArea,
  type RelationshipType,
} from '@/lib/compatibilityV2';

/**
 * Compatibility v2 texts (docs/compatibility-v2-proposal.md, section 4).
 * Rule: clear first, witty second. No idioms, nothing that needs a second read,
 * no names or pronouns, so every line works for any pair and relationship type.
 */

/** Bar labels. A high score is always good, so "Conflict" reads as "Handling conflict". */
export const AREA_LABELS: Record<CompatibilityArea, string> = {
  communication: 'Communication',
  energy: 'Energy',
  conflict: 'Handling conflict',
  values: 'Shared values',
};

export const AREA_COPY: Record<CompatibilityArea, Record<AreaLevel, string>> = {
  communication: {
    high: 'You understand each other easily, even on hard topics. Rare, and very handy.',
    medium: 'You mostly understand each other. When something sounds off, ask before assuming.',
    low: 'The same words often mean different things to you two. Check what the other meant.',
  },
  energy: {
    high: 'You like the same pace and the same plans. Picking a weekend takes seconds.',
    medium: 'One of you often wants more action than the other. Take turns choosing.',
    low: 'One of you wants to go out, the other wants to stay in. Plan some of each.',
  },
  conflict: {
    high: 'You rarely fight, and when you do, you both calm down fast.',
    medium: 'You argue sometimes and get past it. Try not to bring up old fights.',
    low: 'Small disagreements turn into fights quickly. Agree now on how to take a break.',
  },
  values: {
    high: 'You want the same things from life, and you would plan them the same way.',
    medium: 'You want similar things but go about them differently. Agree on the plan first.',
    low: 'What matters most to each of you is different. Talk about priorities early.',
  },
};

/**
 * Title of a highlighted area, from its level (= how it compares with that area's typical score).
 * The top area is usually "Better than most pairs" and the weakest "Below most pairs", but a pair
 * with no standout area gets the honest title instead (e.g. its best area can still be below most pairs).
 */
export const AREA_COMPARISON_TITLES: Record<AreaLevel, string> = {
  high: 'Better than most pairs',
  medium: 'Close to most pairs',
  low: 'Below most pairs',
};

/** Caption under the marker on an area bar (match detail). */
export function getTypicalScoreCaption(typicalScore: number): string {
  return `typical ${typicalScore}`;
}

/** "for lovers, ..." in the score's weighting note. */
const RELATIONSHIP_TYPE_PHRASES: Record<RelationshipType, string> = {
  lover: 'lovers',
  business_partner: 'business partners',
  family: 'family',
};

/** The 2 areas with the biggest weight in the overall score for a relationship type (ties: area order). */
export function getTopWeightedAreas(relationshipType: RelationshipType): CompatibilityArea[] {
  const weights = DEFAULT_COMPATIBILITY_V2_SETTINGS[relationshipType].weights;
  return COMPATIBILITY_AREAS.map((area, index) => ({ area, index }))
    .sort((x, y) => weights[y.area] - weights[x.area] || x.index - y.index)
    .slice(0, 2)
    .map(item => item.area);
}

/**
 * The ⓘ next to the overall score: the overall is the weighted average of the 4 areas, with
 * weights per relationship type. Null for an unknown type (nothing worth explaining).
 */
export function getScoreWeightingNote(relationshipType: string): string | null {
  if (!isRelationshipType(relationshipType)) return null;
  const [first, second] = getTopWeightedAreas(relationshipType).map(area => AREA_LABELS[area].toLowerCase());
  return `Weighted for your relationship type: for ${RELATIONSHIP_TYPE_PHRASES[relationshipType]}, ${first} and ${second} count most.`;
}

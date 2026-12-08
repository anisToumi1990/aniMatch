import { MatchLevelColors } from '@/constants/Colors';

export interface MatchLevel {
  label: string;
  color: string;
}

/**
 * 70-100: strong, 55-69: good, under 55: needs effort. Scores are honest weighted averages
 * (no stretching), so most pairs land between 50 and 77; see scripts/compatibility-v2-simulation.js.
 */
export const MATCH_LEVEL_THRESHOLDS = { strong: 70, good: 55 };

export function getMatchLevel(score: number): MatchLevel {
  if (score >= MATCH_LEVEL_THRESHOLDS.strong) return { label: 'Strong match', color: MatchLevelColors.strong };
  if (score >= MATCH_LEVEL_THRESHOLDS.good) return { label: 'Good match', color: MatchLevelColors.good };
  return { label: 'Needs effort', color: MatchLevelColors.needsEffort };
}

/** "business_partner" -> "Business partner" */
export function formatRelationshipType(relationshipType: string): string {
  const words = relationshipType.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

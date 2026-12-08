import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { Colors, MatchLevelColors } from '@/constants/Colors';
import {
  AREA_COMPARISON_TITLES,
  AREA_COPY,
  AREA_LABELS,
  getTypicalScoreCaption,
} from '@/constants/compatibilityCopy';
import {
  AreaHighlight,
  AreaLevel,
  AreaScores,
  AREA_TYPICAL_SCORES,
  COMPATIBILITY_AREAS,
  getAreaLevel,
  getClickAndClash,
} from '@/lib/compatibilityV2';

const LEVEL_COLORS: Record<AreaLevel, string> = {
  high: MatchLevelColors.strong,
  medium: MatchLevelColors.good,
  low: MatchLevelColors.needsEffort,
};

interface AreaBreakdownProps {
  areas: AreaScores;
  /** Show "typical {n}" under each bar's marker (match detail; the card only shows the marker). */
  showTypicalCaptions?: boolean;
}

const LEVEL_PHRASES: Record<AreaLevel, string> = {
  high: 'better than most pairs',
  medium: 'close to most pairs',
  low: 'below most pairs',
};

function toBarPercent(value: number): `${number}%` {
  return `${Math.min(Math.max(value, 0), 100)}%`;
}

/**
 * Compatibility v2: the 4 area bars (raw scores) with a marker at each area's typical score, then
 * the area furthest above typical and the one furthest below, titled by how they compare
 * ("Better than most pairs" / "Close to most pairs" / "Below most pairs").
 * Colours, markers and titles all compare each area with its typical score (lib/compatibilityV2.ts),
 * so a bar is green past its marker and red well short of it.
 */
export function AreaBreakdown({ areas, showTypicalCaptions = false }: AreaBreakdownProps) {
  const { click, clash } = getClickAndClash(areas);

  return (
    <View style={styles.container}>
      <View style={styles.grid}>
        {COMPATIBILITY_AREAS.map(area => {
          const score = Math.round(areas[area]);
          const level = getAreaLevel(area, score);
          const color = LEVEL_COLORS[level];
          const typical = AREA_TYPICAL_SCORES[area];
          return (
            <View
              key={area}
              style={styles.area}
              accessible
              accessibilityLabel={`${AREA_LABELS[area]}: ${score} out of 100, ${LEVEL_PHRASES[level]} (typical ${typical})`}
            >
              <View style={styles.areaHeader}>
                <ThemedText type="secondary" style={styles.areaLabel} numberOfLines={1}>
                  {AREA_LABELS[area]}
                </ThemedText>
                <ThemedText style={[styles.areaValue, { color }]}>{score}</ThemedText>
              </View>
              <View style={styles.bar}>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: toBarPercent(score), backgroundColor: color }]} />
                </View>
                <View style={[styles.marker, { left: toBarPercent(typical) }]} />
              </View>
              {showTypicalCaptions ? (
                <View style={styles.captionRow}>
                  <ThemedText type="muted" style={[styles.caption, { left: toBarPercent(typical) }]} numberOfLines={1}>
                    {getTypicalScoreCaption(typical)}
                  </ThemedText>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      <Highlight icon="sparkles" highlight={click} />
      {clash ? <Highlight icon="flash" highlight={clash} /> : null}
    </View>
  );
}

interface HighlightProps {
  icon: 'sparkles' | 'flash';
  highlight: AreaHighlight;
}

function Highlight({ icon, highlight }: HighlightProps) {
  const color = LEVEL_COLORS[highlight.level];
  const title = AREA_COMPARISON_TITLES[highlight.level];
  return (
    <View style={styles.highlight}>
      <View style={styles.highlightHeader}>
        <Ionicons name={icon} size={12} color={color} />
        <ThemedText style={styles.highlightTitle}>
          {title}
          <ThemedText type="muted" style={styles.highlightArea}>
            {' · '}
            {AREA_LABELS[highlight.area]}
          </ThemedText>
        </ThemedText>
      </View>
      <ThemedText type="secondary" style={styles.highlightText}>
        {AREA_COPY[highlight.area][highlight.level]}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
    gap: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 10,
  },
  area: {
    flexBasis: '45%',
    flexGrow: 1,
  },
  areaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 5,
    gap: 6,
  },
  areaLabel: {
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
  },
  areaValue: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  bar: {
    height: 9,
    justifyContent: 'center',
  },
  track: {
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.border,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
  },
  /** Tick at the area's typical score: taller than the track so it reads over the fill too. */
  marker: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    borderRadius: 1,
    backgroundColor: Colors.text,
    opacity: 0.85,
  },
  captionRow: {
    height: 14,
    marginTop: 1,
  },
  /** Centred under the marker (typical scores are 54-78, so it never runs off the bar). */
  caption: {
    position: 'absolute',
    width: 64,
    marginLeft: -32,
    textAlign: 'center',
    fontSize: 10,
    lineHeight: 14,
  },
  highlight: {
    gap: 3,
  },
  highlightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  highlightTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  highlightArea: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
  },
  highlightText: {
    fontSize: 14,
    lineHeight: 20,
  },
});

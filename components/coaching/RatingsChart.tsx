import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { Colors, withAlpha } from '@/constants/Colors';

interface RatingsChartProps {
  ratings: { week: number; rating: number }[];
  /** Weeks to show (missing ones are empty slots). */
  weeks: number;
  color: string;
}

const BAR_HEIGHT = 56;

/** Small bar chart of the weekly check-in ratings (1-5). */
export function RatingsChart({ ratings, weeks, color }: RatingsChartProps) {
  const byWeek = new Map(ratings.map(item => [item.week, item.rating]));
  const count = Math.max(weeks, ...ratings.map(item => item.week), 1);
  const summary = ratings.length
    ? ratings.map(item => `week ${item.week}: ${item.rating} of 5`).join(', ')
    : 'No check-ins yet';
  return (
    <View style={styles.container} accessible accessibilityLabel={`Weekly ratings. ${summary}`}>
      {Array.from({ length: count }, (_, index) => {
        const week = index + 1;
        const rating = byWeek.get(week);
        return (
          <View key={week} style={styles.column}>
            <View style={styles.track}>
              {rating ? (
                <View style={[styles.bar, { height: (rating / 5) * BAR_HEIGHT, backgroundColor: color }]} />
              ) : (
                <View style={[styles.bar, styles.empty]} />
              )}
            </View>
            <ThemedText type="muted" style={styles.label}>
              {rating ? `${rating}` : '–'}
            </ThemedText>
            <ThemedText type="muted" style={styles.week}>W{week}</ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  column: {
    alignItems: 'center',
    width: 28,
  },
  track: {
    height: BAR_HEIGHT,
    justifyContent: 'flex-end',
  },
  bar: {
    width: 16,
    borderRadius: 4,
  },
  empty: {
    height: 4,
    backgroundColor: withAlpha(Colors.text, 0.12),
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 4,
  },
  week: {
    fontSize: 11,
    lineHeight: 14,
  },
});

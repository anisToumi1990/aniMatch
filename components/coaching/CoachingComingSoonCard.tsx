import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { Colors, withAlpha } from '@/constants/Colors';
import { COACHING_SOON_BADGE, COACHING_SOON_CARD_TEXT } from '@/constants/coachingComingSoon';

const ACCENT = '#7F77DD';

interface CoachingComingSoonCardProps {
  onPress: () => void;
}

/** "Coaching · Coming soon" card (account menu, unlocked match). Tapping it opens the info sheet. */
export function CoachingComingSoonCard({ onPress }: CoachingComingSoonCardProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Coaching, ${COACHING_SOON_BADGE}`}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
    >
      <View style={styles.row}>
        <Ionicons name="compass-outline" size={18} color={Colors.textSecondary} />
        <ThemedText style={styles.label}>Coaching</ThemedText>
        <View style={[styles.badge, { backgroundColor: withAlpha(ACCENT, 0.18) }]}>
          <ThemedText style={[styles.badgeText, { color: ACCENT }]}>{COACHING_SOON_BADGE}</ThemedText>
        </View>
        <View style={styles.spacer} />
        <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
      </View>
      <ThemedText type="secondary" style={styles.text}>{COACHING_SOON_CARD_TEXT}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.cardRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    padding: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  label: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '600',
  },
  spacer: {
    flex: 1,
  },
  text: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
  },
});

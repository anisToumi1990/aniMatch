import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors, withAlpha } from '@/constants/Colors';
import {
  COACHING_SOON_BUTTON,
  COACHING_SOON_INTRO,
  COACHING_SOON_POINTS,
  COACHING_SOON_TITLE,
} from '@/constants/coachingComingSoon';

const ACCENT = '#7F77DD';

interface CoachingComingSoonSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Info only: nothing to buy. Opened from the account menu and from matches. */
export function CoachingComingSoonSheet({ visible, onClose }: CoachingComingSoonSheetProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={[styles.iconCircle, { backgroundColor: withAlpha(ACCENT, 0.16) }]}>
            <Ionicons name="compass-outline" size={30} color={ACCENT} />
          </View>
          <ThemedText style={styles.title} accessibilityRole="header">{COACHING_SOON_TITLE}</ThemedText>
          <ThemedText type="secondary" style={styles.intro}>{COACHING_SOON_INTRO}</ThemedText>
          <View style={styles.points}>
            {COACHING_SOON_POINTS.map(point => (
              <View key={point} style={styles.pointRow}>
                <Ionicons name="checkmark-circle" size={18} color={ACCENT} style={styles.pointIcon} />
                <ThemedText style={styles.pointText}>{point}</ThemedText>
              </View>
            ))}
          </View>
          <AuraButton label={COACHING_SOON_BUTTON} size="large" onPress={onClose} style={styles.button} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.cardRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 20,
    padding: 22,
    alignItems: 'center',
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600',
    textAlign: 'center',
  },
  intro: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 22,
  },
  points: {
    alignSelf: 'stretch',
    marginTop: 18,
    gap: 10,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  pointIcon: {
    marginRight: 10,
    marginTop: 2,
  },
  pointText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
  },
  button: {
    alignSelf: 'stretch',
    marginTop: 22,
  },
});

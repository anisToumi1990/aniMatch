import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { Colors, withAlpha } from '@/constants/Colors';
import { CoachingFocus, CoachingFocusOption } from '@/lib/coaching';

interface FocusPickerProps {
  options: (CoachingFocusOption & { reason?: string })[];
  selected: CoachingFocus | null;
  onSelect: (focus: CoachingFocus) => void;
  color: string;
}

/** A radio list of focuses (label, blurb, and why it's suggested). */
export function FocusPicker({ options, selected, onSelect, color }: FocusPickerProps) {
  return (
    <View style={styles.list} accessibilityRole="radiogroup">
      {options.map(option => {
        const isSelected = option.focus === selected;
        return (
          <Pressable
            key={option.focus}
            onPress={() => onSelect(option.focus)}
            accessibilityRole="radio"
            aria-checked={isSelected}
            accessibilityLabel={`${option.label}. ${option.blurb}${option.reason ? ` ${option.reason}.` : ''}`}
            style={({ pressed }) => [
              styles.option,
              isSelected && { borderColor: color, backgroundColor: withAlpha(color, 0.1) },
              pressed && { opacity: 0.85 },
            ]}
          >
            <View style={[styles.radio, isSelected && { borderColor: color }]}>
              {isSelected ? <View style={[styles.radioDot, { backgroundColor: color }]} /> : null}
            </View>
            <View style={styles.text}>
              <ThemedText style={styles.label}>{option.label}</ThemedText>
              <ThemedText type="secondary" style={styles.blurb}>{option.blurb}</ThemedText>
              {option.reason ? <ThemedText style={[styles.reason, { color }]}>{option.reason}</ThemedText> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 8,
    alignSelf: 'stretch',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.cardRaised,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  text: {
    flex: 1,
  },
  label: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
  },
  blurb: {
    fontSize: 14,
    lineHeight: 20,
  },
  reason: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    marginTop: 4,
  },
});

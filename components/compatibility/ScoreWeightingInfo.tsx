import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { Colors } from '@/constants/Colors';
import { getScoreWeightingNote } from '@/constants/compatibilityCopy';

interface ScoreInfoButtonProps {
  isOpen: boolean;
  onToggle: () => void;
}

/** The ⓘ next to an overall score. Pair it with <ScoreWeightingNote> shown while it's open. */
export function ScoreInfoButton({ isOpen, onToggle }: ScoreInfoButtonProps) {
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="How this score is weighted"
      accessibilityState={{ expanded: isOpen }}
      style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={isOpen ? 'information-circle' : 'information-circle-outline'} size={16} color={Colors.textMuted} />
    </Pressable>
  );
}

interface ScoreWeightingNoteProps {
  relationshipType: string;
  isCentered?: boolean;
}

/** "Weighted for your relationship type: for lovers, communication and energy count most." */
export function ScoreWeightingNote({ relationshipType, isCentered = false }: ScoreWeightingNoteProps) {
  const note = getScoreWeightingNote(relationshipType);
  if (!note) return null;
  return (
    <ThemedText type="muted" style={[styles.note, isCentered && styles.centered]} accessibilityLiveRegion="polite">
      {note}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  note: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  centered: {
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 8,
    maxWidth: 300,
  },
});

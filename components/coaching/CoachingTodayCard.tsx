import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { Colors, withAlpha } from '@/constants/Colors';
import { ActionOutcome, CoachingPlanState } from '@/lib/coaching';

interface CoachingTodayCardProps {
  plan: CoachingPlanState;
  color: string;
  onLog: (outcome: ActionOutcome) => void;
  isSaving: boolean;
  /** Home: tapping the header opens the match. */
  onOpenMatch?: () => void;
  /** Rendered under the action (e.g. the weekly check-in). */
  children?: React.ReactNode;
}

/** "Today with {name} · Focus: … · Day x/14", the action, why, Done / Skip and the streak. */
export function CoachingTodayCard({ plan, color, onLog, isSaving, onOpenMatch, children }: CoachingTodayCardProps) {
  const header = (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <ThemedText style={styles.title} numberOfLines={1}>Today with {plan.name}</ThemedText>
        <ThemedText type="muted" style={styles.meta}>
          Focus: {plan.focusLabel} · Day {plan.day}/{plan.planDays}
        </ThemedText>
      </View>
      {onOpenMatch ? <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} /> : null}
    </View>
  );

  return (
    <View style={[styles.card, { borderColor: withAlpha(color, 0.35) }]}>
      {onOpenMatch ? (
        <Pressable
          onPress={onOpenMatch}
          accessibilityRole="button"
          accessibilityLabel={`Open your match with ${plan.name}`}
          style={({ pressed }) => pressed && { opacity: 0.8 }}
        >
          {header}
        </Pressable>
      ) : (
        header
      )}

      <ThemedText style={styles.action}>{plan.action.text}</ThemedText>
      <ThemedText type="secondary" style={styles.why}>Why: {plan.action.why}</ThemedText>

      <View style={styles.buttons}>
        <OutcomeButton
          label="Done"
          icon="checkmark"
          isSelected={plan.todayOutcome === 'done'}
          color={color}
          disabled={isSaving}
          onPress={() => onLog('done')}
        />
        <OutcomeButton
          label="Skip"
          icon="play-skip-forward-outline"
          isSelected={plan.todayOutcome === 'skipped'}
          color={Colors.textSecondary}
          disabled={isSaving}
          onPress={() => onLog('skipped')}
        />
        <View style={styles.streak} accessible accessibilityLabel={`Streak: ${plan.streak} ${plan.streak === 1 ? 'day' : 'days'}`}>
          <Ionicons name="flame-outline" size={16} color={plan.streak > 0 ? color : Colors.textMuted} />
          <ThemedText style={[styles.streakText, plan.streak > 0 && { color }]}>{plan.streak}</ThemedText>
        </View>
      </View>
      {plan.todayOutcome === 'done' ? (
        <ThemedText type="muted" style={styles.note} accessibilityLiveRegion="polite">Nice. See you tomorrow.</ThemedText>
      ) : null}
      {children}
    </View>
  );
}

interface OutcomeButtonProps {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  isSelected: boolean;
  color: string;
  disabled: boolean;
  onPress: () => void;
}

function OutcomeButton({ label, icon, isSelected, color, disabled, onPress }: OutcomeButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected, disabled }}
      style={({ pressed }) => [
        styles.button,
        isSelected && { borderColor: color, backgroundColor: withAlpha(color, 0.16) },
        (pressed || disabled) && { opacity: 0.7 },
      ]}
    >
      <Ionicons name={icon} size={16} color={isSelected ? color : Colors.text} />
      <ThemedText style={[styles.buttonText, isSelected && { color }]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: Colors.card,
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '500',
  },
  meta: {
    fontSize: 13,
    lineHeight: 18,
  },
  action: {
    fontSize: 18,
    lineHeight: 25,
    fontWeight: '500',
    marginBottom: 8,
  },
  why: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardRaised,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '500',
  },
  streak: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  streakText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  note: {
    fontSize: 13,
    marginTop: 10,
  },
});

import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { FocusPicker } from '@/components/coaching/FocusPicker';
import { Colors, withAlpha } from '@/constants/Colors';
import { CheckinDecision, CoachingFocus, CoachingFocusOption, CoachingPlanState, feedbackLevel } from '@/lib/coaching';
import { fetchCoachingOverview, submitCoachingCheckin } from '@/lib/supabase/coaching';

interface CheckinCardProps {
  plan: CoachingPlanState;
  color: string;
  /** The plan after the check-in: the same, a new one (switch) or null (stop). */
  onDone: (plan: CoachingPlanState | null) => void;
}

/**
 * The weekly check-in (1-5, then keep / switch). Every 2nd week ends the 2-week plan:
 * keep (two more weeks), switch or stop.
 */
export function CheckinCard({ plan, color, onDone }: CheckinCardProps) {
  const checkin = plan.checkin;
  const [rating, setRating] = useState<number | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [options, setOptions] = useState<(CoachingFocusOption & { reason?: string })[] | null>(null);
  const [newFocus, setNewFocus] = useState<CoachingFocus | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!checkin) return null;
  const end = checkin.end;

  async function submit(decision: CheckinDecision, focus: CoachingFocus | null = null) {
    if (rating === null || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      onDone(await submitCoachingCheckin(plan.planId, rating, decision, focus));
    } catch (submitError) {
      console.error('Error saving check-in:', submitError);
      setError("Couldn't save your check-in. Please try again.");
      setIsSaving(false);
    }
  }

  async function startSwitch() {
    setIsSwitching(true);
    setError(null);
    if (options) return;
    try {
      const overview = await fetchCoachingOverview(plan.resultId);
      const suggested = overview.suggestions.filter(item => item.focus !== plan.focus);
      const others = overview.focuses.filter(
        item => item.focus !== plan.focus && !suggested.some(suggestion => suggestion.focus === item.focus)
      );
      setOptions([...suggested, ...others]);
    } catch (loadError) {
      console.error('Error loading focuses:', loadError);
      setError("Couldn't load the focuses. Please try again.");
      setIsSwitching(false);
    }
  }

  return (
    <View style={[styles.container, { borderTopColor: Colors.border }]}>
      {end ? <ThemedText style={styles.endTitle}>{end.title}</ThemedText> : null}
      {end ? <ThemedText type="secondary" style={styles.endBody}>{end.body}</ThemedText> : null}
      <ThemedText style={styles.question}>{checkin.question}</ThemedText>

      <View style={styles.scale} accessibilityRole="radiogroup">
        {checkin.scale.map((label, index) => {
          const value = index + 1;
          const isSelected = rating === value;
          return (
            <Pressable
              key={value}
              onPress={() => setRating(value)}
              disabled={isSaving}
              accessibilityRole="radio"
              aria-checked={isSelected}
              accessibilityLabel={`${value} of 5, ${label}`}
              style={({ pressed }) => [
                styles.scaleItem,
                isSelected && { borderColor: color, backgroundColor: withAlpha(color, 0.16) },
                pressed && { opacity: 0.8 },
              ]}
            >
              <ThemedText style={[styles.scaleValue, isSelected && { color }]}>{value}</ThemedText>
              <ThemedText type="muted" style={styles.scaleLabel} numberOfLines={1}>{label}</ThemedText>
            </Pressable>
          );
        })}
      </View>

      {rating !== null ? (
        <>
          <ThemedText type="secondary" style={styles.feedback} accessibilityLiveRegion="polite">
            {checkin.feedback[feedbackLevel(rating)]}
          </ThemedText>
          {isSwitching ? (
            options ? (
              <>
                <FocusPicker options={options} selected={newFocus} onSelect={setNewFocus} color={color} />
                <View style={styles.actions}>
                  <AuraButton
                    label="Start new focus"
                    onPress={() => submit('switch', newFocus)}
                    disabled={!newFocus}
                    isLoading={isSaving}
                    style={styles.action}
                  />
                  <AuraButton label="Back" variant="secondary" onPress={() => setIsSwitching(false)} style={styles.action} />
                </View>
              </>
            ) : (
              <ActivityIndicator color={Colors.textSecondary} style={styles.loader} />
            )
          ) : (
            <View style={styles.actions}>
              <AuraButton
                label={end ? end.keep : checkin.keep}
                onPress={() => submit('keep')}
                isLoading={isSaving}
                style={styles.action}
                accessibilityLabel={end ? `${end.keep}. ${end.keepHint}` : undefined}
              />
              <AuraButton
                label={end ? end.switch : checkin.switch}
                variant="secondary"
                onPress={startSwitch}
                disabled={isSaving}
                style={styles.action}
                accessibilityLabel={end ? `${end.switch}. ${end.switchHint}` : undefined}
              />
              {end ? (
                <AuraButton
                  label={end.stop}
                  variant="danger"
                  onPress={() => submit('stop')}
                  disabled={isSaving}
                  style={styles.action}
                  accessibilityLabel={`${end.stop}. ${end.stopHint}`}
                />
              ) : null}
            </View>
          )}
        </>
      ) : null}
      {error ? <ThemedText style={styles.error} accessibilityLiveRegion="polite">{error}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
  },
  endTitle: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '500',
    marginBottom: 4,
  },
  endBody: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  question: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    marginBottom: 10,
  },
  scale: {
    flexDirection: 'row',
    gap: 6,
  },
  scaleItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardRaised,
  },
  scaleValue: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
  },
  scaleLabel: {
    fontSize: 10,
    lineHeight: 13,
  },
  feedback: {
    fontSize: 14,
    lineHeight: 20,
    marginVertical: 12,
  },
  actions: {
    gap: 8,
    marginTop: 4,
  },
  action: {
    alignSelf: 'stretch',
  },
  loader: {
    marginVertical: 12,
  },
  error: {
    color: Colors.danger,
    fontSize: 14,
    marginTop: 8,
  },
});

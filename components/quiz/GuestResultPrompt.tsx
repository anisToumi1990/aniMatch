import React, { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors } from '@/constants/Colors';
import { useQuiz } from '@/context/QuizContext';

/**
 * Shown after sign-in when a guest quiz result is waiting on this device but the account
 * already has a result. Yes saves it as a retake, No keeps the current aura; both clear it.
 * A Modal rather than Alert.alert, so it works on web. Rendered once, in AuthGuard.
 */
export function GuestResultPrompt() {
  const { hasGuestResultConflict, isSavingGuestResult, resolveGuestResultConflict } = useQuiz();
  const [hasError, setHasError] = useState(false);

  async function handleAnswer(useGuestResult: boolean) {
    setHasError(false);
    try {
      await resolveGuestResultConflict(useGuestResult);
    } catch {
      setHasError(true);
    }
  }

  return (
    <Modal visible={hasGuestResultConflict} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <ThemedText style={styles.title}>You&apos;ve already taken the quiz.</ThemedText>
          <ThemedText type="secondary" style={styles.text}>
            Do you want to update your answers?
          </ThemedText>
          {hasError ? (
            <ThemedText style={styles.error} accessibilityLiveRegion="polite">
              Couldn&apos;t save your new answers. Please try again.
            </ThemedText>
          ) : null}
          <View style={styles.buttons}>
            <AuraButton
              label="Yes, update my answers"
              onPress={() => handleAnswer(true)}
              isLoading={isSavingGuestResult}
              style={styles.button}
            />
            <AuraButton
              label="No, keep my aura"
              variant="secondary"
              onPress={() => handleAnswer(false)}
              disabled={isSavingGuestResult}
              style={styles.button}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  title: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 8,
  },
  text: {
    textAlign: 'center',
    marginBottom: 20,
  },
  error: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    color: Colors.danger,
    marginBottom: 12,
  },
  buttons: {
    gap: 10,
  },
  button: {
    alignSelf: 'stretch',
  },
});

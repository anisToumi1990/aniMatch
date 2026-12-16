import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { Colors, withAlpha } from '@/constants/Colors';
import { APP_NAME } from '@/constants/Brand';
import { DELETE_CONFIRMATION_WORD, isDeleteConfirmed } from '@/lib/accountDeletion';

interface DeleteAccountDialogProps {
  visible: boolean;
  isDeleting: boolean;
  /** User-facing error from the last attempt, or null. */
  errorMessage: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

const DELETED_ITEMS = [
  'Your profile and quiz results',
  'Your matches (for the other person too)',
  'Coaching plans and progress',
  'Invites and notifications',
];

/**
 * "Delete account" confirmation: what goes, that it's final, the subscription, and a
 * typed DELETE to enable the button. A Modal rather than Alert.alert, so it works on web.
 */
export function DeleteAccountDialog({ visible, isDeleting, errorMessage, onConfirm, onClose }: DeleteAccountDialogProps) {
  const [typed, setTyped] = useState('');
  const canDelete = isDeleteConfirmed(typed) && !isDeleting;

  function handleClose() {
    if (isDeleting) return;
    setTyped('');
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose} accessibilityLabel="Close">
        {/* Stops presses inside the sheet from closing it. */}
        <Pressable style={styles.sheet} onPress={() => {}} accessible={false}>
          <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" bounces={false}>
            <ThemedText type="subtitle" style={styles.title} accessibilityRole="header">
              Delete your account?
            </ThemedText>
            <ThemedText type="secondary" style={styles.body}>This deletes, for good:</ThemedText>
            {DELETED_ITEMS.map(item => (
              <ThemedText key={item} type="secondary" style={styles.item}>
                {'•  '}
                {item}
              </ThemedText>
            ))}
            <ThemedText type="secondary" style={styles.body}>
              It can&apos;t be undone. An active subscription is cancelled right away, with no refund. People
              you matched with will be told you&apos;re no longer on {APP_NAME}.
            </ThemedText>

            <ThemedText style={styles.label}>
              Type <ThemedText style={styles.labelWord}>{DELETE_CONFIRMATION_WORD}</ThemedText> to confirm
            </ThemedText>
            <TextInput
              value={typed}
              onChangeText={setTyped}
              editable={!isDeleting}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              placeholder={DELETE_CONFIRMATION_WORD}
              placeholderTextColor={Colors.textMuted}
              style={styles.input}
              accessibilityLabel={`Type ${DELETE_CONFIRMATION_WORD} to confirm`}
              returnKeyType="done"
              onSubmitEditing={() => canDelete && onConfirm()}
            />

            {errorMessage ? (
              <ThemedText style={styles.error} accessibilityLiveRegion="polite">
                {errorMessage}
              </ThemedText>
            ) : null}

            <View style={styles.buttons}>
              <Pressable
                onPress={handleClose}
                disabled={isDeleting}
                accessibilityRole="button"
                style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }, isDeleting && styles.disabled]}
              >
                <ThemedText style={styles.buttonText}>Cancel</ThemedText>
              </Pressable>
              <Pressable
                onPress={onConfirm}
                disabled={!canDelete}
                accessibilityRole="button"
                accessibilityState={{ busy: isDeleting, disabled: !canDelete }}
                style={({ pressed }) => [
                  styles.button,
                  styles.buttonDanger,
                  pressed && { opacity: 0.7 },
                  !canDelete && !isDeleting && styles.disabled,
                ]}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color={Colors.danger} />
                ) : (
                  <ThemedText style={[styles.buttonText, { color: Colors.danger }]}>Delete account</ThemedText>
                )}
              </Pressable>
            </View>
            {isDeleting ? (
              <ThemedText type="muted" style={styles.progress}>
                Deleting your account. This takes a few seconds.
              </ThemedText>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '90%',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardRaised,
  },
  scrollContent: {
    padding: 20,
  },
  title: {
    marginBottom: 8,
  },
  body: {
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 8,
  },
  item: {
    fontSize: 15,
    lineHeight: 21,
    paddingLeft: 4,
  },
  label: {
    fontSize: 15,
    lineHeight: 21,
    marginTop: 8,
    marginBottom: 8,
  },
  labelWord: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.danger,
  },
  input: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    color: Colors.text,
    fontSize: 16,
    letterSpacing: 2,
  },
  error: {
    marginTop: 12,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.danger,
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 20,
  },
  button: {
    minWidth: 88,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDanger: {
    minWidth: 140,
    borderColor: withAlpha(Colors.danger, 0.5),
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '500',
  },
  disabled: {
    opacity: 0.4,
  },
  progress: {
    marginTop: 12,
    textAlign: 'right',
  },
});

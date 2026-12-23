import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors, withAlpha } from '@/constants/Colors';
import { WithdrawalConsent } from '@/components/legal/WithdrawalConsent';
import { MATCH_UNLOCK_PRICE_LABEL } from '@/lib/matchUnlock';
import { COACHING_SOON_LINK } from '@/constants/coachingComingSoon';

interface LockedMatchDetailProps {
  /** The other person's display name (free to show). */
  name: string;
  /** e.g. "Lover" (free to show). */
  relationshipLabel: string;
  onUnlock: () => void;
  isStartingCheckout: boolean;
  /** Back from Checkout, waiting for the payment to be confirmed. */
  isConfirming: boolean;
  /** Shown under the button (checkout failed, payment still pending…). */
  message: string | null;
  onCheckAgain?: () => void;
  /** Opens the coaching subscription paywall (every match unlocked). */
  onSubscribe?: () => void;
  /** Subscription off: a small "Coaching is coming soon" link (opens the info sheet) instead of the subscribe button. */
  onCoachingInfo?: () => void;
}

const BAR_WIDTHS = ['72%', '58%', '84%', '64%'] as const;
const LINE_WIDTHS = ['92%', '78%', '86%', '60%', '88%', '70%'] as const;

/**
 * A locked match: a blurred skeleton of the detail screen (placeholder shapes only:
 * the app has no score or texts for a locked match) and the unlock button.
 */
export function LockedMatchDetail({
  name,
  relationshipLabel,
  onUnlock,
  isStartingCheckout,
  isConfirming,
  message,
  onCheckAgain,
  onSubscribe,
  onCoachingInfo,
}: LockedMatchDetailProps) {
  // Required before paying; asked again for every match.
  const [hasConsented, setHasConsented] = useState(false);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <ThemedText style={styles.name} numberOfLines={1}>Match with {name}</ThemedText>
        <ThemedText type="muted">{relationshipLabel}</ThemedText>
      </View>

      <View style={styles.previewWrapper}>
        {/* Placeholder only: grey shapes in the layout of the real detail. */}
        <View style={styles.preview} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.avatarsRow}>
            <View style={styles.avatar} />
            <View style={styles.avatar} />
          </View>
          <ThemedText style={styles.fakeScore}>??%</ThemedText>
          <View style={[styles.line, { width: '40%', alignSelf: 'center' }]} />
          {BAR_WIDTHS.map((width, index) => (
            <View key={`bar-${index}`} style={styles.barRow}>
              <View style={[styles.line, styles.barLabel]} />
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width }]} />
              </View>
            </View>
          ))}
          <View style={styles.section}>
            {LINE_WIDTHS.map((width, index) => (
              <View key={`line-${index}`} style={[styles.line, { width }]} />
            ))}
          </View>
        </View>
        <BlurView
          intensity={40}
          tint="dark"
          style={StyleSheet.absoluteFill}
          // Android blurs only with this; elsewhere it's ignored.
          experimentalBlurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined}
        />
        <View style={styles.overlay}>
          <View style={styles.lockBadge}>
            <Ionicons name="lock-closed" size={26} color={Colors.text} />
          </View>
          <ThemedText style={styles.title}>See how you two match</ThemedText>
          <ThemedText type="secondary" style={styles.text}>
            Your score, the 4 areas, your strengths, challenges and tips for {name}.
          </ThemedText>
          {isConfirming ? (
            <View style={styles.confirming} accessibilityLiveRegion="polite">
              <ActivityIndicator color={Colors.text} />
              <ThemedText type="secondary">Confirming your payment…</ThemedText>
            </View>
          ) : (
            <>
              <WithdrawalConsent
                isChecked={hasConsented}
                onChange={setHasConsented}
                isDisabled={isStartingCheckout}
                style={styles.consent}
              />
              <AuraButton
                label={`Unlock for ${MATCH_UNLOCK_PRICE_LABEL}`}
                icon="lock-open"
                size="large"
                onPress={onUnlock}
                disabled={!hasConsented}
                isLoading={isStartingCheckout}
                style={styles.button}
              />
            </>
          )}
          {message ? (
            <ThemedText style={styles.message} accessibilityLiveRegion="polite">{message}</ThemedText>
          ) : null}
          {message && onCheckAgain && !isConfirming ? (
            <AuraButton label="Check again" variant="secondary" onPress={onCheckAgain} style={styles.button} />
          ) : null}
          <ThemedText type="muted" style={styles.note}>
            One-time payment for this match. Only you will see it: {name} unlocks it on their side.
          </ThemedText>
          {onSubscribe && !isConfirming ? (
            <AuraButton
              label="Or unlock every match with Coaching"
              variant="secondary"
              icon="compass-outline"
              onPress={onSubscribe}
              style={styles.button}
            />
          ) : null}
          {!onSubscribe && onCoachingInfo && !isConfirming ? (
            <Pressable
              onPress={onCoachingInfo}
              accessibilityRole="link"
              hitSlop={8}
              style={({ pressed }) => [styles.soonLink, pressed && { opacity: 0.7 }]}
            >
              <ThemedText type="muted" style={styles.soonLinkText}>{COACHING_SOON_LINK}</ThemedText>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const LINE_COLOR = withAlpha(Colors.text, 0.14);

const styles = StyleSheet.create({
  soonLink: {
    alignSelf: 'center',
    marginTop: 14,
    paddingVertical: 4,
  },
  soonLinkText: {
    fontSize: 13,
    lineHeight: 18,
    textDecorationLine: 'underline',
  },
  consent: {
    marginTop: 12,
  },
  container: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 32,
  },
  header: {
    alignItems: 'center',
    marginBottom: 16,
    gap: 4,
  },
  name: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '500',
  },
  previewWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  preview: {
    padding: 24,
    gap: 14,
    // Tall enough for the overlay (button, message and note) on narrow screens.
    minHeight: 520,
  },
  avatarsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 40,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: LINE_COLOR,
  },
  fakeScore: {
    fontSize: 44,
    lineHeight: 52,
    fontWeight: '500',
    textAlign: 'center',
    color: Colors.textMuted,
  },
  line: {
    height: 10,
    borderRadius: 5,
    backgroundColor: LINE_COLOR,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  barLabel: {
    width: 80,
  },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: withAlpha(Colors.text, 0.06),
  },
  barFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: LINE_COLOR,
  },
  section: {
    gap: 10,
    marginTop: 8,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  lockBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: withAlpha(Colors.background, 0.6),
    marginBottom: 14,
  },
  title: {
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 6,
  },
  text: {
    textAlign: 'center',
    marginBottom: 18,
  },
  button: {
    alignSelf: 'stretch',
    marginBottom: 10,
  },
  confirming: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    color: Colors.textSecondary,
    marginBottom: 10,
  },
  note: {
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
  },
});

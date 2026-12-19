import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors, withAlpha } from '@/constants/Colors';
import { SUBSCRIPTION_PRICES, SUBSCRIPTION_TRIAL_DAYS, SubscriptionPlan } from '@/lib/subscription';
import { COACHING_NAME } from '@/constants/Brand';
import { LegalLinks } from '@/components/legal/LegalLinks';
import { WithdrawalConsent } from '@/components/legal/WithdrawalConsent';

interface PaywallModalProps {
  visible: boolean;
  /** One free trial per user (the server decides; this only changes the copy). */
  isTrialAvailable: boolean;
  isStartingCheckout: boolean;
  /** Back from Checkout (native), waiting for Stripe's confirmation. */
  isConfirming: boolean;
  message: string | null;
  onSubscribe: (plan: SubscriptionPlan) => void;
  onClose: () => void;
}

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const ACCENT = '#7F77DD';

const BENEFITS: { icon: IoniconName; title: string; text: string }[] = [
  { icon: 'checkmark-done-outline', title: 'A daily action per match', text: 'One small, concrete step a day, picked for the two of you.' },
  { icon: 'stats-chart-outline', title: 'Weekly check-in', text: 'Rate how it went, then keep your focus or switch.' },
  { icon: 'lock-open-outline', title: 'All match details unlocked', text: 'Every score, area and insight, for every match.' },
];

const PLANS: { id: SubscriptionPlan; title: string; badge?: string }[] = [
  { id: 'yearly', title: 'Yearly', badge: 'BEST VALUE' },
  { id: 'monthly', title: 'Monthly' },
];

const TRIAL_STEPS: { day: string; text: string }[] = [
  { day: 'Today', text: 'Everything unlocked' },
  { day: 'Day 5', text: 'Stripe reminds you before the trial ends' },
  { day: `Day ${SUBSCRIPTION_TRIAL_DAYS}`, text: 'Billing starts. Cancel anytime before' },
];

/**
 * The coaching subscription paywall. Opened through useSubscription().openPaywall(),
 * which also runs Checkout (context/SubscriptionContext.tsx).
 */
export function PaywallModal({
  visible,
  isTrialAvailable,
  isStartingCheckout,
  isConfirming,
  message,
  onSubscribe,
  onClose,
}: PaywallModalProps) {
  const [plan, setPlan] = useState<SubscriptionPlan>('yearly');
  // Required before paying; asked again each time the paywall opens.
  const [hasConsented, setHasConsented] = useState(false);

  // Fresh state each time it opens (adjusted during render, not in an effect).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setPlan('yearly');
      setHasConsented(false);
    }
  }

  const ctaLabel = isTrialAvailable ? 'Start free trial' : `Subscribe for ${SUBSCRIPTION_PRICES[plan].perLabel}`;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={styles.screen}>
        <SafeAreaView style={styles.safe}>
          <ScrollView contentContainerStyle={styles.content}>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.close, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </Pressable>

            <View style={[styles.avatarGlow, styles.iconCircle, { shadowColor: ACCENT, backgroundColor: withAlpha(ACCENT, 0.16) }]}>
              <Ionicons name="compass-outline" size={34} color={ACCENT} />
            </View>
            <ThemedText style={[styles.eyebrow, { color: ACCENT }]}>{COACHING_NAME.toUpperCase()}</ThemedText>
            <ThemedText style={styles.title} accessibilityRole="header">
              Your coach for every relationship
            </ThemedText>

            <View style={styles.benefits}>
              {BENEFITS.map(benefit => (
                <View key={benefit.title} style={styles.benefit}>
                  <View style={[styles.benefitIcon, { backgroundColor: withAlpha(ACCENT, 0.14) }]}>
                    <Ionicons name={benefit.icon} size={18} color={ACCENT} />
                  </View>
                  <View style={styles.benefitText}>
                    <ThemedText style={styles.benefitTitle}>{benefit.title}</ThemedText>
                    <ThemedText type="secondary" style={styles.benefitBody}>{benefit.text}</ThemedText>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.plans} accessibilityRole="radiogroup">
              {PLANS.map(option => {
                const isSelected = option.id === plan;
                const price = SUBSCRIPTION_PRICES[option.id].perLabel;
                const note = isTrialAvailable ? `${SUBSCRIPTION_TRIAL_DAYS} days free` : undefined;
                return (
                  <Pressable
                    key={option.id}
                    onPress={() => setPlan(option.id)}
                    accessibilityRole="radio"
                    aria-checked={isSelected}
                    accessibilityLabel={`${option.title}, ${price}${note ? `, ${note}` : ''}`}
                    style={({ pressed }) => [
                      styles.plan,
                      isSelected && { borderColor: ACCENT, backgroundColor: withAlpha(ACCENT, 0.1) },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    {option.badge ? (
                      <View style={[styles.badge, { backgroundColor: ACCENT }]}>
                        <ThemedText style={styles.badgeText}>{option.badge}</ThemedText>
                      </View>
                    ) : null}
                    <View style={[styles.radio, isSelected && { borderColor: ACCENT }]}>
                      {isSelected ? <View style={[styles.radioDot, { backgroundColor: ACCENT }]} /> : null}
                    </View>
                    <View style={styles.planText}>
                      <ThemedText style={styles.planTitle}>{option.title}</ThemedText>
                      {note ? <ThemedText style={[styles.planNote, { color: ACCENT }]}>{note}</ThemedText> : null}
                    </View>
                    <ThemedText style={styles.planPrice}>{price}</ThemedText>
                  </Pressable>
                );
              })}
            </View>

            {isTrialAvailable ? (
              <View style={styles.timeline}>
                {TRIAL_STEPS.map((step, index) => (
                  <View key={step.day} style={styles.step}>
                    <View style={styles.stepRail}>
                      <View style={[styles.stepDot, index === 0 && { backgroundColor: ACCENT, borderColor: ACCENT }]} />
                      {index < TRIAL_STEPS.length - 1 ? <View style={styles.stepLine} /> : null}
                    </View>
                    <View style={styles.stepText}>
                      <ThemedText style={styles.stepDay}>{step.day}</ThemedText>
                      <ThemedText type="secondary" style={styles.stepBody}>{step.text}</ThemedText>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {isConfirming ? (
              <View style={styles.confirming} accessibilityLiveRegion="polite">
                <ActivityIndicator color={Colors.text} />
                <ThemedText type="secondary">Confirming your subscription…</ThemedText>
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
                  label={ctaLabel}
                  onPress={() => onSubscribe(plan)}
                  disabled={!hasConsented}
                  isLoading={isStartingCheckout}
                  size="large"
                  style={[styles.cta, { shadowColor: ACCENT }]}
                />
              </>
            )}
            {message ? (
              <ThemedText style={styles.message} accessibilityLiveRegion="polite">{message}</ThemedText>
            ) : null}
            <ThemedText type="muted" style={styles.legal}>
              {isTrialAvailable
                ? `Free for ${SUBSCRIPTION_TRIAL_DAYS} days, then ${SUBSCRIPTION_PRICES[plan].perLabel}. `
                : ''}
              Cancel anytime in Account → Manage subscription.
            </ThemedText>
            <LegalLinks onBeforeNavigate={onClose} style={styles.legalLinks} />
            <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.notNow, pressed && { opacity: 0.7 }]}>
              <ThemedText type="secondary" style={styles.notNowText}>Not now</ThemedText>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  safe: {
    flex: 1,
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  close: {
    alignSelf: 'flex-end',
    padding: 6,
    marginBottom: 4,
  },
  avatarGlow: {
    borderRadius: 999,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 28,
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 3,
    marginBottom: 8,
  },
  title: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 24,
  },
  benefits: {
    alignSelf: 'stretch',
    gap: 14,
    marginBottom: 24,
  },
  benefit: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  benefitIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitText: {
    flex: 1,
  },
  benefitTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
  },
  benefitBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  plans: {
    alignSelf: 'stretch',
    gap: 10,
    marginBottom: 20,
  },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  badge: {
    position: 'absolute',
    top: -10,
    right: 14,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 1,
    color: Colors.onPrimary,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  planText: {
    flex: 1,
  },
  planTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
  },
  planNote: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  planPrice: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.textSecondary,
  },
  timeline: {
    alignSelf: 'stretch',
    marginBottom: 24,
    paddingHorizontal: 4,
  },
  step: {
    flexDirection: 'row',
    gap: 12,
  },
  stepRail: {
    alignItems: 'center',
    width: 14,
  },
  stepDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Colors.textMuted,
    marginTop: 4,
  },
  stepLine: {
    flex: 1,
    width: 2,
    minHeight: 22,
    backgroundColor: Colors.border,
    marginVertical: 2,
  },
  stepText: {
    flex: 1,
    paddingBottom: 12,
  },
  stepDay: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  stepBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  cta: {
    alignSelf: 'stretch',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
  },
  iconCircle: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirming: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
  },
  message: {
    marginTop: 12,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    color: Colors.danger,
  },
  legal: {
    marginTop: 12,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  consent: {
    marginTop: 12,
  },
  legalLinks: {
    marginTop: 4,
  },
  notNow: {
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  notNowText: {
    fontSize: 15,
  },
});

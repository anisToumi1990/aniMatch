import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScreenBackground } from '@/components/ScreenBackground';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { APP_WORDMARK } from '@/constants/Brand';
import { Colors } from '@/constants/Colors';
import { parseOptOutToken } from '@/lib/inviteEmail';
import { confirmInviteEmailOptOut } from '@/lib/supabase/inviteEmail';

type Step = 'ask' | 'saving' | 'done' | 'error';

/**
 * /unsubscribe?t=<token>: the "Stop these emails" link in an invite email. A public static route
 * (AuthGuard lets everyone in). Opening it changes nothing, because email scanners and link
 * previews open links: the opt-out is saved only when the person presses the button.
 */
export default function UnsubscribeScreen() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const token = parseOptOutToken(t);
  const router = useRouter();
  const [step, setStep] = useState<Step>('ask');

  async function handleConfirm() {
    if (!token || step === 'saving') return;
    setStep('saving');
    setStep((await confirmInviteEmailOptOut(token)) ? 'done' : 'error');
  }

  function renderContent() {
    if (!token) {
      return (
        <View style={styles.content}>
          <ThemedText style={styles.title}>This link doesn&apos;t work</ThemedText>
          <ThemedText type="secondary" style={styles.text}>
            Check that you opened the whole link from the email. Or write to support@animatchaura.com and we will stop
            the emails for you.
          </ThemedText>
        </View>
      );
    }
    if (step === 'done') {
      return (
        <>
          <View style={styles.content}>
            <ThemedText style={styles.title}>Done</ThemedText>
            <ThemedText type="secondary" style={styles.text}>
              We won&apos;t send invite emails to this address any more.
            </ThemedText>
          </View>
          <View style={styles.actions}>
            <AuraButton label="Close" variant="secondary" size="large" onPress={() => router.replace('/welcome')} style={styles.button} />
          </View>
        </>
      );
    }
    return (
      <>
        <View style={styles.content}>
          <ThemedText style={styles.title}>Stop these emails?</ThemedText>
          <ThemedText type="secondary" style={styles.text}>
            We will stop sending invite emails to this address, for good. Anyone can still share an invite link with you
            themselves.
          </ThemedText>
          {step === 'error' ? (
            <ThemedText style={styles.error} accessibilityRole="alert">
              We couldn&apos;t save that. Please try again, or write to support@animatchaura.com.
            </ThemedText>
          ) : null}
        </View>
        <View style={styles.actions}>
          <AuraButton
            label="Stop these emails"
            size="large"
            onPress={handleConfirm}
            isLoading={step === 'saving'}
            style={styles.button}
          />
        </View>
      </>
    );
  }

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <ThemedText type="wordmark" style={styles.wordmark} numberOfLines={1}>{APP_WORDMARK}</ThemedText>
        {renderContent()}
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  wordmark: {
    textAlign: 'center',
    marginTop: 24,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 12,
  },
  text: {
    textAlign: 'center',
  },
  error: {
    textAlign: 'center',
    marginTop: 16,
    color: Colors.danger,
  },
  actions: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  button: {
    alignSelf: 'stretch',
  },
});

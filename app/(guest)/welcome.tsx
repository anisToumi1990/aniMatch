import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScreenBackground } from '@/components/ScreenBackground';
import { ThemedText } from '@/components/ThemedText';
import { AuraAvatar } from '@/components/AuraAvatar';
import { AuraButton } from '@/components/AuraButton';
import { LegalConsent } from '@/components/legal/LegalLinks';
import { Colors } from '@/constants/Colors';
import { APP_WORDMARK } from '@/constants/Brand';
import { dismissAccountDeletedNotice, hasAccountDeletedNotice } from '@/lib/accountDeletion';

/** First screen when signed out: start the quiz without an account, or log in. */
export default function WelcomeScreen() {
  const router = useRouter();
  // Shown once, right after "Delete account".
  const [isDeletedNoticeVisible, setIsDeletedNoticeVisible] = useState(() => hasAccountDeletedNotice());

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        {isDeletedNoticeVisible ? (
          <Pressable
            onPress={() => {
              dismissAccountDeletedNotice();
              setIsDeletedNoticeVisible(false);
            }}
            accessibilityRole="button"
            accessibilityLabel="Your account was deleted. Dismiss"
            accessibilityLiveRegion="polite"
            style={styles.notice}
          >
            <ThemedText style={styles.noticeText}>Your account was deleted. Take care of that aura.</ThemedText>
            <ThemedText type="secondary" style={styles.noticeClose}>✕</ThemedText>
          </Pressable>
        ) : null}
        <View style={styles.content}>
          <ThemedText type="wordmark" style={styles.wordmark} numberOfLines={1}>{APP_WORDMARK}</ThemedText>
          <AuraAvatar animalName="Fox" size="large" />
          <ThemedText style={styles.title}>What&apos;s your aura?</ThemedText>
          <ThemedText type="secondary" style={styles.pitch}>
            Answer 15 quick questions and meet the animal that matches your vibe.
          </ThemedText>
        </View>
        <View style={styles.actions}>
          <AuraButton
            label="Take the quiz"
            icon="sparkles"
            size="large"
            onPress={() => router.push('/guest-quiz')}
            style={styles.button}
          />
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            accessibilityRole="link"
            style={({ pressed }) => [styles.loginLink, pressed && { opacity: 0.7 }]}
          >
            <ThemedText type="secondary" style={styles.loginText}>
              Already have an account? <ThemedText style={styles.loginEmphasis}>Log in</ThemedText>
            </ThemedText>
          </Pressable>
          <LegalConsent style={styles.consent} />
        </View>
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
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 440,
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  noticeText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
  },
  noticeClose: {
    marginLeft: 12,
    fontSize: 14,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  wordmark: {
    marginBottom: 32,
  },
  title: {
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 28,
    marginBottom: 12,
  },
  pitch: {
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  button: {
    alignSelf: 'stretch',
  },
  consent: {
    marginTop: 10,
  },
  loginLink: {
    marginTop: 18,
    paddingVertical: 6,
    alignItems: 'center',
  },
  loginText: {
    fontSize: 15,
  },
  loginEmphasis: {
    fontSize: 15,
    color: Colors.text,
    fontWeight: '500',
  },
});

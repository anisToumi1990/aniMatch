import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScreenBackground } from '@/components/ScreenBackground';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { AuraSilhouette } from '@/components/quiz/AuraSilhouette';
import { Colors } from '@/constants/Colors';
import { loadPendingGuestResult } from '@/lib/guestQuiz';
import { fetchAnimalAura } from '@/lib/supabase/quiz';

/**
 * End of the guest quiz: the aura as a blurred silhouette (never its name), and sign up / log in
 * to see it. The result is saved to the account after sign-in (QuizContext).
 */
export default function AuraReadyScreen() {
  const router = useRouter();
  // Only used to pick the silhouette image, never shown.
  const [animalName, setAnimalName] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    loadPendingGuestResult()
      .then(async pending => {
        if (isCancelled) return;
        // Nothing waiting (expired, or another tab used it): start again.
        if (!pending) {
          router.replace('/welcome');
          return;
        }
        const aura = await fetchAnimalAura(pending.auraId);
        if (!isCancelled) setAnimalName(aura.name);
      })
      .catch(error => console.error('Error loading the guest aura:', error));
    return () => {
      isCancelled = true;
    };
  }, [router]);

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <View style={styles.content}>
          <AuraSilhouette animalName={animalName} />
          <ThemedText style={styles.title}>Your aura is ready</ThemedText>
          <ThemedText type="secondary" style={styles.text}>
            Create a free account to reveal it, then see how you match with the people you invite.
          </ThemedText>
        </View>
        <View style={styles.actions}>
          <AuraButton
            label="Sign up to meet your aura"
            size="large"
            onPress={() => router.push('/(auth)/register')}
            style={styles.button}
          />
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            accessibilityRole="link"
            style={({ pressed }) => [styles.loginLink, pressed && { opacity: 0.7 }]}
          >
            <ThemedText type="secondary" style={styles.loginText}>
              I already have an account – <ThemedText style={styles.loginEmphasis}>Log in</ThemedText>
            </ThemedText>
          </Pressable>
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
    marginTop: 28,
    marginBottom: 12,
  },
  text: {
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

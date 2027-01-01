import { ThemeProvider } from 'expo-router/react-navigation';
import { useFonts } from 'expo-font';
import { Stack, Slot, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { QuizProvider } from '../context/QuizContext';
import { NotificationsProvider } from '../context/NotificationsContext';
import { SubscriptionProvider } from '../context/SubscriptionContext';
import 'react-native-url-polyfill/auto';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors } from '@/constants/Colors';
import { NavigationTheme } from '@/constants/Theme';
import { GuestResultPrompt } from '@/components/quiz/GuestResultPrompt';
import { PendingInviteClaimer } from '@/components/invite/PendingInviteClaimer';
import { WebHead } from '@/components/web/WebHead';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

// This is the main layout of the app
// It wraps all the screens in our app
export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  return (
    <>
      {/* Outside the font gate so the static export always includes it. */}
      <WebHead />
      {loaded ? <AppProviders /> : null}
    </>
  );
}

function AppProviders() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <QuizProvider>
          <NotificationsProvider>
            <SubscriptionProvider>
              <ThemeProvider value={NavigationTheme}>
                <StatusBar style="light" />
                <AuthGuard />
              </ThemeProvider>
            </SubscriptionProvider>
          </NotificationsProvider>
        </QuizProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

/**
 * Redirects by auth state (segments[0] = the route group):
 * - signed out: (auth) and (guest) (welcome, guest quiz, teaser) are allowed, anything else → /welcome
 * - signed in, email not confirmed: → (verification)
 * - signed in and confirmed: (auth), (guest) and (verification) → (tabs)
 * With "Confirm email" off in Supabase, sign-up returns a confirmed session and goes straight to (tabs).
 * The legal pages (app/privacy.tsx, terms.tsx, support.tsx) are open to everyone, signed in or not.
 * The invite-email opt-out page (app/unsubscribe.tsx) is open to everyone too (it needs a button press).
 * The invite link screen (app/invite.tsx, segment 'invite') is open to everyone: it handles each
 * state itself (preview when signed out, claim when signed in, verification when unconfirmed).
 */
function AuthGuard() {
  const { session, isLoading, isEmailConfirmed } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    // Widened: typed routes are generated at `expo start` and may not know new files yet.
    const group: string | undefined = segments[0];
    const isSignedOutGroup = group === '(auth)' || group === '(guest)';
    const inVerificationGroup = group === '(verification)';
    if (group === 'invite' || group === 'privacy' || group === 'terms' || group === 'support' || group === 'unsubscribe') return;

    if (!session) {
      if (!isSignedOutGroup) router.replace('/welcome');
    } else if (!isEmailConfirmed) {
      if (!inVerificationGroup) router.replace('/(verification)');
    } else if (isSignedOutGroup || inVerificationGroup) {
      router.replace('/(tabs)');
    }
  }, [session, isLoading, isEmailConfirmed, segments]);

  return (
    <>
      <Slot />
      {/* Guest quiz result found after sign-in while the account already has one. */}
      <GuestResultPrompt />
      {/* Invite link opened while signed out: claimed after sign-in. */}
      <PendingInviteClaimer />
    </>
  );
}

// Email verification screen component
function EmailVerificationScreen() {
  const { signOut } = useAuth();
  const router = useRouter();

  const handleSignOut = async () => {
    await signOut();
    router.replace('/welcome');
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.content}>
        <Text style={styles.title}>Email verification required</Text>
        <Text style={styles.message}>
          Please check your email and click the verification link to activate your account.
        </Text>
        <Text style={styles.subMessage}>
          If you don't see the email, check your spam folder.
        </Text>
        <TouchableOpacity style={styles.button} onPress={handleSignOut}>
          <Text style={styles.buttonText}>Sign out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// Create a verification screen route
export function VerificationScreen() {
  return <EmailVerificationScreen />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: '500',
    marginBottom: 20,
    textAlign: 'center',
    color: Colors.text,
  },
  message: {
    fontSize: 16,
    marginBottom: 10,
    textAlign: 'center',
    lineHeight: 24,
    color: Colors.text,
  },
  subMessage: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 30,
    textAlign: 'center',
  },
  button: {
    backgroundColor: Colors.primary,
    padding: 15,
    borderRadius: 999,
    width: '100%',
    alignItems: 'center',
  },
  buttonText: {
    color: Colors.onPrimary,
    fontWeight: '500',
    fontSize: 16,
  },
});

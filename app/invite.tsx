import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ScreenBackground } from '@/components/ScreenBackground';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { AuraAvatar } from '@/components/AuraAvatar';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/context/AuthContext';
import {
  InviteClaimStatus,
  InvitePreview,
  InvitePreviewStatus,
  formatInviteRelationshipType,
  getClaimDestination,
  getInviteProblem,
  isFinalClaimStatus,
  parseInviteToken,
} from '@/lib/inviteLink';
import { claimInvite, getInvitePreview } from '@/lib/supabase/inviteLinks';
import { clearPendingInvite, savePendingInvite } from '@/lib/pendingInvite';
import { loadPendingGuestResult } from '@/lib/guestQuiz';
import { APP_NAME, APP_WORDMARK } from '@/constants/Brand';

type ScreenState =
  | { kind: 'loading' }
  | { kind: 'preview'; preview: InvitePreview; hasGuestResult: boolean }
  | { kind: 'problem'; status: InvitePreviewStatus | InviteClaimStatus; inviterFirstName: string | null }
  | { kind: 'error' };

/**
 * /invite?t=<token>: a static route (Firebase serves dist/invite.html, no rewrite needed).
 * AuthGuard lets everyone in here.
 * - Signed out: who invited you + "Take the quiz" (guest quiz). The token is kept on the
 *   device and claimed after sign-up / login (PendingInviteClaimer).
 * - Signed in, email not confirmed: keeps the token, then the verification screen.
 * - Signed in: claims right away, then the match (or the quiz if there's no result yet).
 */
export default function InviteScreen() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const token = parseInviteToken(t);
  const router = useRouter();
  const { session, isLoading: isAuthLoading, isEmailConfirmed } = useAuth();
  const isSignedIn = !!session;
  const [screenState, setState] = useState<ScreenState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt(value => value + 1);
  }, []);

  useEffect(() => {
    if (isAuthLoading || !token) return;
    let isCancelled = false;

    async function openSignedOut(currentToken: string) {
      const preview = await getInvitePreview(currentToken);
      if (isCancelled) return;
      if (preview.status !== 'valid') {
        setState({ kind: 'problem', status: preview.status, inviterFirstName: preview.inviterFirstName });
        return;
      }
      await savePendingInvite(currentToken);
      const hasGuestResult = (await loadPendingGuestResult()) !== null;
      if (!isCancelled) setState({ kind: 'preview', preview, hasGuestResult });
    }

    async function openSignedIn(currentToken: string) {
      const result = await claimInvite(currentToken);
      if (isFinalClaimStatus(result.status)) await clearPendingInvite(currentToken);
      if (isCancelled) return;
      if (result.status === 'claimed') {
        router.replace(getClaimDestination(result));
        return;
      }
      setState({ kind: 'problem', status: result.status, inviterFirstName: result.inviterFirstName });
    }

    async function open(currentToken: string) {
      try {
        if (!isSignedIn) {
          await openSignedOut(currentToken);
        } else if (!isEmailConfirmed) {
          await savePendingInvite(currentToken);
          if (!isCancelled) router.replace('/(verification)');
        } else {
          await openSignedIn(currentToken);
        }
      } catch (error) {
        console.error('Error opening the invite:', error);
        if (!isCancelled) setState({ kind: 'error' });
      }
    }

    open(token);
    return () => {
      isCancelled = true;
    };
  }, [token, isSignedIn, isEmailConfirmed, isAuthLoading, attempt, router]);

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        {renderContent()}
      </SafeAreaView>
    </ScreenBackground>
  );

  function renderContent() {
    // A missing or malformed token never reaches the database.
    const state: ScreenState = token ? screenState : { kind: 'problem', status: 'not_found', inviterFirstName: null };
    if (state.kind === 'loading') {
      return (
        <View style={styles.content}>
          <ActivityIndicator size="large" color={Colors.textSecondary} />
        </View>
      );
    }

    if (state.kind === 'error') {
      return (
        <>
          <View style={styles.content}>
            <ThemedText style={styles.title}>Couldn&apos;t open this invite</ThemedText>
            <ThemedText type="secondary" style={styles.text}>
              Check your connection and try again.
            </ThemedText>
          </View>
          <View style={styles.actions}>
            <AuraButton label="Try again" size="large" onPress={retry} style={styles.button} />
          </View>
        </>
      );
    }

    if (state.kind === 'problem') {
      const problem = getInviteProblem(state.status, state.inviterFirstName);
      const isAlreadyMatched = state.status === 'already_matched' && isSignedIn;
      return (
        <>
          <View style={styles.content}>
            <ThemedText type="wordmark" style={styles.wordmark} numberOfLines={1}>{APP_WORDMARK}</ThemedText>
            <ThemedText style={styles.title}>{problem?.title ?? "This invite can't be used"}</ThemedText>
            {problem ? (
              <ThemedText type="secondary" style={styles.text}>{problem.message}</ThemedText>
            ) : null}
          </View>
          <View style={styles.actions}>
            {isAlreadyMatched ? (
              <AuraButton
                label="Open Compatibility"
                size="large"
                onPress={() => router.replace('/compatibility')}
                style={styles.button}
              />
            ) : (
              <AuraButton
                label={isSignedIn ? `Go to ${APP_NAME}` : 'Discover your aura'}
                size="large"
                onPress={() => router.replace(isSignedIn ? '/(tabs)' : '/welcome')}
                style={styles.button}
              />
            )}
          </View>
        </>
      );
    }

    const { preview, hasGuestResult } = state;
    const name = preview.inviterFirstName ?? 'Someone';
    return (
      <>
        <View style={styles.content}>
          <ThemedText type="wordmark" style={styles.wordmark} numberOfLines={1}>{APP_WORDMARK}</ThemedText>
          <AuraAvatar animalName="Fox" size="large" />
          <ThemedText style={styles.title}>{name} invited you</ThemedText>
          {preview.relationshipType ? (
            <View style={styles.typeChip}>
              <ThemedText style={styles.typeChipText}>
                {formatInviteRelationshipType(preview.relationshipType)}
              </ThemedText>
            </View>
          ) : null}
          <ThemedText type="secondary" style={styles.text}>
            {hasGuestResult
              ? `Your aura is ready. Create a free account to see how you and ${name} match.`
              : `Answer 15 quick questions to meet your aura, then see how you and ${name} match.`}
          </ThemedText>
        </View>
        <View style={styles.actions}>
          {hasGuestResult ? (
            <AuraButton
              label="Sign up to see your match"
              size="large"
              onPress={() => router.push('/(auth)/register')}
              style={styles.button}
            />
          ) : (
            <AuraButton
              label="Take the quiz"
              icon="sparkles"
              size="large"
              onPress={() => router.push('/guest-quiz')}
              style={styles.button}
            />
          )}
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            accessibilityRole="link"
            style={({ pressed }) => [styles.loginLink, pressed && { opacity: 0.7 }]}
          >
            <ThemedText type="secondary" style={styles.loginText}>
              Already have an account? <ThemedText style={styles.loginEmphasis}>Log in</ThemedText>
            </ThemedText>
          </Pressable>
        </View>
      </>
    );
  }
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
  wordmark: {
    marginBottom: 32,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 28,
    marginBottom: 12,
  },
  typeChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardRaised,
    marginBottom: 16,
  },
  typeChipText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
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

import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/context/AuthContext';
import {
  InviteClaimStatus,
  getClaimDestination,
  getInviteProblem,
  isFinalClaimStatus,
} from '@/lib/inviteLink';
import { clearHeldInvite, clearPendingInvite, loadPendingInvite } from '@/lib/pendingInvite';
import { decidePendingInvite, readPendingInviteMetadata } from '@/lib/pendingInviteSignup';
import { claimInvite } from '@/lib/supabase/inviteLinks';
import { clearPendingInviteMetadata } from '@/lib/supabase/signUpFlow';
import { useQuiz } from '@/context/QuizContext';

interface Problem {
  status: InviteClaimStatus;
  inviterFirstName: string | null;
}

/**
 * Claims an invite link opened before sign-up, once the user is signed in with a confirmed email.
 * Rendered once, in AuthGuard. The claim is automatic (no question asked), as before.
 * - Which link: the token in the account's metadata first (it went with the sign-up, so it works
 *   when the confirmation link opened in another browser); the copy on this device only as a
 *   fallback while it is fresh (shared phones). Both are cleared afterwards (lib/pendingInviteSignup.ts).
 * - Order: waits for QuizContext to save the pending quiz result first, so the match can be computed.
 * - Claimed: with a pending quiz just saved the result screen is already open (the match shows in
 *   Compatibility); otherwise this opens the match, or the quiz.
 * - Can't be used (expired, used, own invite, already matched, not found): a short message; dropped.
 *   Sign-in is never blocked: this only shows a message over the app.
 * - Network error / email not confirmed: kept (account or device), tried again on the next sign-in.
 */
export function PendingInviteClaimer() {
  const { session, isLoading, isEmailConfirmed } = useAuth();
  const { isSignInSettled, didSavePendingQuiz } = useQuiz();
  const userId = session?.user?.id;
  const userMetadata = session?.user?.user_metadata;
  const router = useRouter();
  const segments = useSegments();
  // The invite screen claims its own token.
  const isOnInviteScreen = segments[0] === 'invite';
  const [problem, setProblem] = useState<Problem | null>(null);
  // The user + token being claimed, so effect re-runs don't claim twice.
  const handledRef = useRef<string | null>(null);
  const metadataRef = useRef<unknown>(undefined);
  metadataRef.current = userMetadata;
  const didSaveQuizRef = useRef(false);
  didSaveQuizRef.current = didSavePendingQuiz;

  useEffect(() => {
    if (isLoading || !userId || !isEmailConfirmed || isOnInviteScreen || !isSignInSettled) return;

    async function clearEverywhere(token: string | null) {
      await clearPendingInviteMetadata();
      await clearPendingInvite(token ?? undefined);
      await clearHeldInvite();
    }

    async function claimPendingInvite(currentUserId: string) {
      const metadata = readPendingInviteMetadata(metadataRef.current);
      // The device copy is only looked at when the account carries no entry.
      const local = metadata.hasEntry ? null : await loadPendingInvite();
      const decision = decidePendingInvite({ metadata, local });
      if (decision.action === 'none') return;

      const key = `${currentUserId}:${decision.action === 'claim' ? decision.token : 'discard'}`;
      if (handledRef.current === key) return;
      handledRef.current = key;

      if (decision.action === 'discard') {
        await clearEverywhere(null);
        await clearPendingInvite();
        return;
      }
      try {
        const result = await claimInvite(decision.token);
        if (!isFinalClaimStatus(result.status)) {
          handledRef.current = null;
          return;
        }
        // Done with it, whatever the outcome: both copies go (a different leftover one too).
        await clearEverywhere(decision.token);
        await clearPendingInvite();
        if (result.status === 'claimed') {
          if (!didSaveQuizRef.current) router.replace(getClaimDestination(result));
          return;
        }
        setProblem({ status: result.status, inviterFirstName: result.inviterFirstName });
      } catch (error) {
        // Kept (account or device): tried again on the next sign-in or app start.
        handledRef.current = null;
        console.error('Error claiming the invite link:', error);
      }
    }

    claimPendingInvite(userId);
  }, [userId, isLoading, isEmailConfirmed, isOnInviteScreen, isSignInSettled, router]);

  const copy = problem ? getInviteProblem(problem.status, problem.inviterFirstName) : null;
  const isAlreadyMatched = problem?.status === 'already_matched';

  function handleOpenCompatibility() {
    setProblem(null);
    router.navigate('/compatibility');
  }

  return (
    <Modal visible={copy !== null} transparent animationType="fade" onRequestClose={() => setProblem(null)}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <ThemedText style={styles.title}>{copy?.title}</ThemedText>
          <ThemedText type="secondary" style={styles.text}>{copy?.message}</ThemedText>
          <View style={styles.buttons}>
            {isAlreadyMatched ? (
              <AuraButton label="Open Compatibility" onPress={handleOpenCompatibility} style={styles.button} />
            ) : null}
            <AuraButton
              label="OK"
              variant={isAlreadyMatched ? 'secondary' : 'primary'}
              onPress={() => setProblem(null)}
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
  buttons: {
    gap: 10,
  },
  button: {
    alignSelf: 'stretch',
  },
});

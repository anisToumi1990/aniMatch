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
import { clearPendingInvite, loadPendingInvite } from '@/lib/pendingInvite';
import { loadPendingGuestResult } from '@/lib/guestQuiz';
import { claimInvite } from '@/lib/supabase/inviteLinks';

interface Problem {
  status: InviteClaimStatus;
  inviterFirstName: string | null;
}

/**
 * Claims an invite link opened while signed out (lib/pendingInvite.ts) once the user is
 * signed in with a confirmed email. Rendered once, in AuthGuard.
 * - Claimed: with a guest quiz result waiting, QuizContext opens the result screen (and the
 *   match appears in Compatibility); otherwise this opens the match, or the quiz.
 * - Can't be used (expired, used, own invite, already matched): a short message; dropped.
 * - Network error / email not confirmed: kept on the device, tried again on the next sign-in.
 */
export function PendingInviteClaimer() {
  const { session, isLoading, isEmailConfirmed } = useAuth();
  const userId = session?.user?.id;
  const router = useRouter();
  const segments = useSegments();
  // The invite screen claims its own token.
  const isOnInviteScreen = segments[0] === 'invite';
  const [problem, setProblem] = useState<Problem | null>(null);
  // The user + token being claimed, so effect re-runs don't claim twice.
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (isLoading || !userId || !isEmailConfirmed || isOnInviteScreen) return;

    async function claimPendingInvite(currentUserId: string) {
      const pending = await loadPendingInvite();
      if (!pending) return;
      const key = `${currentUserId}:${pending.token}`;
      if (handledRef.current === key) return;
      handledRef.current = key;

      // Read before claiming: QuizContext clears it once the guest result is saved.
      const hasGuestResult = (await loadPendingGuestResult()) !== null;
      try {
        const result = await claimInvite(pending.token);
        if (!isFinalClaimStatus(result.status)) {
          handledRef.current = null;
          return;
        }
        await clearPendingInvite(pending.token);
        if (result.status === 'claimed') {
          if (!hasGuestResult) router.replace(getClaimDestination(result));
          return;
        }
        setProblem({ status: result.status, inviterFirstName: result.inviterFirstName });
      } catch (error) {
        // Kept on the device: tried again on the next sign-in or app start.
        handledRef.current = null;
        console.error('Error claiming the invite link:', error);
      }
    }

    claimPendingInvite(userId);
  }, [userId, isLoading, isEmailConfirmed, isOnInviteScreen, router]);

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

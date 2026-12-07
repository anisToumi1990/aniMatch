import React, { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/context/AuthContext';
import { getFirstName } from '@/lib/names';
import {
  DEFAULT_INVITE_ORIGIN,
  INVITE_LINK_TTL_DAYS,
  INVITE_RELATIONSHIP_TYPES,
  InviteRelationshipType,
  buildInviteShareMessage,
  buildInviteUrl,
  formatInviteRelationshipType,
} from '@/lib/inviteLink';
import { InviteLinkRateLimitError, createInviteLink } from '@/lib/supabase/inviteLinks';

type Step = 'idle' | 'pickType' | 'creating' | 'ready';

const isWeb = Platform.OS === 'web';

/** Web: this site; native: the hosted web app (no app links yet). */
function getInviteOrigin(): string {
  if (isWeb && typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return DEFAULT_INVITE_ORIGIN;
}

function canUseWebShare(): boolean {
  return isWeb && typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * "Share invite link": pick the relationship type, create a single-use link (14 days),
 * then share it with a short message (share sheet / Web Share API) or copy just the URL. The share button is a separate
 * tap after the link exists, because browsers only open the share sheet straight from a tap.
 */
export function ShareInviteLink() {
  const { user } = useAuth();
  const [step, setStep] = useState<Step>('idle');
  const [relationshipType, setRelationshipType] = useState<InviteRelationshipType | null>(null);
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleTypePress(type: InviteRelationshipType) {
    if (step === 'creating') return;
    setRelationshipType(type);
    setErrorMessage(null);
    setNotice(null);
    setStep('creating');
    try {
      const link = await createInviteLink(type);
      const inviteUrl = buildInviteUrl(getInviteOrigin(), link.token);
      const firstName = getFirstName(user?.user_metadata?.full_name, user?.email);
      setUrl(inviteUrl);
      setMessage(buildInviteShareMessage(firstName, inviteUrl));
      setStep('ready');
    } catch (error) {
      console.error('Error creating the invite link:', error);
      setErrorMessage(
        error instanceof InviteLinkRateLimitError ? error.message : "Couldn't create the link. Please try again."
      );
      setStep('pickType');
    }
  }

  async function handleShare() {
    setNotice(null);
    try {
      if (isWeb) {
        if (!canUseWebShare()) {
          await handleCopy();
          return;
        }
        await navigator.share({ text: message });
        return;
      }
      await Share.share({ message });
    } catch (error) {
      // Closing the share sheet isn't an error.
      if (error instanceof Error && error.name === 'AbortError') return;
      console.warn('Share failed, copying instead:', error);
      if (isWeb) await handleCopy();
    }
  }

  async function handleCopy() {
    setNotice(null);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) throw new Error('No clipboard');
      // Only the URL; the full message is for the share sheet.
      await navigator.clipboard.writeText(url);
      setNotice('Link copied. Paste it in any chat.');
    } catch {
      setNotice('Copy the link above to share it.');
    }
  }

  function reset() {
    setStep('pickType');
    setRelationshipType(null);
    setMessage('');
    setUrl('');
    setNotice(null);
    setErrorMessage(null);
  }

  if (step === 'idle') {
    return (
      <AuraButton
        label="Share invite link"
        variant="secondary"
        icon="link"
        onPress={() => setStep('pickType')}
        style={styles.fullWidth}
      />
    );
  }

  if (step === 'ready') {
    return (
      <View style={styles.container}>
        <ThemedText type="secondary" style={styles.caption}>
          {relationshipType ? `${formatInviteRelationshipType(relationshipType)} invite. ` : ''}
          Works once, for {INVITE_LINK_TTL_DAYS} days.
        </ThemedText>
        <View style={styles.linkBox}>
          <ThemedText style={styles.linkText} numberOfLines={1} selectable>
            {url}
          </ThemedText>
        </View>
        <View style={styles.row}>
          {!isWeb || canUseWebShare() ? (
            <AuraButton label="Share" icon="share-outline" onPress={handleShare} style={styles.rowButton} />
          ) : null}
          {isWeb ? (
            <AuraButton
              label="Copy link"
              icon="copy-outline"
              variant={canUseWebShare() ? 'secondary' : 'primary'}
              onPress={handleCopy}
              style={styles.rowButton}
            />
          ) : null}
        </View>
        {notice ? (
          <ThemedText style={styles.notice} accessibilityLiveRegion="polite">{notice}</ThemedText>
        ) : null}
        <Pressable onPress={reset} accessibilityRole="button" style={styles.anotherLink}>
          <ThemedText type="secondary" style={styles.anotherText}>Create another link</ThemedText>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ThemedText type="secondary" style={styles.caption}>Who are they to you?</ThemedText>
      <View style={styles.chips}>
        {INVITE_RELATIONSHIP_TYPES.map(type => {
          const isSelected = relationshipType === type;
          return (
            <AuraButton
              key={type}
              label={formatInviteRelationshipType(type)}
              variant={isSelected ? 'primary' : 'secondary'}
              onPress={() => handleTypePress(type)}
              isLoading={step === 'creating' && isSelected}
              disabled={step === 'creating' && !isSelected}
              style={styles.chip}
            />
          );
        })}
      </View>
      {errorMessage ? (
        <ThemedText style={styles.error} accessibilityRole="alert">{errorMessage}</ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  caption: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  chips: {
    gap: 8,
  },
  chip: {
    alignSelf: 'stretch',
  },
  linkBox: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.cardRaised,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 12,
    marginBottom: 10,
  },
  linkText: {
    fontSize: 14,
    lineHeight: 20,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  rowButton: {
    flex: 1,
  },
  notice: {
    marginTop: 8,
    fontSize: 14,
    color: Colors.success,
  },
  error: {
    marginTop: 8,
    fontSize: 14,
    color: Colors.danger,
  },
  anotherLink: {
    marginTop: 10,
    paddingVertical: 4,
    alignItems: 'center',
  },
  anotherText: {
    fontSize: 14,
    textDecorationLine: 'underline',
  },
});

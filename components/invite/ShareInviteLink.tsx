import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/context/AuthContext';
import { getFirstName } from '@/lib/names';
import { InviteLinkActions, getInviteOrigin } from '@/components/invite/InviteLinkActions';
import {
  INVITE_LINK_TTL_DAYS,
  INVITE_RELATIONSHIP_TYPES,
  InviteRelationshipType,
  buildInviteShareMessage,
  buildInviteUrl,
  formatInviteRelationshipType,
} from '@/lib/inviteLink';
import { InviteLinkRateLimitError, createInviteLink } from '@/lib/supabase/inviteLinks';

type Step = 'idle' | 'pickType' | 'creating' | 'ready';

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

  async function handleTypePress(type: InviteRelationshipType) {
    if (step === 'creating') return;
    setRelationshipType(type);
    setErrorMessage(null);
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

  function reset() {
    setStep('pickType');
    setRelationshipType(null);
    setMessage('');
    setUrl('');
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
        <InviteLinkActions url={url} message={message} />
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

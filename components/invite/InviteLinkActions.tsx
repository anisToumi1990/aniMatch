import React, { useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { Colors } from '@/constants/Colors';
import { DEFAULT_INVITE_ORIGIN } from '@/lib/inviteLink';

const isWeb = Platform.OS === 'web';

/** Web: this site; native: the hosted web app (no app links yet). */
export function getInviteOrigin(): string {
  if (isWeb && typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return DEFAULT_INVITE_ORIGIN;
}

function canUseWebShare(): boolean {
  return isWeb && typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

interface InviteLinkActionsProps {
  url: string;
  /** The text the share sheet sends (the copy button copies just the URL). */
  message: string;
}

/**
 * The invite link with Share / Copy link. Used after "Share invite link" and after an invite
 * email (also when the email failed or a limit was reached). The share button is a separate tap
 * after the link exists, because browsers only open the share sheet straight from a tap.
 */
export function InviteLinkActions({ url, message }: InviteLinkActionsProps) {
  const [notice, setNotice] = useState<string | null>(null);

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

  return (
    <View style={styles.container}>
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
      {notice ? <ThemedText style={styles.notice} accessibilityLiveRegion="polite">{notice}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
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
});

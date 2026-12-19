import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter, type Href } from 'expo-router';

import { ThemedText } from '@/components/ThemedText';
import type { LegalRoute } from '@/constants/legal';

const LINKS: { label: string; href: LegalRoute }[] = [
  { label: 'Privacy', href: '/privacy' },
  { label: 'Terms', href: '/terms' },
  { label: 'Support', href: '/support' },
];

interface LegalLinksProps {
  /** Left out of the row (the page being shown). */
  exclude?: LegalRoute;
  /** Runs first, e.g. to close the modal the link sits in. */
  onBeforeNavigate?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Small "Privacy · Terms · Support" row. */
export function LegalLinks({ exclude, onBeforeNavigate, style }: LegalLinksProps) {
  const router = useRouter();
  const links = LINKS.filter((link) => link.href !== exclude);

  return (
    <View style={[styles.row, style]}>
      {links.map((link, index) => (
        <View key={link.href} style={styles.item}>
          {index > 0 ? <ThemedText type="muted" style={styles.dot}>·</ThemedText> : null}
          <Pressable
            onPress={() => {
              onBeforeNavigate?.();
              router.push(link.href as Href);
            }}
            accessibilityRole="link"
            hitSlop={6}
            style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}
          >
            <ThemedText type="muted" style={styles.text}>{link.label}</ThemedText>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

interface LegalConsentProps {
  /** Runs first, e.g. to close the modal the link sits in. */
  onBeforeNavigate?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** "By continuing you agree to the Terms and Privacy policy." with both words as links. */
export function LegalConsent({ onBeforeNavigate, style }: LegalConsentProps) {
  const router = useRouter();

  function open(href: LegalRoute) {
    onBeforeNavigate?.();
    router.push(href as Href);
  }

  return (
    <View style={style}>
      <ThemedText type="muted" style={styles.consent}>
        By continuing you agree to the{' '}
        <ThemedText accessibilityRole="link" onPress={() => open('/terms')} style={styles.consentLink}>Terms</ThemedText>
        {' '}and{' '}
        <ThemedText accessibilityRole="link" onPress={() => open('/privacy')} style={styles.consentLink}>Privacy policy</ThemedText>.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    marginHorizontal: 6,
    fontSize: 13,
  },
  link: {
    paddingVertical: 6,
  },
  text: {
    fontSize: 13,
    lineHeight: 18,
    textDecorationLine: 'underline',
  },
  consent: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  consentLink: {
    fontSize: 13,
    lineHeight: 19,
    textDecorationLine: 'underline',
  },
});

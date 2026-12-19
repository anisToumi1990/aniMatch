import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ScreenBackground } from '@/components/ScreenBackground';
import { ThemedText } from '@/components/ThemedText';
import { LegalLinks } from '@/components/legal/LegalLinks';
import { Colors } from '@/constants/Colors';
import { LEGAL_LAST_UPDATED, SUPPORT_EMAIL, type LegalDocument, type LegalRoute } from '@/constants/legal';

interface LegalPageProps {
  document: LegalDocument;
  /** The page being shown, left out of the links at the bottom. */
  current: LegalRoute;
  /** Support has no "last updated" line. */
  hasDate?: boolean;
}

/** Readable, mobile-first text page shared by /privacy, /terms and /support. */
export function LegalPage({ document, current, hasDate = true }: LegalPageProps) {
  const router = useRouter();

  function goBack() {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }

  return (
    <ScreenBackground>
      <SafeAreaView style={styles.safe}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.column}>
            <Pressable
              onPress={goBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={8}
              style={({ pressed }) => [styles.back, pressed && { opacity: 0.7 }]}
            >
              <ThemedText type="secondary" style={styles.backText}>‹ Back</ThemedText>
            </Pressable>

            <ThemedText type="title" accessibilityRole="header" style={styles.title}>{document.title}</ThemedText>
            {hasDate ? (
              <ThemedText type="muted" style={styles.date}>Last updated: {LEGAL_LAST_UPDATED}</ThemedText>
            ) : null}
            {document.intro ? (
              <ThemedText type="secondary" style={styles.intro}>{document.intro}</ThemedText>
            ) : null}

            {document.sections.map((section) => (
              <View key={section.heading} style={styles.section}>
                <ThemedText type="defaultSemiBold" accessibilityRole="header" style={styles.heading}>
                  {section.heading}
                </ThemedText>
                {section.paragraphs?.map((text) => (
                  <ThemedText key={text} type="secondary" style={styles.paragraph}>{text}</ThemedText>
                ))}
                {section.bullets?.map((text) => (
                  <View key={text} style={styles.bulletRow}>
                    <ThemedText type="secondary" style={styles.bullet}>•</ThemedText>
                    <ThemedText type="secondary" style={styles.bulletText}>{text}</ThemedText>
                  </View>
                ))}
              </View>
            ))}

            <Pressable
              onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
              accessibilityRole="link"
              style={({ pressed }) => [styles.mail, pressed && { opacity: 0.7 }]}
            >
              <ThemedText style={styles.mailText}>{SUPPORT_EMAIL}</ThemedText>
            </Pressable>

            <LegalLinks exclude={current} style={styles.links} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  column: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  back: {
    alignSelf: 'flex-start',
    paddingVertical: 14,
  },
  backText: {
    fontSize: 16,
  },
  title: {
    marginTop: 4,
  },
  date: {
    marginTop: 6,
    fontSize: 14,
  },
  intro: {
    marginTop: 18,
    fontSize: 16,
    lineHeight: 25,
  },
  section: {
    marginTop: 30,
  },
  heading: {
    fontSize: 19,
    lineHeight: 26,
    marginBottom: 8,
  },
  paragraph: {
    fontSize: 16,
    lineHeight: 25,
    marginBottom: 10,
  },
  bulletRow: {
    flexDirection: 'row',
    marginBottom: 8,
    paddingRight: 4,
  },
  bullet: {
    width: 18,
    fontSize: 16,
    lineHeight: 25,
  },
  bulletText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 25,
  },
  mail: {
    alignSelf: 'flex-start',
    marginTop: 28,
    paddingVertical: 6,
  },
  mailText: {
    fontSize: 16,
    textDecorationLine: 'underline',
  },
  links: {
    marginTop: 28,
    paddingTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
});

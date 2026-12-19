import { Tabs, usePathname, useRouter } from 'expo-router';
import React, { useEffect, useMemo } from 'react';
import { Platform, View, Text, StyleSheet } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

import { HapticTab } from '@/components/HapticTab';
import { IconSymbol } from '@/components/ui/IconSymbol';
import TabBarBackground from '@/components/ui/TabBarBackground';
import { Colors } from '@/constants/Colors';
import { useQuiz } from '@/context/QuizContext';
import { useNotifications } from '@/context/NotificationsContext';
import { HeaderActions } from '@/components/HeaderActions';
import { toIconColor } from '@/components/ui/iconColor';

/**
 * Screens reachable by navigation but without a tab-bar button. In SDK 58's
 * JS tabs, `href: null` also makes the route unreachable (it falls back to /),
 * so only the button is hidden.
 */
/**
 * Web tab bar content height (without the home-indicator inset), the same 49 as a native iOS
 * tab bar: 1px border + item padding 5 + icon 28 + label (marginTop 1, line height 13) = 48, so
 * the label ends just above the home-indicator inset, as on native. On web the label
 * (numberOfLines 1) clips its overflow, so it keeps its full line box (tabBarLabelWeb, no
 * shrinking) or its descenders ("Compatibility") get cut.
 */
const WEB_TAB_BAR_HEIGHT = 49;

/**
 * The one place the home-indicator inset is added on web: the tab bar's own bottom padding and
 * height, straight from CSS. Not from useSafeAreaInsets(): that JS value is measured by a hidden
 * element and also feeds the library's own padding / height maths, and on an iPhone Home Screen
 * app the bar came out about twice as tall as 49 + inset. Everything else must not add it:
 * scenes get bottom 0 (WebSceneInsets) and WEB_BASE_CSS adds no padding.
 */
const WEB_BOTTOM_INSET = 'env(safe-area-inset-bottom, 0px)';

/**
 * Web: the tab bar already pads itself with the home-indicator inset, so the screens above it
 * must not add it again (a SafeAreaView with default edges did: a second empty band of
 * insets.bottom between the content and the bar). Screens get the same insets with bottom 0.
 * Native keeps the real insets (the iOS tab bar floats over the screen there).
 */
function WebSceneInsets({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const sceneInsets = useMemo<EdgeInsets>(() => ({ ...insets, bottom: 0 }), [insets]);

  return <SafeAreaInsetsContext.Provider value={sceneInsets}>{children}</SafeAreaInsetsContext.Provider>;
}

const webScreenLayout = Platform.OS === 'web'
  ? ({ children }: { children: React.ReactElement }) => <WebSceneInsets>{children}</WebSceneInsets>
  : undefined;

const hiddenTabOptions = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: 'none' as const },
};

export default function TabLayout() {
  const { isQuizComplete, directNavigateToQuiz, setDirectNavigateToQuiz } = useQuiz();
  const { pendingInviteCount, refreshCount } = useNotifications();
  const pathname = usePathname();
  const router = useRouter();
  
  // Refresh the badge counts whenever another tab gets focus (no realtime yet).
  useEffect(() => {
    refreshCount();
  }, [pathname, refreshCount]);
  
  // Handle direct navigation to quiz tab
  useEffect(() => {
    if (directNavigateToQuiz) {
      console.log('Direct navigation to quiz tab triggered');
      
      // Navigate directly to the quiz tab
      router.replace('/(tabs)/quiz');
      
      // Reset the flag after navigation
      setDirectNavigateToQuiz(false);
    }
  }, [directNavigateToQuiz, router, setDirectNavigateToQuiz]);

  return (
    <Tabs
      // Back from the notifications list returns to the tab it was opened from.
      backBehavior="history"
      screenLayout={webScreenLayout}
      screenOptions={{
        // Default header actions on every tab (bell + account); screens that set their own headerRight use HeaderActions too.
        headerRight: () => <HeaderActions style={styles.headerActions} />,
        tabBarActiveTintColor: Colors.tabIconSelected,
        tabBarInactiveTintColor: Colors.tabIconDefault,
        tabBarLabelStyle: Platform.OS === 'web' ? styles.tabBarLabelWeb : { fontWeight: '500' },
        headerShown: false,
        sceneStyle: { backgroundColor: Colors.background },
        tabBarButton: HapticTab,
        tabBarBackground: TabBarBackground,
        tabBarStyle: Platform.select({
          ios: {
            // Use a transparent background on iOS to show the blur effect
            position: 'absolute',
            borderTopColor: Colors.border,
            borderTopWidth: StyleSheet.hairlineWidth,
          },
          // Web: the home indicator inset (iPhone Home Screen app, standalone) as bottom padding,
          // once (screens don't add it, see WebSceneInsets). 0 on desktop and usually in Safari
          // with its toolbar.
          web: {
            backgroundColor: Colors.background,
            borderTopColor: Colors.border,
            borderTopWidth: 1,
            height: `calc(${WEB_TAB_BAR_HEIGHT}px + ${WEB_BOTTOM_INSET})` as unknown as number,
            paddingBottom: WEB_BOTTOM_INSET as unknown as number,
          },
          default: {
            backgroundColor: Colors.background,
            borderTopColor: Colors.border,
            borderTopWidth: 1,
          },
        }),
        animation: 'none',
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          // The Home screen sets its header title to "AniMatch Aura", which would otherwise become the tab label.
          tabBarLabel: 'Home',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="house.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="quiz"
        options={{
          title: 'Quiz',
          tabBarIcon: ({ color }) => <Ionicons name="sparkles" size={25} color={toIconColor(color)} />,
          tabBarButton: (props) => {
            // With a result, the Quiz tab opens the "Retake" confirmation instead of
            // the quiz. Not while already on the quiz (e.g. right after "Retake the quiz").
            const isCurrentlyOnQuizTab = pathname.includes('/quiz');
            const shouldConfirmRetake = isQuizComplete && !isCurrentlyOnQuizTab && !directNavigateToQuiz;

            return shouldConfirmRetake ? (
              <HapticTab
                {...props}
                href="/retake"
                onPress={() => router.navigate('/retake')}
              />
            ) : (
              <HapticTab {...props} />
            );
          },
        }}
      />
      <Tabs.Screen
        name="results"
        options={{
          title: 'Animal aura',
          tabBarIcon: ({ color }) => <Ionicons name="paw" size={25} color={toIconColor(color)} />,
          // Always opens: without a result, the screen shows the locked aura.
        }}
      />
      <Tabs.Screen
        name="compatibility"
        options={{
          title: 'Compatibility',
          tabBarIcon: ({ color }) => <MaterialCommunityIcons name="circle-multiple-outline" size={27} color={toIconColor(color)} />,
        }}
      />
      <Tabs.Screen
        name="invites"
        options={{
          title: 'Invites',
          tabBarIcon: ({ color }) => (
            <View>
              <Ionicons name="person-add" size={26} color={toIconColor(color)} />
              {pendingInviteCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{pendingInviteCount}</Text>
                </View>
              )}
            </View>
          ),
        }}
      />
      {/* Opened from the header bell; not shown in the tab bar. */}
      <Tabs.Screen
        name="notifications"
        options={{
          ...hiddenTabOptions,
          title: 'Notifications',
        }}
      />
      {/* Opened by the Quiz tab when the user already has a result; not shown in the tab bar. */}
      <Tabs.Screen
        name="retake"
        options={{
          ...hiddenTabOptions,
          title: 'Retake the quiz',
        }}
      />
      {/* Opened from "See all" in Home's daily aura card; not shown in the tab bar. */}
      <Tabs.Screen
        name="pair-tips"
        options={{
          ...hiddenTabOptions,
          title: 'Today with your matches',
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // Explicit line height with room for descenders, and no shrinking: web clips the label's overflow.
  tabBarLabelWeb: {
    flexShrink: 0,
    fontWeight: '500',
    fontSize: 10,
    lineHeight: 13,
    marginTop: 1,
  },
  headerActions: {
    marginRight: 16,
  },
  badge: {
    position: 'absolute',
    top: -8,
    right: -8,
    backgroundColor: Colors.danger,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
});

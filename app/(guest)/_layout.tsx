import { Stack } from 'expo-router';

/**
 * Signed-out screens other than login / register: the welcome screen, the guest quiz
 * and its teaser. AuthGuard (app/_layout.tsx) lets signed-out users in here and sends
 * signed-in users to the tabs.
 */
export default function GuestLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="welcome" />
      <Stack.Screen name="guest-quiz" />
      <Stack.Screen name="aura-ready" options={{ gestureEnabled: false }} />
    </Stack>
  );
}

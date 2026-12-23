/**
 * App feature flags.
 */

/**
 * Google / Apple sign-in buttons (and the "OR" divider) on the login and
 * register screens. Hidden for now; the code is kept so it can be turned back on.
 */
export const SHOW_SOCIAL_LOGIN = false;

/**
 * Coaching subscription (paywall, checkout, "Manage subscription", coaching plans).
 * Off: nothing can be bought. The account menu, locked and unlocked matches show a
 * "Coming soon" version instead (components/coaching/CoachingComingSoonSheet.tsx).
 * The Edge Functions have their own switch, the SUBSCRIPTIONS_ENABLED secret
 * (create-subscription-checkout, create-portal-session): turn both on together.
 */
export const SHOW_COACHING_SUBSCRIPTION = false;

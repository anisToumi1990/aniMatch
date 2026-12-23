import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useAuth } from './AuthContext';
import { PaywallModal } from '@/components/PaywallModal';
import { CoachingComingSoonSheet } from '@/components/coaching/CoachingComingSoonSheet';
import { SHOW_COACHING_SUBSCRIPTION } from '@/constants/Config';
import { pollUntil } from '@/lib/matchUnlock';
import { CoachingFocus } from '@/lib/coaching';
import { clearPendingCoachingStart, savePendingCoachingStart } from '@/lib/coachingPendingStart';
import { MySubscription, NO_SUBSCRIPTION, SubscriptionPlan } from '@/lib/subscription';
import {
  AlreadySubscribedError,
  createPortalSession,
  createSubscriptionCheckout,
  fetchMySubscription,
} from '@/lib/supabase/subscription';

/**
 * The coaching subscription for the whole app: status, the paywall (one instance,
 * opened from any screen) and the return from Stripe Checkout / the Customer Portal.
 */

interface State {
  subscription: MySubscription;
  isLoading: boolean;
  isPaywallOpen: boolean;
  /** The match the paywall was opened from (Checkout comes back to it). */
  paywallResultId: string | null;
  isStartingCheckout: boolean;
  isConfirming: boolean;
  message: string | null;
}

type Action =
  | { type: 'LOADED'; subscription: MySubscription }
  | { type: 'LOAD_FAILED' }
  | { type: 'OPEN_PAYWALL'; resultId: string | null }
  | { type: 'CLOSE_PAYWALL' }
  | { type: 'CHECKOUT_START' }
  | { type: 'CHECKOUT_END'; message: string | null }
  | { type: 'CONFIRM_START' }
  | { type: 'CONFIRM_END'; message: string | null }
  | { type: 'RESET' };

const initialState: State = {
  subscription: NO_SUBSCRIPTION,
  isLoading: true,
  isPaywallOpen: false,
  paywallResultId: null,
  isStartingCheckout: false,
  isConfirming: false,
  message: null,
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'LOADED':
      return { ...state, subscription: action.subscription, isLoading: false };
    case 'LOAD_FAILED':
      return { ...state, isLoading: false };
    case 'OPEN_PAYWALL':
      return { ...state, isPaywallOpen: true, paywallResultId: action.resultId, message: null };
    case 'CLOSE_PAYWALL':
      return { ...state, isPaywallOpen: false, isStartingCheckout: false, message: null };
    case 'CHECKOUT_START':
      return { ...state, isStartingCheckout: true, message: null };
    case 'CHECKOUT_END':
      return { ...state, isStartingCheckout: false, message: action.message };
    case 'CONFIRM_START':
      return { ...state, isConfirming: true, message: null };
    case 'CONFIRM_END':
      return { ...state, isConfirming: false, message: action.message };
    case 'RESET':
      return { ...initialState, isLoading: false };
    default:
      return state;
  }
}

interface SubscriptionContextValue {
  subscription: MySubscription;
  isSubscribed: boolean;
  isLoading: boolean;
  /** Waiting for Stripe's webhook after Checkout. */
  isConfirming: boolean;
  refresh: () => Promise<MySubscription | null>;
  /**
   * Opens the paywall. With `coachingFocus` (from "Start 2-week plan"), that plan is
   * remembered and CoachingSection starts it once the subscription is active.
   */
  openPaywall: (resultId?: string | number | null, options?: { coachingFocus?: CoachingFocus }) => void;
  /** Back from Checkout: polls until the subscription shows up. Resolves to whether it did. */
  confirmCheckout: () => Promise<boolean>;
  openPortal: () => Promise<void>;
  /** "Coaching is coming soon" sheet (SHOW_COACHING_SUBSCRIPTION off). */
  openCoachingInfo: () => void;
}

const SubscriptionContext = createContext<SubscriptionContextValue | undefined>(undefined);

function isWeb(): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined';
}

export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  const { user, isEmailConfirmed } = useAuth();
  const userId = user?.id ?? null;
  const [state, dispatch] = useReducer(reducer, initialState);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const refresh = useCallback(async () => {
    if (!userId || !isEmailConfirmed) return null;
    try {
      const subscription = await fetchMySubscription();
      dispatch({ type: 'LOADED', subscription });
      return subscription;
    } catch (error) {
      // Before the migration (or offline): behave as "not subscribed".
      console.error('Error loading subscription:', error);
      dispatch({ type: 'LOAD_FAILED' });
      return null;
    }
  }, [userId, isEmailConfirmed]);

  useEffect(() => {
    if (!userId) {
      dispatch({ type: 'RESET' });
      return;
    }
    refresh();
  }, [userId, refresh]);

  const confirmCheckout = useCallback(async () => {
    dispatch({ type: 'CONFIRM_START' });
    const isActive = await pollUntil(async () => (await refresh())?.isActive === true);
    dispatch({
      type: 'CONFIRM_END',
      message: isActive ? null : "We haven't received the confirmation from Stripe yet. It can take a minute.",
    });
    if (isActive) dispatch({ type: 'CLOSE_PAYWALL' });
    return isActive;
  }, [refresh]);

  const handleSubscribe = useCallback(
    async (plan: SubscriptionPlan) => {
      if (state.isStartingCheckout) return;
      dispatch({ type: 'CHECKOUT_START' });
      try {
        const url = await createSubscriptionCheckout(plan, isWeb() ? window.location.origin : undefined, state.paywallResultId, true);
        if (isWeb()) {
          // Checkout comes back to /compatibility?subscription=success|cancel.
          window.location.assign(url);
          return;
        }
        await WebBrowser.openBrowserAsync(url);
        dispatch({ type: 'CHECKOUT_END', message: null });
        await confirmCheckout();
      } catch (error) {
        if (error instanceof AlreadySubscribedError) {
          await refresh();
          dispatch({ type: 'CLOSE_PAYWALL' });
          return;
        }
        console.error('Error starting subscription checkout:', error);
        dispatch({ type: 'CHECKOUT_END', message: "We couldn't open the payment page. Please try again." });
      }
    },
    [confirmCheckout, refresh, state.isStartingCheckout, state.paywallResultId]
  );

  const openPortal = useCallback(async () => {
    if (!SHOW_COACHING_SUBSCRIPTION) return;
    const url = await createPortalSession(isWeb() ? window.location.origin : undefined);
    if (isWeb()) {
      window.location.assign(url);
      return;
    }
    await WebBrowser.openBrowserAsync(url);
    await refresh();
  }, [refresh]);

  const openPaywall = useCallback(
    (resultId?: string | number | null, options?: { coachingFocus?: CoachingFocus }) => {
      // Subscription off: there is nothing to buy, show the "coming soon" info instead.
      if (!SHOW_COACHING_SUBSCRIPTION) {
        setIsInfoOpen(true);
        return;
      }
      const id = resultId == null ? null : String(resultId);
      if (id && userId && options?.coachingFocus) {
        savePendingCoachingStart({ userId, resultId: id, focus: options.coachingFocus, savedAt: new Date().toISOString() });
      } else {
        // Opened for something else: don't auto-start an older pick after this Checkout.
        clearPendingCoachingStart();
      }
      dispatch({ type: 'OPEN_PAYWALL', resultId: id });
    },
    [userId]
  );

  const openCoachingInfo = useCallback(() => setIsInfoOpen(true), []);
  const closeCoachingInfo = useCallback(() => setIsInfoOpen(false), []);

  const dismissPaywall = useCallback(() => {
    clearPendingCoachingStart();
    dispatch({ type: 'CLOSE_PAYWALL' });
  }, []);

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      subscription: state.subscription,
      isSubscribed: state.subscription.isActive,
      isLoading: state.isLoading,
      isConfirming: state.isConfirming,
      refresh,
      openPaywall,
      confirmCheckout,
      openPortal,
      openCoachingInfo,
    }),
    [state.subscription, state.isLoading, state.isConfirming, refresh, openPaywall, confirmCheckout, openPortal, openCoachingInfo]
  );

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
      <CoachingComingSoonSheet visible={isInfoOpen} onClose={closeCoachingInfo} />
      <PaywallModal
        visible={SHOW_COACHING_SUBSCRIPTION && state.isPaywallOpen}
        isTrialAvailable={!state.subscription.trialUsed}
        isStartingCheckout={state.isStartingCheckout}
        isConfirming={state.isConfirming}
        message={state.message}
        onSubscribe={handleSubscribe}
        onClose={dismissPaywall}
      />
    </SubscriptionContext.Provider>
  );
}

export function useSubscription(): SubscriptionContextValue {
  const context = useContext(SubscriptionContext);
  if (!context) throw new Error('useSubscription must be used inside SubscriptionProvider');
  return context;
}

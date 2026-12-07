import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Modal, TextInput, Keyboard, TouchableWithoutFeedback, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { ThemedView } from './ThemedView';
import { ThemedText } from './ThemedText';
import { useThemeColor } from '@/hooks/useThemeColor';
import { Colors, withAlpha } from '@/constants/Colors';
import { InviteForm, InviteLinkRoute } from './InviteForm';
import { ShareInviteLink } from './invite/ShareInviteLink';
import { getDisplayName } from '@/lib/names';
import { AuraButton } from './AuraButton';
import { useSubscription } from '@/context/SubscriptionContext';
import { describeSubscription } from '@/lib/subscription';

// The app is dark-only for now ("Aura glow"), so the light/dark toggle is hidden.
// Flip this back on once light mode exists.
const SHOW_THEME_TOGGLE = false;

interface State {
  fullName: string;
  isLoading: boolean;
  isEditingName: boolean;
  nameHasError: boolean;
  nameErrorMessage: string;
  nameIsSuccess: boolean;
  nameSuccessMessage: string;
}

type Action =
  | { type: 'SET_FULL_NAME'; fullName: string }
  | { type: 'SET_EDITING_NAME'; isEditing: boolean }
  | { type: 'SUBMIT_START' }
  | { type: 'NAME_SUBMIT_SUCCESS'; message: string }
  | { type: 'NAME_SUBMIT_ERROR'; errorMessage: string }
  | { type: 'RESET' };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'SET_FULL_NAME':
      return { ...state, fullName: action.fullName };
    case 'SET_EDITING_NAME':
      return { ...state, isEditingName: action.isEditing };
    case 'SUBMIT_START':
      return { ...state, isLoading: true };
    case 'NAME_SUBMIT_SUCCESS':
      return {
        ...state,
        isLoading: false,
        nameIsSuccess: true,
        nameHasError: false,
        nameErrorMessage: '',
        nameSuccessMessage: action.message
      };
    case 'NAME_SUBMIT_ERROR':
      return {
        ...state,
        isLoading: false,
        nameHasError: true,
        nameErrorMessage: action.errorMessage,
        nameIsSuccess: false,
        nameSuccessMessage: ''
      };
    case 'RESET':
      return {
        ...state,
        isLoading: false,
        nameHasError: false,
        nameErrorMessage: '',
        nameIsSuccess: false,
        nameSuccessMessage: '',
      };
    default:
      return state;
  }
}

interface AccountModalProps {
  visible: boolean;
  onClose: () => void;
}

export function AccountModal({ visible, onClose }: AccountModalProps) {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [state, dispatch] = React.useReducer(reducer, {
    fullName: user?.user_metadata?.full_name || '',
    isLoading: false,
    isEditingName: false,
    nameHasError: false,
    nameErrorMessage: '',
    nameIsSuccess: false,
    nameSuccessMessage: ''
  });
  const [isDarkMode, setIsDarkMode] = useState(false);
  // Shown when not editing: the saved name, else the email name, else "Someone".
  const displayName = getDisplayName(state.fullName, user?.email);
  // Bumped when the popup closes so the invite form remounts empty.
  const [inviteFormKey, setInviteFormKey] = useState(0);
  const textColor = useThemeColor({}, 'text');
  const { subscription, isSubscribed, openPaywall, openPortal } = useSubscription();
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);

  async function handleManageSubscription() {
    if (isOpeningPortal) return;
    setIsOpeningPortal(true);
    setPortalError(null);
    try {
      await openPortal();
    } catch (error) {
      console.error('Error opening the customer portal:', error);
      setPortalError("Couldn't open your subscription settings. Please try again.");
    } finally {
      setIsOpeningPortal(false);
    }
  }

  function handleSubscribe() {
    handleClose();
    openPaywall(null);
  }

  const nameMessageTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearMessageTimeouts = () => {
    if (nameMessageTimeoutRef.current) {
      clearTimeout(nameMessageTimeoutRef.current);
    }
  };

  // Clear name messages after 5 seconds
  const setNameMessageTimeout = () => {
    clearMessageTimeouts();
    nameMessageTimeoutRef.current = setTimeout(() => {
      dispatch({ type: 'NAME_SUBMIT_SUCCESS', message: ' ' });
      dispatch({ type: 'NAME_SUBMIT_ERROR', errorMessage: ' ' });
    }, 5000);
  };

  // Cleanup on unmount
  React.useEffect(() => {
    return () => {
      clearMessageTimeouts();
    };
  }, []);

  function handleFullNameChange(text: string) {
    dispatch({ type: 'SET_FULL_NAME', fullName: text });
  }

  async function handleNameSave() {
    if (!user?.id) return;
    
    // Validate name is not empty
    if (!state.fullName.trim()) {
      dispatch({ type: 'NAME_SUBMIT_ERROR', errorMessage: 'Name cannot be empty' });
      setNameMessageTimeout();
      return;
    }
    
    dispatch({ type: 'SUBMIT_START' });
    try {
      // Update the profiles table
      const { error: profileError } = await supabase
        .from('profiles')
        .update({ full_name: state.fullName })
        .eq('id', user.id);

      if (profileError) throw profileError;

      // Update the user metadata
      const { error: userError } = await supabase.auth.update({
        data: { full_name: state.fullName }
      });

      if (userError) throw userError;
      
      dispatch({ type: 'SET_EDITING_NAME', isEditing: false });
      dispatch({ type: 'NAME_SUBMIT_SUCCESS', message: 'Name updated successfully' });
      setNameMessageTimeout();
    } catch (err: any) {
      dispatch({ type: 'NAME_SUBMIT_ERROR', errorMessage: err.message || 'Failed to update name' });
      setNameMessageTimeout();
    }
  }

  // Close the popup first, then switch tabs.
  function handleOpenTab(route: InviteLinkRoute) {
    handleClose();
    router.navigate(route);
  }

  function handleClose() {
    clearMessageTimeouts();
    onClose();
    dispatch({ type: 'RESET' });
    setInviteFormKey(key => key + 1);
  }

  const handleSignOut = async () => {
    try {
      const { error } = await signOut();
      if (error) {
        console.error('Error signing out:', error);
        return;
      }
      router.replace("/welcome");
    } catch (error) {
      console.error('Error signing out:', error);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <TouchableWithoutFeedback
        onPress={event => {
          // On web, Keyboard.dismiss() blurs the focused input, so pressing the
          // email field would immediately lose focus. Web has no soft keyboard
          // to dismiss anyway, so only do this on native.
          if (Platform.OS !== 'web') {
            Keyboard.dismiss();
          }
          if (event.target === event.currentTarget) {
            handleClose();
          }
        }}
        accessible={false}
      >
        <View style={[styles.modalOverlay, { backgroundColor: Colors.overlay }]}>
          <ThemedView style={[styles.modalContent, { backgroundColor: Colors.card }]}>
            <TouchableOpacity
              style={styles.modalCloseButton}
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Close account modal"
            >
              <Ionicons name="close" size={28} color={textColor} />
            </TouchableOpacity>

            <View style={styles.profileSection}>
              <View style={styles.avatarContainer}>
                <ThemedText style={styles.avatarText}>
                  {displayName.charAt(0).toUpperCase()}
                </ThemedText>
              </View>
              
              {state.isEditingName ? (
                <View style={styles.nameEditContainer}>
                  <TextInput
                    style={[styles.nameInput, { color: textColor }]}
                    value={state.fullName}
                    onChangeText={handleFullNameChange}
                    placeholder="Enter your name"
                    placeholderTextColor={Colors.textMuted}
                    keyboardAppearance="dark"
                    autoFocus
                  />
                  <TouchableOpacity
                    style={styles.saveButton}
                    onPress={handleNameSave}
                    disabled={state.isLoading}
                  >
                    <Ionicons name="checkmark" size={22} color={Colors.onPrimary} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.nameContainer}
                  onPress={() => dispatch({ type: 'SET_EDITING_NAME', isEditing: true })}
                >
                  <ThemedText style={styles.nameText}>{displayName}</ThemedText>
                  <Ionicons name="pencil" size={16} color={textColor} style={styles.editIcon} />
                </TouchableOpacity>
              )}
              <View style={styles.messageContainer}>
                {state.nameHasError && (
                  <ThemedText style={styles.errorText} accessibilityRole="alert">
                    {state.nameErrorMessage}
                  </ThemedText>
                )}
                {state.nameIsSuccess && (
                  <ThemedText style={styles.successText}>
                    {state.nameSuccessMessage}
                  </ThemedText>
                )}
              </View>
            </View>

            {SHOW_THEME_TOGGLE && (
              <View style={styles.section}>
                <ThemedText style={styles.sectionTitle}>Theme</ThemedText>
                <View style={styles.themeOptions}>
                  <TouchableOpacity
                    style={[
                      styles.themeOption,
                      !isDarkMode && styles.selectedThemeOption,
                    ]}
                    onPress={() => setIsDarkMode(false)}
                  >
                    <Ionicons name="sunny" size={24} color={!isDarkMode ? Colors.text : Colors.textMuted} />
                    <ThemedText style={[
                      styles.themeOptionText,
                      !isDarkMode && styles.selectedThemeText,
                    ]}>
                      Light
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.themeOption,
                      isDarkMode && styles.selectedThemeOption,
                    ]}
                    onPress={() => setIsDarkMode(true)}
                  >
                    <Ionicons name="moon" size={24} color={isDarkMode ? Colors.text : Colors.textMuted} />
                    <ThemedText style={[
                      styles.themeOptionText,
                      isDarkMode && styles.selectedThemeText,
                    ]}>
                      Dark
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>Subscription</ThemedText>
              <ThemedText type="secondary" style={styles.subscriptionStatus}>
                AniMatch Coaching: {describeSubscription(subscription)}
              </ThemedText>
              {subscription.hasBillingAccount ? (
                <AuraButton
                  label="Manage subscription"
                  variant="secondary"
                  icon="card-outline"
                  onPress={handleManageSubscription}
                  isLoading={isOpeningPortal}
                />
              ) : null}
              {!isSubscribed ? (
                <AuraButton
                  label="Get AniMatch Coaching"
                  icon="compass-outline"
                  onPress={handleSubscribe}
                  style={subscription.hasBillingAccount ? styles.subscriptionButtonGap : undefined}
                />
              ) : null}
              {portalError ? (
                <ThemedText style={styles.errorText} accessibilityRole="alert">{portalError}</ThemedText>
              ) : null}
            </View>

            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>Invite friends</ThemedText>
              <InviteForm key={inviteFormKey} onLinkPress={handleOpenTab} />
              <ShareInviteLink key={`link-${inviteFormKey}`} />
            </View>

            <TouchableOpacity
              style={styles.signOutButton}
              onPress={handleSignOut}
            >
              <Ionicons name="log-out-outline" size={20} color={Colors.danger} />
              <ThemedText style={styles.signOutText}>Sign out</ThemedText>
            </TouchableOpacity>
          </ThemedView>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-start',
    alignItems: 'center',
    paddingTop: 125,
  },
  modalContent: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 24,
    width: '90%',
    maxWidth: 400,
    alignItems: 'center',
    marginHorizontal: 20,
  },
  modalCloseButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    padding: 4,
    zIndex: 1,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: 32,
  },
  avatarContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.cardRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    paddingTop: 4,
  },
  avatarText: {
    fontSize: 36,
    fontWeight: '500',
    color: Colors.text,
    lineHeight: 36,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  nameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  nameText: {
    fontSize: 24,
    fontWeight: '500',
    marginRight: 8,
  },
  editIcon: {
    opacity: 0.6,
  },
  nameEditContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  nameInput: {
    fontSize: 24,
    fontWeight: '500',
    borderBottomWidth: 1,
    borderBottomColor: Colors.textSecondary,
    paddingVertical: 4,
    marginRight: 8,
    minWidth: 150,
  },
  saveButton: {
    backgroundColor: Colors.primary,
    borderRadius: 20,
    padding: 8,
  },
  section: {
    width: '100%',
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '500',
    marginBottom: 12,
  },
  themeOptions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  themeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  selectedThemeOption: {
    borderColor: Colors.text,
    backgroundColor: withAlpha(Colors.text, 0.06),
  },
  themeOptionText: {
    fontSize: 16,
    fontWeight: '500',
  },
  selectedThemeText: {
    color: Colors.text,
    fontWeight: '500',
  },
  messageContainer: {
    minHeight: 24,
    marginTop: 4,
    justifyContent: 'center',
  },
  errorText: {
    color: Colors.danger,
    fontSize: 14,
  },
  successText: {
    color: Colors.success,
    fontSize: 14,
  },
  subscriptionStatus: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  subscriptionButtonGap: {
    marginTop: 8,
  },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 999,
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  signOutText: {
    color: Colors.danger,
    fontSize: 16,
    fontWeight: '500',
    marginLeft: 8,
  },
}); 
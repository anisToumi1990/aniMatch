import React, { useRef, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Modal, TextInput, Keyboard, Pressable, Platform, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { ThemedView } from './ThemedView';
import { ThemedText } from './ThemedText';
import { useThemeColor } from '@/hooks/useThemeColor';
import { Colors, getAuraColor, withAlpha } from '@/constants/Colors';
import { InviteLinkRoute } from './InviteForm';
import { InviteModal } from './InviteModal';
import { AuraAvatar } from './AuraAvatar';
import { getDisplayName } from '@/lib/names';
import { AuraButton } from './AuraButton';
import { useSubscription } from '@/context/SubscriptionContext';
import { useQuiz } from '@/context/QuizContext';
import { getSubscriptionCard } from '@/lib/subscription';
import { getAccountSubtitle } from '@/lib/accountHeader';
import { DeleteAccountDialog } from './account/DeleteAccountDialog';
import { LegalLinks } from './legal/LegalLinks';
import { CoachingComingSoonCard } from './coaching/CoachingComingSoonCard';
import { SHOW_COACHING_SUBSCRIPTION } from '@/constants/Config';
import { deleteMyAccount } from '@/lib/supabase/account';
import { setAccountDeletedNotice } from '@/lib/accountDeletion';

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
  const textColor = useThemeColor({}, 'text');
  const insets = useSafeAreaInsets();
  const { animalAura } = useQuiz();
  const animalName = animalAura?.name ?? null;
  const subtitle = getAccountSubtitle(animalName, user?.created_at);
  const { subscription, openPaywall, openPortal, openCoachingInfo } = useSubscription();
  const subscriptionCard = getSubscriptionCard(subscription);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  // iOS can't present a modal while another one is still sliding away, so the
  // invite popup opens from this modal's onDismiss there.
  const isInvitePendingRef = useRef(false);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  function handleInvite() {
    if (Platform.OS === 'ios') {
      isInvitePendingRef.current = true;
    } else {
      setIsInviteOpen(true);
    }
    handleClose();
  }

  function handleAccountDismiss() {
    if (!isInvitePendingRef.current) return;
    isInvitePendingRef.current = false;
    setIsInviteOpen(true);
  }

  // The invite popup closes itself first, then this switches tabs.
  function handleInviteLink(route: InviteLinkRoute) {
    router.navigate(route);
  }

  function handleClose() {
    clearMessageTimeouts();
    onClose();
    dispatch({ type: 'RESET' });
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

  function openDeleteDialog() {
    setDeleteError(null);
    setIsDeleteOpen(true);
  }

  async function handleDeleteAccount() {
    if (isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteMyAccount();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
      setIsDeleting(false);
      return;
    }
    // The login is gone: sign out locally (the server call may fail now, that's fine)
    // and show the welcome screen with a short "deleted" note.
    setAccountDeletedNotice();
    setIsDeleting(false);
    setIsDeleteOpen(false);
    handleClose();
    await signOut().catch(() => undefined);
    router.replace('/welcome');
  }

  function renderSubscriptionCard() {
    if (!SHOW_COACHING_SUBSCRIPTION) {
      return (
        <CoachingComingSoonCard
          onPress={() => {
            handleClose();
            openCoachingInfo();
          }}
        />
      );
    }
    const card = subscriptionCard;
    return (
      <View style={styles.subscriptionCard}>
        <View style={styles.subscriptionHeader}>
          <Ionicons name="compass-outline" size={16} color={Colors.textSecondary} />
          <ThemedText type="secondary" style={styles.subscriptionLabel}>Coaching</ThemedText>
        </View>
        <View style={styles.subscriptionTitleRow}>
          {card.kind === 'past_due' ? (
            <Ionicons name="alert-circle" size={18} color={Colors.danger} style={styles.subscriptionTitleIcon} />
          ) : null}
          <ThemedText
            type={card.kind === 'none' ? 'secondary' : undefined}
            style={[
              card.kind === 'none' ? styles.subscriptionPitch : styles.subscriptionTitle,
              card.kind === 'past_due' && styles.subscriptionWarning,
            ]}
            accessibilityRole={card.kind === 'past_due' ? 'alert' : undefined}
          >
            {card.title}
          </ThemedText>
        </View>
        {card.trialProgress !== null ? (
          <View
            style={styles.trialTrack}
            accessibilityRole="progressbar"
            accessibilityLabel="Free trial used"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(card.trialProgress * 100) }}
          >
            <View style={[styles.trialFill, { width: `${Math.round(card.trialProgress * 100)}%` }]} />
          </View>
        ) : null}
        {card.canManage ? (
          <AuraButton
            label="Manage subscription"
            variant="secondary"
            icon="card-outline"
            onPress={handleManageSubscription}
            isLoading={isOpeningPortal}
            style={styles.subscriptionButton}
          />
        ) : null}
        {card.canUpgrade ? (
          <AuraButton
            label="Upgrade to Coaching"
            icon="sparkles-outline"
            onPress={handleSubscribe}
            style={styles.subscriptionButton}
          />
        ) : null}
        {portalError ? (
          <ThemedText style={[styles.errorText, styles.portalError]} accessibilityRole="alert">{portalError}</ThemedText>
        ) : null}
      </View>
    );
  }

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={handleClose}
        onDismiss={handleAccountDismiss}
      >
        <View style={[styles.modalOverlay, { backgroundColor: Colors.overlay }]}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24 },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Tapping around the card closes the menu. */}
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => {
                if (Platform.OS !== 'web') Keyboard.dismiss();
                handleClose();
              }}
              accessible={false}
            />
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
                {animalName ? (
                  <AuraAvatar animalName={animalName} size="medium" style={styles.auraAvatar} />
                ) : (
                  <View style={styles.avatarContainer}>
                    <ThemedText style={styles.avatarText}>
                      {displayName.charAt(0).toUpperCase()}
                    </ThemedText>
                  </View>
                )}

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
                      accessibilityRole="button"
                      accessibilityLabel="Save name"
                    >
                      <Ionicons name="checkmark" size={22} color={Colors.onPrimary} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.nameContainer}
                    onPress={() => dispatch({ type: 'SET_EDITING_NAME', isEditing: true })}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit name, ${displayName}`}
                  >
                    <ThemedText style={styles.nameText}>{displayName}</ThemedText>
                    <Ionicons name="pencil" size={16} color={textColor} style={styles.editIcon} />
                  </TouchableOpacity>
                )}
                {subtitle ? (
                  <ThemedText type="secondary" style={styles.subtitleText}>
                    {animalName ? (
                      <ThemedText style={[styles.subtitleText, { color: getAuraColor(animalName) }]}>{animalName}</ThemedText>
                    ) : null}
                    {animalName ? subtitle.slice(animalName.length) : subtitle}
                  </ThemedText>
                ) : null}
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
                {renderSubscriptionCard()}
              </View>

              <View style={styles.section}>
                <AuraButton
                  label="Invite someone"
                  variant="secondary"
                  icon="person-add-outline"
                  onPress={handleInvite}
                />
              </View>

              <TouchableOpacity
                style={styles.signOutButton}
                onPress={handleSignOut}
                accessibilityRole="button"
              >
                <Ionicons name="log-out-outline" size={20} color={Colors.danger} />
                <ThemedText style={styles.signOutText}>Sign out</ThemedText>
              </TouchableOpacity>

              <Pressable
                onPress={openDeleteDialog}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [styles.deleteAccountLink, pressed && { opacity: 0.7 }]}
              >
                <ThemedText style={styles.deleteAccountText}>Delete account</ThemedText>
              </Pressable>
              <LegalLinks onBeforeNavigate={onClose} style={styles.legalLinks} />
              {/* Inside the account Modal, so iOS presents it on top of it. */}
              <DeleteAccountDialog
                visible={isDeleteOpen}
                isDeleting={isDeleting}
                errorMessage={deleteError}
                onConfirm={handleDeleteAccount}
                onClose={() => setIsDeleteOpen(false)}
              />
            </ThemedView>
          </ScrollView>
        </View>
      </Modal>
      <InviteModal visible={isInviteOpen} onClose={() => setIsInviteOpen(false)} onLinkPress={handleInviteLink} />
    </>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  modalContent: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 24,
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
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
    marginBottom: 16,
  },
  auraAvatar: {
    marginBottom: 12,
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
  subtitleText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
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
  subscriptionCard: {
    backgroundColor: Colors.cardRaised,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    padding: 16,
  },
  subscriptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  subscriptionLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  subscriptionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  subscriptionTitleIcon: {
    marginRight: 6,
  },
  subscriptionTitle: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
  },
  subscriptionPitch: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  subscriptionWarning: {
    color: Colors.danger,
  },
  trialTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    overflow: 'hidden',
    marginTop: 10,
  },
  trialFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: Colors.text,
  },
  subscriptionButton: {
    marginTop: 14,
  },
  portalError: {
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
  legalLinks: {
    marginTop: 8,
  },
  deleteAccountLink: {
    alignSelf: 'center',
    marginTop: 16,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  deleteAccountText: {
    color: withAlpha(Colors.danger, 0.7),
    fontSize: 13,
    lineHeight: 18,
  },
}); 
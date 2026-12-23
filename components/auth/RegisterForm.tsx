import React, { useEffect, useState } from 'react';
import { 
  View, 
  TextInput, 
  TouchableOpacity, 
  Text, 
  StyleSheet, 
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Keyboard
} from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LegalConsent } from '../legal/LegalLinks';
import { Colors } from '@/constants/Colors';
import { FormMessage, FormMessageState } from './FormMessage';
import { loadPendingGuestResult } from '@/lib/guestQuiz';
import { loadHeldInvite, loadPendingInvite } from '@/lib/pendingInvite';
import { chooseInviteForSignUp } from '@/lib/pendingInviteSignup';
import { getResendCooldownRemaining } from '@/lib/signUpFlow';
import { resendConfirmationEmail } from '@/lib/supabase/signUpFlow';

interface RegisterFormProps {
  onLoginPress?: () => void;
}

export function RegisterForm({ onLoginPress }: RegisterFormProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [message, setMessage] = useState<FormMessageState | null>(null);
  const { signUp } = useAuth();
  // Set after a successful sign-up that needs email confirmation: the form is replaced by a "check your email" state.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const [isEmailTaken, setIsEmailTaken] = useState(false);

  // Counts the resend cooldown down once a second.
  useEffect(() => {
    if (lastSentAt === null) return;
    const tick = () => setCooldown(getResendCooldownRemaining(lastSentAt));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lastSentAt]);

  // Editing any field clears the previous message.
  function withMessageReset(setter: (value: string) => void) {
    return (value: string) => {
      setter(value);
      setMessage(null);
      setIsEmailTaken(false);
    };
  }
  const navigation = useNavigation();
  const router = useRouter();

  const handleRegister = async () => {
    if (!fullName || !email || !password || !confirmPassword) {
      setMessage({ type: 'error', text: 'Please fill in all fields.' });
      return;
    }

    if (password !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    if (password.length < 6) {
      setMessage({ type: 'error', text: 'Password must be at least 6 characters.' });
      return;
    }

    setMessage(null);
    setIsEmailTaken(false);
    setIsLoading(true);
    try {
      const trimmedEmail = email.trim();
      // A quiz taken before sign-up goes into the new account's metadata (it must survive a
      // confirmation link opened elsewhere); the copy on this device is removed by signUp on success.
      const pendingQuiz = await loadPendingGuestResult();
      // Same for an invite link: the newest wins; with none opened now, the one kept for this email
      // from an earlier, unconfirmed sign-up.
      const pendingInvite = chooseInviteForSignUp({
        local: await loadPendingInvite(),
        held: await loadHeldInvite(trimmedEmail),
      });
      const { error, needsEmailConfirmation, alreadyRegistered } = await signUp(
        trimmedEmail,
        password,
        fullName,
        pendingQuiz,
        pendingInvite
      );
      if (alreadyRegistered) {
        setIsEmailTaken(true);
        return;
      }
      if (error) throw error;

      // Email confirmation is off: sign-up returns a session and the AuthGuard takes the new user
      // straight into the app. With it on there is no session yet: replace the form with a
      // confirmation state.
      if (needsEmailConfirmation) {
        setSentTo(trimmedEmail);
        setLastSentAt(Date.now());
      }
    } catch (error: any) {
      setMessage({ type: 'error', text: error.message || 'An error occurred during registration.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (!sentTo || isResending || cooldown > 0) return;
    setIsResending(true);
    setMessage(null);
    const { error } = await resendConfirmationEmail(sentTo);
    setIsResending(false);
    if (error) {
      setMessage({ type: 'error', text: error });
      return;
    }
    setLastSentAt(Date.now());
    setMessage({ type: 'info', text: 'Email sent again. Check your inbox and spam folder.' });
  };

  const navigateToLogin = () => {
    if (onLoginPress) {
      onLoginPress();
      return;
    }
    router.replace('/(auth)/login');
  };

  const navigateToLoginWithEmail = () => {
    router.replace({ pathname: '/(auth)/login', params: { email: email.trim() } });
  };

  if (sentTo) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.formContainer}>
            <Text style={styles.title}>Check your email</Text>
            <Text style={styles.confirmText}>We sent a confirmation link to</Text>
            <Text style={styles.confirmEmail}>{sentTo}</Text>
            <Text style={styles.confirmHint}>
              Open it to confirm your account, then sign in. Can&apos;t find it? Check your spam folder.
            </Text>
            <TouchableOpacity
              style={[styles.button, (isResending || cooldown > 0) && styles.buttonDisabled]}
              onPress={handleResend}
              disabled={isResending || cooldown > 0}
              accessibilityRole="button"
            >
              {isResending ? (
                <ActivityIndicator color={Colors.onPrimary} />
              ) : (
                <Text style={styles.buttonText}>
                  {cooldown > 0 ? `Resend email (${cooldown}s)` : 'Resend email'}
                </Text>
              )}
            </TouchableOpacity>
            <FormMessage message={message} />
            <TouchableOpacity style={styles.linkButton} onPress={navigateToLoginWithEmail}>
              <Text style={styles.linkButtonEmphasis}>Back to sign in</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <ScrollView 
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.formContainer}>
          <Text style={styles.title}>Create account</Text>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Full name</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter your full name"
              value={fullName}
              onChangeText={withMessageReset(setFullName)}
              autoCapitalize="words"
              placeholderTextColor={Colors.textMuted}
              keyboardAppearance="dark"
            />
          </View>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Email address</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter your email"
              value={email}
              onChangeText={withMessageReset(setEmail)}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholderTextColor={Colors.textMuted}
              keyboardAppearance="dark"
            />
          </View>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Password</Text>
            <View style={styles.passwordContainer}>
              <TextInput
                style={styles.passwordInput}
                placeholder="Create a password"
                value={password}
                onChangeText={withMessageReset(setPassword)}
                secureTextEntry={!showPassword}
                placeholderTextColor={Colors.textMuted}
              keyboardAppearance="dark"
                textContentType="oneTimeCode"
              />
              <TouchableOpacity 
                style={styles.eyeIcon}
                onPress={() => setShowPassword(!showPassword)}
              >
                <Ionicons 
                  name={showPassword ? "eye-off" : "eye"} 
                  size={22} 
                  color={Colors.textMuted} 
                />
              </TouchableOpacity>
            </View>
            {password.length > 0 && password.length < 6 && (
            <Text style={styles.helperText}>
              Password must be at least 6 characters
            </Text>
            )}
          </View>
          
          <View style={styles.inputContainer}>
            <Text style={styles.inputLabel}>Confirm password</Text>
            <View style={styles.passwordContainer}>
              <TextInput
                style={styles.passwordInput}
                placeholder="Confirm your password"
                value={confirmPassword}
                onChangeText={withMessageReset(setConfirmPassword)}
                secureTextEntry={!showConfirmPassword}
                placeholderTextColor={Colors.textMuted}
              keyboardAppearance="dark"
                textContentType="oneTimeCode"
              />
              <TouchableOpacity 
                style={styles.eyeIcon}
                onPress={() => setShowConfirmPassword(!showConfirmPassword)}
              >
                <Ionicons 
                  name={showConfirmPassword ? "eye-off" : "eye"} 
                  size={22} 
                  color={Colors.textMuted} 
                />
              </TouchableOpacity>
            </View>
          </View>
          
          <TouchableOpacity 
            style={styles.button}
            onPress={handleRegister}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={Colors.onPrimary} />
            ) : (
              <Text style={styles.buttonText}>Register</Text>
            )}
          </TouchableOpacity>

          <LegalConsent style={styles.consent} />

          <FormMessage message={message} />

          {isEmailTaken && (
            <View style={styles.takenBox} accessibilityRole="alert">
              <Text style={styles.takenText}>This email already has an account.</Text>
              <TouchableOpacity onPress={navigateToLoginWithEmail} accessibilityRole="link">
                <Text style={styles.takenLink}>Sign in</Text>
              </TouchableOpacity>
            </View>
          )}
          
          <TouchableOpacity 
            style={styles.linkButton}
            onPress={navigateToLogin}
          >
            <Text style={styles.linkButtonText}>
              Already have an account? <Text style={styles.linkButtonEmphasis}>Sign in</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  formContainer: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  title: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '500',
    marginBottom: 28,
    textAlign: 'center',
    color: Colors.text,
  },
  inputContainer: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 8,
    color: Colors.textSecondary,
  },
  input: {
    backgroundColor: Colors.cardRaised,
    padding: 16,
    borderRadius: 14,
    fontSize: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.cardRaised,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  passwordInput: {
    flex: 1,
    padding: 16,
    fontSize: 16,
    color: Colors.text,
  },
  eyeIcon: {
    padding: 10,
    marginRight: 10,
  },
  helperText: {
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 6,
  },
  button: {
    backgroundColor: Colors.primary,
    minHeight: 54,
    padding: 16,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  buttonText: {
    color: Colors.onPrimary,
    fontWeight: '500',
    fontSize: 16,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  confirmText: {
    fontSize: 16,
    textAlign: 'center',
    color: Colors.textSecondary,
  },
  confirmEmail: {
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
    color: Colors.text,
    marginTop: 6,
    marginBottom: 14,
  },
  confirmHint: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    color: Colors.textMuted,
    marginBottom: 20,
  },
  takenBox: {
    marginTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  takenText: {
    fontSize: 14,
    color: Colors.danger,
  },
  takenLink: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
    textDecorationLine: 'underline',
  },
  consent: {
    marginTop: 14,
  },
  linkButton: {
    marginTop: 24,
    alignItems: 'center',
  },
  linkButtonText: {
    color: Colors.textSecondary,
    fontSize: 15,
  },
  linkButtonEmphasis: {
    color: Colors.text,
    fontWeight: '500',
  },
}); 
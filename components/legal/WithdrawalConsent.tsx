import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/ThemedText';
import { Colors } from '@/constants/Colors';
import { WITHDRAWAL_CONSENT_TEXT } from '@/constants/legal';

interface WithdrawalConsentProps {
  isChecked: boolean;
  onChange: (isChecked: boolean) => void;
  isDisabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Required checkbox shown before a payment: the buyer asks for immediate access and accepts
 * losing the 14-day right of withdrawal once access starts. The pay button stays disabled until
 * it's ticked; the Edge Functions refuse the checkout without it and store the agreement.
 */
export function WithdrawalConsent({ isChecked, onChange, isDisabled = false, style }: WithdrawalConsentProps) {
  return (
    <Pressable
      onPress={() => onChange(!isChecked)}
      disabled={isDisabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: isChecked, disabled: isDisabled }}
      accessibilityLabel={WITHDRAWAL_CONSENT_TEXT}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }, style]}
    >
      <View style={[styles.box, isChecked && styles.boxChecked]}>
        {isChecked ? <Ionicons name="checkmark" size={16} color={Colors.onPrimary} /> : null}
      </View>
      <ThemedText type="secondary" style={styles.text}>{WITHDRAWAL_CONSENT_TEXT}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    alignSelf: 'stretch',
    paddingVertical: 6,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    marginRight: 12,
  },
  boxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  text: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
});

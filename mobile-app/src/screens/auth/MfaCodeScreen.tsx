import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import { useAuthStore } from '../../store/useAuthStore';
import { FontSize, Spacing, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';

type Props = NativeStackScreenProps<any, 'MfaCode'>;

/**
 * Second step of a login for accounts with two-factor authentication enabled.
 * Receives the short-lived mfaToken from the login response and exchanges it
 * together with the 6-digit TOTP code for a full session.
 */
export default function MfaCodeScreen({ navigation, route }: Props) {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const mfaToken: string = (route.params as any)?.mfaToken || '';
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const { verifyMfa, isLoading } = useAuthStore();

  const handleVerify = async () => {
    const trimmed = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Enter the 6-digit code from your authenticator app');
      return;
    }
    setError(undefined);
    const result = await verifyMfa(mfaToken, trimmed);
    if (result.error) {
      // An expired challenge means the user must log in again.
      if (/expired|invalid.*(challenge|token)/i.test(result.error)) {
        setError('This login attempt expired. Please sign in again.');
      } else {
        setError(result.error);
      }
    }
    // On success the auth store flips isAuthenticated and the root navigator
    // switches to the app stack automatically.
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Ionicons name="shield-checkmark-outline" size={48} color={Colors.primary} />
          <Text style={styles.title}>Two-factor authentication</Text>
          <Text style={styles.subtitle}>
            Enter the 6-digit code from your authenticator app
          </Text>
        </View>

        <View style={styles.form}>
          <Input
            label="Authentication code"
            placeholder="123456"
            leftIcon="keypad-outline"
            keyboardType="number-pad"
            autoCapitalize="none"
            maxLength={6}
            value={code}
            onChangeText={(v) => {
              setCode(v);
              if (error) setError(undefined);
            }}
            error={error}
          />
          <Button title="Verify" onPress={handleVerify} loading={isLoading} size="lg" />
          <Button
            title="Back to Login"
            onPress={() => navigation.goBack()}
            variant="ghost"
            style={{ marginTop: Spacing.md }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (Colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    scroll: {
      flexGrow: 1,
      justifyContent: 'center',
      padding: Spacing.xxl,
    },
    header: { alignItems: 'center', marginBottom: Spacing.xxxl },
    title: {
      fontSize: FontSize.xxl,
      fontWeight: '700',
      color: Colors.text,
      marginTop: Spacing.lg,
    },
    subtitle: {
      fontSize: FontSize.sm,
      color: Colors.textSecondary,
      marginTop: Spacing.sm,
      textAlign: 'center',
    },
    form: { gap: Spacing.lg },
  });

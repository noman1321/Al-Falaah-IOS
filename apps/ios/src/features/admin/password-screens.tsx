import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { StateView } from '@/components/state-view';
import { StatusBanner } from '@/components/status-banner';
import { checkNewPassword, MIN_PASSWORD_LENGTH } from '@/domain/admin/password';
import { Spacing } from '@/theme/tokens';

import { useAdminSession } from './admin-session-context';
import { AdminScreen } from './admin-ui';

/** Password reset by a code emailed to the admin address. */
export function ResetPasswordScreen() {
  const router = useRouter();
  const { isConfigured, requestPasswordReset, completePasswordReset } = useAdminSession();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isConfigured) {
    return (
      <Screen>
        <Card>
          <StateView kind="empty" icon="lock" title="Admin area not available" />
        </Card>
      </Screen>
    );
  }

  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    const failure = await requestPasswordReset(email);
    setBusy(false);
    if (failure) {
      setError(failure.message);
    } else {
      setStep('code');
    }
  };

  const finish = async () => {
    const problem = checkNewPassword(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await completePasswordReset(email, code, password);
    setBusy(false);
    if (failure) {
      setError(failure.message);
      return;
    }
    router.replace('/more/admin');
  };

  return (
    <Screen>
      {step === 'email' ? (
        <Card style={styles.form}>
          <AppText variant="subhead" color="textSecondary">
            Enter your admin email. If it belongs to an admin account, a reset code is emailed to it.
          </AppText>
          <TextField
            label="Admin email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="username"
            error={error}
          />
          <AppButton
            label="Email me a reset code"
            onPress={() => void sendCode()}
            disabled={!emailLooksValid}
            loading={busy}
          />
        </Card>
      ) : (
        <>
          <StatusBanner
            tone="info"
            icon="info"
            title="Check your email"
            message={`If ${email.trim()} is an admin account, a reset code has been sent to it. The code expires after a short time.`}
          />
          <Card style={styles.form}>
            <TextField
              label="Reset code"
              value={code}
              onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 10))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
            />
            <TextField
              label="New password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
            />
            <TextField
              label="Repeat new password"
              value={confirmation}
              onChangeText={setConfirmation}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              error={error}
            />
            <AppButton
              label="Set new password"
              onPress={() => void finish()}
              disabled={code.length < 6 || password.length === 0}
              loading={busy}
            />
            <AppButton
              label="Use a different email"
              variant="secondary"
              onPress={() => {
                setStep('email');
                setCode('');
                setError(null);
              }}
            />
          </Card>
        </>
      )}
    </Screen>
  );
}

/** Change password for the signed-in administrator. */
export function AccountScreen() {
  return <AdminScreen>{() => <ChangePasswordForm />}</AdminScreen>;
}

function ChangePasswordForm() {
  const { me, changePassword } = useAdminSession();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async () => {
    const problem = checkNewPassword(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    setDone(false);
    const failure = await changePassword(password);
    setBusy(false);
    if (failure) {
      setError(failure.message);
      return;
    }
    setPassword('');
    setConfirmation('');
    setDone(true);
  };

  return (
    <>
      {done ? <StatusBanner tone="info" icon="check" title="Password changed" /> : null}
      <Card style={styles.form}>
        <AppText variant="subhead" color="textSecondary">
          Signed in as {me?.email}. If the owner gave you a temporary password, replace it here with
          one only you know.
        </AppText>
        <TextField
          label="New password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        />
        <TextField
          label="Repeat new password"
          value={confirmation}
          onChangeText={setConfirmation}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          error={error}
        />
        <AppButton
          label="Change password"
          onPress={() => void submit()}
          disabled={password.length === 0}
          loading={busy}
        />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.md,
  },
});

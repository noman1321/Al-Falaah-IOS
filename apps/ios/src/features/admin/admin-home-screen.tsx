import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { TextField } from '@/components/form';
import { ListGroup, ListRow } from '@/components/list';
import { Screen } from '@/components/screen';
import { StateView } from '@/components/state-view';
import { StatusBanner } from '@/components/status-banner';
import type { AdminCapability } from '@/data/admin/admin-dto';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { useAdminSession, type AdminNotice } from './admin-session-context';
import { ROLE_LABELS } from './admin-ui';

const NOTICE_COPY: Record<Exclude<AdminNotice, null>, { title: string; message: string }> = {
  'not-authorized': {
    title: 'No admin access',
    message: 'That account is not an active admin for this masjid, so it was signed out.',
  },
  'session-expired': {
    title: 'Signed out',
    message: 'Your sign-in expired. Please sign in again.',
  },
};

/** The Admin entry in More: sign-in for everyone, the dashboard for admins. */
export function AdminHomeScreen() {
  const { isConfigured, status, verifyError, retryVerify, signOut } = useAdminSession();

  if (!isConfigured) {
    return (
      <Screen>
        <Card>
          <StateView
            kind="empty"
            icon="lock"
            title="Admin area not available"
            message="This build of the app is not connected to the masjid's online service, so the admin tools cannot be used."
          />
        </Card>
      </Screen>
    );
  }

  if (status === 'restoring' || status === 'verifying') {
    return (
      <Screen>
        <Card>
          <StateView kind="loading" title="Checking admin access" />
        </Card>
      </Screen>
    );
  }

  if (status === 'verify-failed') {
    return (
      <Screen>
        <Card>
          <StateView
            kind="error"
            title="Admin access could not be checked"
            message={verifyError ?? 'Please try again.'}
            actionLabel="Try again"
            onAction={retryVerify}
          />
        </Card>
        <AppButton label="Sign out" variant="secondary" onPress={() => void signOut()} />
      </Screen>
    );
  }

  return <Screen>{status === 'signed-in' ? <Dashboard /> : <SignInForm />}</Screen>;
}

function SignInForm() {
  const router = useRouter();
  const { notice, signIn } = useAdminSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = email.trim().length > 0 && password.length > 0;

  const submit = async () => {
    if (!canSubmit || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await signIn(email, password);
    setBusy(false);
    // The dashboard replaces this form on success. A revoked account is
    // explained by the notice banner instead of a second message.
    if (failure && failure.kind !== 'not-authorized') {
      setError(failure.message);
    }
    setPassword('');
  };

  const noticeCopy = notice ? NOTICE_COPY[notice] : null;

  return (
    <>
      {noticeCopy ? (
        <StatusBanner tone="warning" icon="lock" title={noticeCopy.title} message={noticeCopy.message} />
      ) : null}
      <Card style={styles.form}>
        <AppText variant="title" accessibilityRole="header">
          Admin sign in
        </AppText>
        <AppText variant="subhead" color="textSecondary">
          For masjid committee members who manage timings and announcements. Worshippers do not need
          to sign in to use the app.
        </AppText>
        <TextField
          label="Admin email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="username"
          returnKeyType="next"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          error={error}
        />
        <AppButton label="Sign in" onPress={() => void submit()} disabled={!canSubmit} loading={busy} />
        <AppButton
          label="Forgot password?"
          variant="secondary"
          onPress={() => router.push('/more/admin/reset-password')}
        />
      </Card>
      <AppText variant="footnote" color="textSecondary" style={styles.note}>
        There is no sign-up. Admin accounts are created by the masjid owner.
      </AppText>
    </>
  );
}

interface DashboardLink {
  title: string;
  subtitle: string;
  href: Href;
  capability?: AdminCapability;
}

const TIMING_LINKS: DashboardLink[] = [
  { title: 'Prayer timings', subtitle: "Azaan, Jama'at and Qaza for each day", href: '/more/admin/schedule' },
  { title: 'Juma', subtitle: 'Friday timings and when they take effect', href: '/more/admin/juma' },
  { title: 'Prayer periods', subtitle: 'Tulu, Zawaal, Gurub, Ishraq, Tahajjud', href: '/more/admin/periods' },
  { title: 'Ramadan', subtitle: 'Sehri and Iftar timetable', href: '/more/admin/ramadan' },
];

const CONTENT_LINKS: DashboardLink[] = [
  { title: 'Announcements', subtitle: 'Write, publish and notify', href: '/more/admin/announcements' },
  { title: 'Islamic events', subtitle: 'Events shown on the calendar', href: '/more/admin/events' },
  { title: 'Hijri date', subtitle: 'Moon-sighting adjustment and corrections', href: '/more/admin/hijri' },
];

const SETTINGS_LINKS: DashboardLink[] = [
  {
    title: 'Masjid details',
    subtitle: 'Address, contact, history and links',
    href: '/more/admin/masjid',
    capability: 'settings.manage',
  },
  {
    title: 'App settings',
    subtitle: 'Update banner and developer contact',
    href: '/more/admin/app-settings',
    capability: 'settings.manage',
  },
  {
    title: 'Admin accounts',
    subtitle: 'Add admins and change roles',
    href: '/more/admin/users',
    capability: 'users.manage',
  },
  {
    title: 'Change history',
    subtitle: 'Who changed what, and when',
    href: '/more/admin/audit',
    capability: 'audit.read',
  },
];

function Dashboard() {
  const router = useRouter();
  const { me, can, signOut } = useAdminSession();

  if (!me) {
    return null;
  }

  const renderLinks = (links: DashboardLink[]) =>
    links
      .filter((link) => !link.capability || can(link.capability))
      .map((link) => (
        <ListRow
          key={link.title}
          title={link.title}
          subtitle={link.subtitle}
          accessory="link"
          onPress={() => router.push(link.href)}
        />
      ));

  const settingsRows = renderLinks(SETTINGS_LINKS);

  const confirmSignOut = async () => {
    const confirmed = await confirmAction({
      title: 'Sign out?',
      message: 'You will need your admin email and password to sign in again.',
      confirmLabel: 'Sign out',
      destructive: true,
    });
    if (confirmed) {
      await signOut();
    }
  };

  return (
    <>
      <Card style={styles.identity}>
        <AppText variant="title" accessibilityRole="header">
          {me.masjid_name}
        </AppText>
        <AppText variant="subhead" color="textSecondary">
          Signed in as {me.email}
        </AppText>
        <AppText variant="subhead" color="accent" style={styles.bold}>
          {ROLE_LABELS[me.role]}
        </AppText>
      </Card>

      {can('content.publish') ? null : (
        <StatusBanner
          tone="info"
          icon="info"
          title="You can prepare drafts"
          message="Your role can save drafts. An admin or the owner publishes them to worshippers."
        />
      )}

      <ListGroup
        title="Timings"
        footer="Nothing reaches worshippers until it is published. Every change is recorded with your name.">
        {renderLinks(TIMING_LINKS)}
      </ListGroup>
      <ListGroup title="Content">{renderLinks(CONTENT_LINKS)}</ListGroup>
      {settingsRows.length > 0 ? <ListGroup title="Masjid and app">{settingsRows}</ListGroup> : null}
      <ListGroup title="Account">
        <ListRow
          title="Change password"
          accessory="link"
          onPress={() => router.push('/more/admin/account')}
        />
        <ListRow title="Sign out" destructive onPress={() => void confirmSignOut()} />
      </ListGroup>
    </>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.md,
  },
  identity: {
    gap: Spacing.xs,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
  bold: {
    fontWeight: '600',
  },
});

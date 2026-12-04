import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { StateView } from '@/components/state-view';
import { StatusBanner } from '@/components/status-banner';
import type { AdminCapability, AdminMeDto } from '@/data/admin/admin-dto';
import { addMonths, getMonthOf } from '@/domain/time/month';
import { formatLongDate, type LocalDate } from '@/domain/time/zoned';
import { MonthCalendar } from '@/features/namaz/month-calendar';
import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Radius, Spacing } from '@/theme/tokens';

import { useAdminSession } from './admin-session-context';
import type { AdminAction, AdminResource } from './use-admin';

export interface AdminScreenContext {
  me: AdminMeDto;
  /** For showing or hiding controls only. The database enforces every permission. */
  can: (capability: AdminCapability) => boolean;
}

export interface AdminScreenProps {
  /** The screen is replaced by a permission notice when the role lacks this. */
  capability?: AdminCapability;
  children: (admin: AdminScreenContext) => ReactNode;
}

/**
 * Wraps every admin screen. The body renders only after the database has
 * confirmed an active admin role; otherwise the reason is shown instead.
 */
export function AdminScreen({ capability, children }: AdminScreenProps) {
  const router = useRouter();
  const { isConfigured, status, me, verifyError, can, retryVerify } = useAdminSession();

  let body: ReactNode;
  if (!isConfigured) {
    body = (
      <Card>
        <StateView
          kind="empty"
          icon="lock"
          title="Admin area not available"
          message="This build of the app is not connected to the masjid's online service, so the admin tools cannot be used."
        />
      </Card>
    );
  } else if (status === 'restoring' || status === 'verifying') {
    body = (
      <Card>
        <StateView kind="loading" title="Checking admin access" />
      </Card>
    );
  } else if (status === 'verify-failed') {
    body = (
      <Card>
        <StateView
          kind="error"
          title="Admin access could not be checked"
          message={verifyError ?? 'Please try again.'}
          actionLabel="Try again"
          onAction={retryVerify}
        />
      </Card>
    );
  } else if (status === 'signed-out' || !me) {
    body = (
      <Card>
        <StateView
          kind="empty"
          icon="lock"
          title="Admin sign-in required"
          message="Sign in with your admin account to open this screen."
          actionLabel="Go to sign in"
          onAction={() => router.replace('/more/admin')}
        />
      </Card>
    );
  } else if (capability && !can(capability)) {
    body = (
      <Card>
        <StateView
          kind="empty"
          icon="lock"
          title="Not available for your role"
          message={`You are signed in as ${ROLE_LABELS[me.role]}. Ask the owner if you need access to this screen.`}
        />
      </Card>
    );
  } else {
    body = children({ me, can });
  }

  return <Screen>{body}</Screen>;
}

export const ROLE_LABELS: Record<AdminMeDto['role'], string> = {
  owner: 'Owner',
  admin: 'Admin',
  editor: 'Editor',
};

/** Loading and error states for one loaded admin resource. */
export function ResourceGate<T>({
  resource,
  children,
}: {
  resource: AdminResource<T>;
  children: (data: T) => ReactNode;
}) {
  if (resource.data !== null) {
    return <>{children(resource.data)}</>;
  }
  if (resource.status === 'error') {
    return (
      <Card>
        <StateView
          kind="error"
          icon={resource.isOffline ? 'offline' : 'warning'}
          title={resource.isOffline ? "Can't load while offline" : 'Could not load'}
          message={resource.error ?? undefined}
          actionLabel="Try again"
          onAction={resource.reload}
        />
      </Card>
    );
  }
  return (
    <Card>
      <StateView kind="loading" title="Loading" />
    </Card>
  );
}

/** The outcome of the last save, publish or delete on a screen. */
export function ActionFeedback({ action }: { action: AdminAction }) {
  if (action.error) {
    return <StatusBanner tone="warning" icon="warning" title="Not saved" message={action.error} />;
  }
  if (action.notice) {
    return <StatusBanner tone="info" icon="check" title={action.notice} />;
  }
  return null;
}

/** Small label such as "Draft" or "Published". */
export function StatusPill({ label, tone }: { label: string; tone: 'draft' | 'published' | 'neutral' }) {
  const { colors, glass } = useTheme();
  const background =
    tone === 'draft' ? colors.warningBackground : tone === 'published' ? colors.infoBackground : glass.track;
  const color = tone === 'draft' ? 'warningText' : tone === 'published' ? 'infoText' : 'textSecondary';
  return (
    <View style={[styles.pill, { backgroundColor: background }]}>
      <AppText variant="caption" color={color} style={styles.pillText}>
        {label.toUpperCase()}
      </AppText>
    </View>
  );
}

export interface DateFieldProps {
  label: string;
  value: LocalDate | null;
  onChange: (date: LocalDate) => void;
  /** Used for the "today" ring and as the month shown before a date is chosen. */
  today: LocalDate;
  placeholder?: string;
  /** When given, a chosen date can be removed again. */
  onClear?: () => void;
}

/** A date shown in words; tapping it opens a month calendar to choose from. */
export function DateField({
  label,
  value,
  onChange,
  today,
  placeholder = 'Choose a date',
  onClear,
}: DateFieldProps) {
  const { colors, glass } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const [month, setMonth] = useState<string | null>(null);
  const shownMonth = month ?? getMonthOf(value ?? today);

  return (
    <View style={styles.dateField}>
      <AppText variant="footnote" color="textSecondary" style={styles.dateLabel}>
        {label}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatLongDate(value) : placeholder}`}
        accessibilityHint={isOpen ? 'Closes the calendar' : 'Opens a calendar to choose a date'}
        accessibilityState={{ expanded: isOpen }}
        onPress={() => {
          setIsOpen(!isOpen);
          setMonth(null);
        }}
        style={({ pressed }) => [
          styles.dateButton,
          { backgroundColor: pressed ? glass.track : glass.control, borderColor: colors.border },
        ]}>
        <Icon name="calendar" size={18} color={colors.accent} />
        <AppText variant="body" color={value ? 'text' : 'textSecondary'} style={styles.dateText}>
          {value ? formatLongDate(value) : placeholder}
        </AppText>
      </Pressable>
      {value && onClear ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Clear ${label}`}
          onPress={() => {
            onClear();
            setIsOpen(false);
          }}
          hitSlop={8}
          style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
          <AppText variant="subhead" color="tint" style={styles.clearText}>
            Clear date
          </AppText>
        </Pressable>
      ) : null}
      {isOpen ? (
        <MonthCalendar
          month={shownMonth}
          days={new Map()}
          today={today}
          selectedDate={value ?? ''}
          canGoBack
          canGoForward
          onPreviousMonth={() => setMonth(addMonths(shownMonth, -1))}
          onNextMonth={() => setMonth(addMonths(shownMonth, 1))}
          onSelectDate={(date) => {
            onChange(date);
            setIsOpen(false);
            setMonth(null);
          }}
        />
      ) : null}
    </View>
  );
}

/** A titled block of form fields. */
export function FormCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Card style={styles.formCard}>
      {title ? (
        <AppText variant="headline" accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 3,
  },
  pillText: {
    fontWeight: '700',
  },
  dateField: {
    gap: Spacing.xs,
  },
  dateLabel: {
    fontWeight: '600',
  },
  dateButton: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.sm,
    borderCurve: 'continuous',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  dateText: {
    flex: 1,
  },
  clearButton: {
    minHeight: MIN_TOUCH_TARGET,
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  clearText: {
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
  formCard: {
    gap: Spacing.md,
  },
});

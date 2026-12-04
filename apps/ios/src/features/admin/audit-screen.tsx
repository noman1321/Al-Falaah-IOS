import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import type { AuditLogDto } from '@/data/admin/admin-dto';
import { describeAuditEntry, formatAuditData } from '@/domain/admin/audit';
import { formatInstant } from '@/domain/time/zoned';
import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, ResourceGate } from './admin-ui';
import { useAdminAction, useAdminResource } from './use-admin';

const PAGE_SIZE = 50;

export function AuditScreen() {
  return <AdminScreen capability="audit.read">{() => <AuditList />}</AdminScreen>;
}

function AuditList() {
  const resource = useAdminResource('audit', (api) => api.listAuditLogs(PAGE_SIZE, 0));
  const more = useAdminAction();
  const [extra, setExtra] = useState<AuditLogDto[]>([]);

  return (
    <ResourceGate resource={resource}>
      {(first) => {
        const items = [...first.items, ...extra];
        const loadMore = async () => {
          const page = await more.run((api) => api.listAuditLogs(PAGE_SIZE, items.length));
          if (page) {
            // Skip anything already listed: new changes shift the pages.
            const known = new Set(items.map((item) => item.id));
            setExtra((current) => [...current, ...page.items.filter((item) => !known.has(item.id))]);
          }
        };

        if (items.length === 0) {
          return (
            <Card>
              <AppText variant="subhead" color="textSecondary">
                No changes have been recorded yet.
              </AppText>
            </Card>
          );
        }

        return (
          <>
            <AppText variant="subhead" color="textSecondary" style={styles.note}>
              Every change made in the admin area, newest first. Entries cannot be edited or deleted.
            </AppText>
            {items.map((entry) => (
              <AuditEntry key={entry.id} entry={entry} />
            ))}
            <ActionFeedback action={more} />
            {items.length < first.total ? (
              <AppButton label="Show older changes" variant="secondary" onPress={() => void loadMore()} loading={more.busy} />
            ) : null}
          </>
        );
      }}
    </ResourceGate>
  );
}

function AuditEntry({ entry }: { entry: AuditLogDto }) {
  const { colors, glass } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const summary = describeAuditEntry(entry);
  const who = `${entry.actor_email ?? 'Unknown account'} (${entry.actor_role})`;
  const when = formatInstant(entry.created_at) ?? entry.created_at;

  return (
    <Card padded={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${summary}. ${who}. ${when}`}
        accessibilityHint={isOpen ? 'Hides the details' : 'Shows what changed'}
        accessibilityState={{ expanded: isOpen }}
        onPress={() => setIsOpen(!isOpen)}
        style={({ pressed }) => [styles.entry, pressed && { backgroundColor: glass.track }]}>
        <AppText variant="headline">{summary}</AppText>
        <AppText variant="footnote" color="textSecondary">
          {who}
        </AppText>
        <AppText variant="footnote" color="textSecondary">
          {when}
        </AppText>
      </Pressable>
      {isOpen ? (
        <View style={[styles.details, { borderTopColor: colors.border }]}>
          <AppText variant="caption" color="textSecondary" style={styles.heading}>
            BEFORE
          </AppText>
          <AppText variant="footnote" selectable>
            {formatAuditData(entry.before_data)}
          </AppText>
          <AppText variant="caption" color="textSecondary" style={styles.heading}>
            AFTER
          </AppText>
          <AppText variant="footnote" selectable>
            {formatAuditData(entry.after_data)}
          </AppText>
          {entry.request_id ? (
            <AppText variant="caption" color="textSecondary" selectable>
              Reference: {entry.request_id}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingHorizontal: Spacing.lg,
  },
  entry: {
    minHeight: MIN_TOUCH_TARGET,
    gap: 2,
    padding: Spacing.lg,
  },
  details: {
    gap: Spacing.xs,
    padding: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontWeight: '700',
  },
});

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { SwitchRow, TimeField } from '@/components/form';
import { StatusBanner } from '@/components/status-banner';
import type { AdminPrayerTimingDto, AdminScheduleDayDto } from '@/data/admin/admin-dto';
import { buildPrayerForm, readPrayerForm, type PrayerForm, type PrayerRowForm } from '@/domain/admin/forms';
import { PRAYER_LABELS, PRAYER_NAMES, type PrayerName } from '@/domain/prayer/types';
import { formatLongDate, formatTime12h, getLocalDate, type LocalDate } from '@/domain/time/zoned';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import {
  ActionFeedback,
  AdminScreen,
  DateField,
  FormCard,
  ResourceGate,
  StatusPill,
  type AdminScreenContext,
} from './admin-ui';
import { RangeSection } from './range-section';
import { useAdminAction, useAdminResource } from './use-admin';

export function ScheduleScreen() {
  return <AdminScreen capability="content.edit">{(admin) => <ScheduleEditor admin={admin} />}</AdminScreen>;
}

function ScheduleEditor({ admin }: { admin: AdminScreenContext }) {
  const today = getLocalDate(new Date());
  const [date, setDate] = useState<LocalDate>(today);
  const resource = useAdminResource(date, (api) => api.getScheduleDay(date));

  return (
    <>
      <FormCard>
        <DateField label="Date" value={date} onChange={setDate} today={today} />
      </FormCard>
      <ResourceGate resource={resource}>
        {(day) => (
          <ScheduleForm
            // A new form for each date; typed values survive a save or publish.
            key={day.date}
            day={day}
            today={today}
            canPublish={admin.can('content.publish')}
            onChanged={resource.setData}
            onReload={resource.reload}
          />
        )}
      </ResourceGate>
    </>
  );
}

function describePublished(row: AdminPrayerTimingDto | undefined): string {
  if (!row) {
    return 'Published: nothing yet';
  }
  const show = (time: string | null) => formatTime12h(time) ?? '—';
  return `Published: Azaan ${show(row.azaan_time)}, Jama'at ${show(row.jamaat_time)}, Qaza ${show(row.qaza_time)}`;
}

function ScheduleForm({
  day,
  today,
  canPublish,
  onChanged,
  onReload,
}: {
  day: AdminScheduleDayDto;
  today: LocalDate;
  canPublish: boolean;
  onChanged: (day: AdminScheduleDayDto) => void;
  onReload: () => void;
}) {
  const action = useAdminAction();
  const [form, setForm] = useState<PrayerForm>(() => buildPrayerForm(day.draft, day.published));
  const [notify, setNotify] = useState(false);

  const setRow = (prayer: PrayerName, change: Partial<PrayerRowForm>) =>
    setForm((current) => ({ ...current, [prayer]: { ...current[prayer], ...change } }));

  const existing = [...day.draft, ...day.published].map((row) => row.prayer_name);

  const readForm = () => {
    const result = readPrayerForm(form, existing);
    if (!result.ok) {
      action.fail(result.message);
      return null;
    }
    return result.value;
  };

  const save = async () => {
    const prayers = readForm();
    if (!prayers) {
      return;
    }
    const saved = await action.run((api) => api.saveScheduleDay(day.date, prayers), {
      notice: 'Draft saved. Worshippers still see the published timings.',
    });
    if (saved) {
      onChanged(saved);
    }
  };

  const publish = async () => {
    const confirmed = await confirmAction({
      title: 'Publish these timings?',
      message: `The saved draft for ${formatLongDate(day.date)} will become the official timings worshippers see.${
        notify ? ' Worshippers who allow notifications will be told that timings changed.' : ''
      }`,
      confirmLabel: 'Publish',
    });
    if (!confirmed) {
      return;
    }
    const result = await action.run((api) => api.publishScheduleDay(day.date, notify), {
      published: true,
      notice: (outcome) =>
        outcome.changed
          ? `Published.${outcome.push_requested ? ' Worshippers are being notified.' : ''}`
          : 'There was no draft to publish. Nothing changed.',
    });
    if (result) {
      onReload();
    }
  };

  return (
    <>
      <View style={styles.statusRow}>
        <StatusPill
          label={
            day.has_unpublished_changes
              ? 'Unpublished draft'
              : day.published.length > 0
                ? 'Published'
                : 'Nothing entered'
          }
          tone={day.has_unpublished_changes ? 'draft' : day.published.length > 0 ? 'published' : 'neutral'}
        />
      </View>

      {day.is_friday ? (
        <StatusBanner
          tone="info"
          icon="info"
          title="Friday"
          message="Worshippers see Juma in place of Dhuhr on Fridays. Set Friday timings on the Juma screen."
        />
      ) : null}

      {day.warnings.length > 0 ? (
        <StatusBanner tone="warning" icon="warning" title="Check before publishing" message={day.warnings.join('\n')} />
      ) : null}

      {PRAYER_NAMES.map((prayer) => (
        <FormCard key={prayer} title={PRAYER_LABELS[prayer]}>
          <View style={styles.times}>
            <TimeField
              label="Azaan"
              value={form[prayer].azaan}
              onChangeText={(azaan) => setRow(prayer, { azaan })}
              defaultMeridiem={prayer === 'fajr' ? 'AM' : 'PM'}
            />
            <TimeField
              label="Jama'at"
              value={form[prayer].jamaat}
              onChangeText={(jamaat) => setRow(prayer, { jamaat })}
              defaultMeridiem={prayer === 'fajr' ? 'AM' : 'PM'}
            />
            <TimeField
              label="Qaza"
              value={form[prayer].qaza}
              onChangeText={(qaza) => setRow(prayer, { qaza })}
              // Isha's time usually ends after midnight.
              defaultMeridiem={prayer === 'fajr' || prayer === 'isha' ? 'AM' : 'PM'}
            />
          </View>
          <AppText variant="footnote" color="textSecondary">
            {describePublished(day.published.find((row) => row.prayer_name === prayer))}
          </AppText>
        </FormCard>
      ))}

      <ActionFeedback action={action} />

      <AppButton label="Save draft" onPress={() => void save()} loading={action.busy} />
      {canPublish ? (
        <FormCard title="Publish">
          <SwitchRow
            title="Notify worshippers"
            subtitle="Sends a push notification that timings changed."
            value={notify}
            onValueChange={setNotify}
          />
          <AppButton
            label="Publish this day"
            variant="secondary"
            onPress={() => void publish()}
            disabled={action.busy || !day.has_unpublished_changes}
            accessibilityHint={day.has_unpublished_changes ? undefined : 'Save a draft first'}
          />
          {day.has_unpublished_changes ? null : (
            <AppText variant="footnote" color="textSecondary">
              Save a draft first. Publishing sends only saved drafts.
            </AppText>
          )}
        </FormCard>
      ) : (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          Your role can save drafts. An admin or the owner publishes them.
        </AppText>
      )}

      <RangeSection
        noun="timings"
        today={today}
        initialFrom={day.date}
        busy={action.busy}
        canPublish={canPublish}
        onProblem={action.fail}
        onSave={(from, to) => {
          const prayers = readForm();
          if (!prayers) {
            return;
          }
          void action
            .run((api) => api.saveScheduleRange(from, to, prayers), {
              notice: (result) => `Drafts saved for ${result.saved_dates.length} days. Not published yet.`,
            })
            .then((result) => {
              if (result) {
                onReload();
              }
            });
        }}
        onPublish={(from, to) => {
          void action
            .run((api) => api.publishScheduleRange(from, to, notify), {
              published: true,
              notice: (result) =>
                result.changed
                  ? `Published ${result.published_dates.length} days.${result.push_requested ? ' Worshippers are being notified.' : ''}`
                  : 'There were no drafts in that range. Nothing changed.',
            })
            .then((result) => {
              if (result) {
                onReload();
              }
            });
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  statusRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.xs,
  },
  times: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
});

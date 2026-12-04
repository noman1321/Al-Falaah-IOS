import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { TextField, TimeField } from '@/components/form';
import type { AdminPeriodsDayDto } from '@/data/admin/admin-dto';
import { buildPeriodForm, readPeriodForm, type PeriodForm, type PeriodRowForm } from '@/domain/admin/forms';
import type { Meridiem } from '@/domain/admin/time-input';
import { PERIOD_LABELS, PERIOD_NAMES, type PeriodName } from '@/domain/prayer/types';
import { formatLongDate, getLocalDate, type LocalDate } from '@/domain/time/zoned';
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

/** Which half of the day each empty field starts on. The admin can always change it. */
const PERIOD_DEFAULT_MERIDIEM: Record<PeriodName, { start: Meridiem; end: Meridiem }> = {
  tahajjud: { start: 'AM', end: 'AM' },
  tulu: { start: 'AM', end: 'AM' },
  ishraq: { start: 'AM', end: 'PM' },
  zawaal: { start: 'PM', end: 'PM' },
  gurub: { start: 'PM', end: 'PM' },
};

export function PeriodsScreen() {
  return <AdminScreen capability="content.edit">{(admin) => <PeriodsEditor admin={admin} />}</AdminScreen>;
}

function PeriodsEditor({ admin }: { admin: AdminScreenContext }) {
  const today = getLocalDate(new Date());
  const [date, setDate] = useState<LocalDate>(today);
  const resource = useAdminResource(date, (api) => api.getPeriodsDay(date));

  return (
    <>
      <AppText variant="subhead" color="textSecondary" style={styles.note}>
        The app shows the times exactly as entered here and does not calculate them. Each period shows
        a short meaning of the term, unless you write your own description for it here.
      </AppText>
      <FormCard>
        <DateField label="Date" value={date} onChange={setDate} today={today} />
      </FormCard>
      <ResourceGate resource={resource}>
        {(day) => (
          <PeriodsForm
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

function PeriodsForm({
  day,
  today,
  canPublish,
  onChanged,
  onReload,
}: {
  day: AdminPeriodsDayDto;
  today: LocalDate;
  canPublish: boolean;
  onChanged: (day: AdminPeriodsDayDto) => void;
  onReload: () => void;
}) {
  const action = useAdminAction();
  const [form, setForm] = useState<PeriodForm>(() => buildPeriodForm(day.draft, day.published));

  const setRow = (period: PeriodName, change: Partial<PeriodRowForm>) =>
    setForm((current) => ({ ...current, [period]: { ...current[period], ...change } }));

  const readForm = () => {
    const result = readPeriodForm(form);
    if (!result.ok) {
      action.fail(result.message);
      return null;
    }
    return result.value;
  };

  const save = async () => {
    const periods = readForm();
    if (!periods) {
      return;
    }
    const saved = await action.run((api) => api.savePeriodsDay(day.date, periods), {
      notice: 'Draft saved. Worshippers still see the published periods.',
    });
    if (saved) {
      onChanged(saved);
    }
  };

  const publish = async () => {
    const confirmed = await confirmAction({
      title: 'Publish these periods?',
      message: `The saved draft for ${formatLongDate(day.date)} will replace the periods worshippers see for that date.`,
      confirmLabel: 'Publish',
    });
    if (!confirmed) {
      return;
    }
    const result = await action.run((api) => api.publishPeriodsDay(day.date), {
      published: true,
      notice: (outcome) => (outcome.changed ? 'Published.' : 'There was no draft to publish. Nothing changed.'),
    });
    if (result) {
      onReload();
    }
  };

  const remove = async () => {
    const confirmed = await confirmAction({
      title: 'Remove all periods for this date?',
      message: `Both the draft and the published periods for ${formatLongDate(day.date)} will be removed.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    const removed = await action.run(
      async (api) => {
        await api.deletePeriodsDay(day.date);
        return true;
      },
      { published: true, notice: 'Periods removed.' },
    );
    if (removed) {
      setForm(buildPeriodForm([], []));
      onReload();
    }
  };

  const hasAnything = day.draft.length > 0 || day.published.length > 0;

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

      {PERIOD_NAMES.map((period) => (
        <FormCard key={period} title={PERIOD_LABELS[period]}>
          <View style={styles.times}>
            <TimeField
              label="Starts"
              value={form[period].start}
              onChangeText={(start) => setRow(period, { start })}
              defaultMeridiem={PERIOD_DEFAULT_MERIDIEM[period].start}
            />
            <TimeField
              label="Ends (optional)"
              value={form[period].end}
              onChangeText={(end) => setRow(period, { end })}
              defaultMeridiem={PERIOD_DEFAULT_MERIDIEM[period].end}
            />
          </View>
          <TextField
            label="Description (optional)"
            value={form[period].description}
            onChangeText={(description) => setRow(period, { description })}
            maxLength={500}
            multiline
          />
        </FormCard>
      ))}

      <ActionFeedback action={action} />

      <AppButton label="Save draft" onPress={() => void save()} loading={action.busy} />
      {canPublish ? (
        <>
          <AppButton
            label="Publish this day"
            variant="secondary"
            onPress={() => void publish()}
            disabled={action.busy || !day.has_unpublished_changes}
          />
          {day.has_unpublished_changes ? null : (
            <AppText variant="footnote" color="textSecondary" style={styles.note}>
              Save a draft first. Publishing sends only saved drafts.
            </AppText>
          )}
          {hasAnything ? (
            <AppButton
              label="Remove periods for this date"
              variant="destructive"
              onPress={() => void remove()}
              disabled={action.busy}
            />
          ) : null}
        </>
      ) : (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          Your role can save drafts. An admin or the owner publishes them.
        </AppText>
      )}

      <RangeSection
        noun="periods"
        today={today}
        initialFrom={day.date}
        busy={action.busy}
        canPublish={canPublish}
        onProblem={action.fail}
        onSave={(from, to) => {
          const periods = readForm();
          if (!periods) {
            return;
          }
          void action
            .run((api) => api.savePeriodsRange(from, to, periods), {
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
            .run((api) => api.publishPeriodsRange(from, to), {
              published: true,
              notice: (result) =>
                result.changed
                  ? `Published ${result.published_dates.length} days.`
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

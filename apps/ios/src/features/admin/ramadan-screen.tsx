import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { ChoiceChips } from '@/components/choice-chips';
import { SwitchRow, TextField, TimeField } from '@/components/form';
import type { AdminRamadanDto } from '@/data/admin/admin-dto';
import {
  buildRamadanForm,
  layoutRamadanDays,
  readInteger,
  readRamadanForm,
  type RamadanRowForm,
} from '@/domain/admin/forms';
import { formatShortDate, getLocalDate, getWeekdayName, type LocalDate } from '@/domain/time/zoned';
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
import { useAdminAction, useAdminResource } from './use-admin';

const DAY_COUNT_OPTIONS = [
  { value: 29, label: '29 days' },
  { value: 30, label: '30 days' },
] as const;

export function RamadanAdminScreen() {
  return <AdminScreen capability="content.edit">{(admin) => <RamadanEditor admin={admin} />}</AdminScreen>;
}

function RamadanEditor({ admin }: { admin: AdminScreenContext }) {
  const resource = useAdminResource('ramadan', (api) => api.getRamadan());
  return (
    <ResourceGate resource={resource}>
      {(ramadan) => (
        <RamadanForm
          ramadan={ramadan}
          canPublish={admin.can('content.publish')}
          canManage={admin.can('settings.manage')}
          onChanged={resource.setData}
          onReload={resource.reload}
        />
      )}
    </ResourceGate>
  );
}

function RamadanForm({
  ramadan,
  canPublish,
  canManage,
  onChanged,
  onReload,
}: {
  ramadan: AdminRamadanDto;
  canPublish: boolean;
  canManage: boolean;
  onChanged: (ramadan: AdminRamadanDto) => void;
  onReload: () => void;
}) {
  const today = getLocalDate(new Date());
  const action = useAdminAction();
  const [isEnabled, setIsEnabled] = useState(ramadan.is_enabled);
  const [year, setYear] = useState(ramadan.ramadan_year ? String(ramadan.ramadan_year) : '');
  const [rows, setRows] = useState<RamadanRowForm[]>(() =>
    buildRamadanForm(ramadan.draft.length > 0 ? ramadan.draft : ramadan.published),
  );

  const firstDay: LocalDate | null = rows[0]?.date ?? null;
  const dayCount = rows.length === 29 ? 29 : 30;

  const setRow = (ramadanDay: number, change: Partial<RamadanRowForm>) =>
    setRows((current) => current.map((row) => (row.ramadanDay === ramadanDay ? { ...row, ...change } : row)));

  const saveSettings = async () => {
    const ramadanYear = year.trim() ? readInteger(year, 1343, 1500) : null;
    if (year.trim() && ramadanYear === null) {
      action.fail('Enter the Hijri year as four digits, for example 1448.');
      return;
    }
    if (isEnabled && !ramadan.is_enabled) {
      const confirmed = await confirmAction({
        title: 'Show Ramadan in the app?',
        message: 'Worshippers will see the Ramadan section with the published Sehri and Iftar timetable.',
        confirmLabel: 'Show',
      });
      if (!confirmed) {
        return;
      }
    }
    const saved = await action.run((api) => api.saveRamadanSettings(isEnabled, ramadanYear), {
      published: true,
      notice: 'Ramadan settings saved.',
    });
    if (saved) {
      onChanged(saved);
    }
  };

  const saveSchedule = async () => {
    const result = readRamadanForm(rows);
    if (!result.ok) {
      action.fail(result.message);
      return;
    }
    const saved = await action.run((api) => api.saveRamadanSchedule(result.value), {
      notice: 'Draft timetable saved. Worshippers still see the published timetable.',
    });
    if (saved) {
      onChanged(saved);
    }
  };

  const publish = async () => {
    const confirmed = await confirmAction({
      title: 'Publish the Ramadan timetable?',
      message: 'The saved draft replaces the whole Sehri and Iftar timetable worshippers see.',
      confirmLabel: 'Publish',
    });
    if (!confirmed) {
      return;
    }
    const result = await action.run((api) => api.publishRamadanSchedule(), {
      published: true,
      notice: (outcome) =>
        outcome.changed
          ? `Published ${outcome.published_dates.length} days.`
          : 'There was no draft to publish. Nothing changed.',
    });
    if (result) {
      onReload();
    }
  };

  return (
    <>
      <StatusPill
        label={
          ramadan.has_unpublished_changes
            ? 'Unpublished draft'
            : ramadan.published.length > 0
              ? 'Timetable published'
              : 'No timetable yet'
        }
        tone={ramadan.has_unpublished_changes ? 'draft' : ramadan.published.length > 0 ? 'published' : 'neutral'}
      />

      <FormCard title="Ramadan section">
        <SwitchRow
          title="Show Ramadan in the app"
          subtitle="Turn on before Ramadan and off after Eid."
          value={isEnabled}
          onValueChange={setIsEnabled}
          disabled={!canManage}
        />
        <TextField
          label="Hijri year (optional)"
          value={year}
          onChangeText={setYear}
          keyboardType="number-pad"
          maxLength={4}
          editable={canManage}
        />
        {canManage ? (
          <AppButton label="Save settings" variant="secondary" onPress={() => void saveSettings()} disabled={action.busy} />
        ) : (
          <AppText variant="footnote" color="textSecondary">
            Only an admin or the owner can change these settings.
          </AppText>
        )}
      </FormCard>

      <FormCard title="Timetable">
        <DateField
          label="First day of Ramadan"
          value={firstDay}
          onChange={(date) => setRows((current) => layoutRamadanDays(date, dayCount, current))}
          today={today}
        />
        {firstDay ? (
          <ChoiceChips
            label="Length"
            options={DAY_COUNT_OPTIONS}
            value={dayCount}
            onChange={(count) => setRows((current) => layoutRamadanDays(firstDay, count, current))}
          />
        ) : (
          <AppText variant="footnote" color="textSecondary">
            Choose the first day to lay out the timetable. Times you have typed are kept if you change it.
          </AppText>
        )}
      </FormCard>

      {rows.map((row) => (
        <FormCard key={row.ramadanDay}>
          <AppText variant="headline">
            Day {row.ramadanDay} · {getWeekdayName(row.date).slice(0, 3)} {formatShortDate(row.date)}
          </AppText>
          <View style={styles.times}>
            <TimeField
              label="Sehri ends"
              value={row.sehri}
              onChangeText={(sehri) => setRow(row.ramadanDay, { sehri })}
              defaultMeridiem="AM"
            />
            <TimeField
              label="Iftar"
              value={row.iftar}
              onChangeText={(iftar) => setRow(row.ramadanDay, { iftar })}
              defaultMeridiem="PM"
            />
          </View>
        </FormCard>
      ))}

      <ActionFeedback action={action} />

      {rows.length > 0 ? (
        <AppButton label="Save draft timetable" onPress={() => void saveSchedule()} loading={action.busy} />
      ) : null}
      {canPublish ? (
        <>
          <AppButton
            label="Publish timetable"
            variant="secondary"
            onPress={() => void publish()}
            disabled={action.busy || !ramadan.has_unpublished_changes}
          />
          {ramadan.has_unpublished_changes ? null : (
            <AppText variant="footnote" color="textSecondary" style={styles.note}>
              Save a draft first. Publishing sends only the saved draft.
            </AppText>
          )}
        </>
      ) : (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          Your role can save drafts. An admin or the owner publishes them.
        </AppText>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  times: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
});

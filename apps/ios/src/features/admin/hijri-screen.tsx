import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { ChoiceChips } from '@/components/choice-chips';
import { TextField } from '@/components/form';
import { ListGroup, ListRow } from '@/components/list';
import type { AdminHijriDto, HijriOverrideDto } from '@/data/admin/admin-dto';
import { readInteger, textOrNull } from '@/domain/admin/forms';
import { formatHijriDate, HIJRI_MONTH_OPTIONS } from '@/domain/hijri/months';
import { formatLongDate, type LocalDate } from '@/domain/time/zoned';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, DateField, FormCard, ResourceGate, type AdminScreenContext } from './admin-ui';
import { useAdminAction, useAdminResource } from './use-admin';

const ADJUSTMENT_OPTIONS = [
  { value: -2, label: '−2 days' },
  { value: -1, label: '−1 day' },
  { value: 0, label: 'No change' },
  { value: 1, label: '+1 day' },
  { value: 2, label: '+2 days' },
] as const;

export function HijriScreen() {
  return <AdminScreen>{(admin) => <HijriEditor admin={admin} />}</AdminScreen>;
}

function HijriEditor({ admin }: { admin: AdminScreenContext }) {
  const resource = useAdminResource('hijri', (api) => api.getHijri());
  return (
    <ResourceGate resource={resource}>
      {(hijri) => (
        <HijriForm hijri={hijri} canManage={admin.can('settings.manage')} onChanged={resource.setData} onReload={resource.reload} />
      )}
    </ResourceGate>
  );
}

function HijriForm({
  hijri,
  canManage,
  onChanged,
  onReload,
}: {
  hijri: AdminHijriDto;
  canManage: boolean;
  onChanged: (hijri: AdminHijriDto) => void;
  onReload: () => void;
}) {
  const action = useAdminAction();
  const [adjustment, setAdjustment] = useState(hijri.adjustment_days);
  const [date, setDate] = useState<LocalDate | null>(null);
  const [day, setDay] = useState('');
  const [month, setMonth] = useState<number | null>(null);
  const [year, setYear] = useState(hijri.today_hijri ? String(hijri.today_hijri.year) : '');
  const [reason, setReason] = useState('');

  const saveAdjustment = async () => {
    const confirmed = await confirmAction({
      title: 'Change the Islamic date?',
      message:
        'This shifts the Islamic date shown to every worshipper for every day, except days with a manual correction. It takes effect immediately.',
      confirmLabel: 'Change',
    });
    if (!confirmed) {
      return;
    }
    const saved = await action.run((api) => api.saveHijriAdjustment(adjustment), {
      published: true,
      notice: 'Adjustment saved.',
    });
    if (saved) {
      onChanged(saved);
    }
  };

  const saveOverride = async () => {
    const hijriDay = readInteger(day, 1, 30);
    const hijriYear = readInteger(year, 1343, 1500);
    if (!date || !month || hijriDay === null || hijriYear === null) {
      action.fail('Choose the Gregorian date and the Islamic month, and enter a day (1–30) and a Hijri year.');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Set this Islamic date?',
      message: `${formatLongDate(date)} will be shown as ${formatHijriDate(hijriDay, month, hijriYear)}. Only this one day is corrected; it takes effect immediately.`,
      confirmLabel: 'Set date',
    });
    if (!confirmed) {
      return;
    }
    const saved = await action.run(
      (api) =>
        api.saveHijriOverride(date, {
          hijri_year: hijriYear,
          hijri_month: month,
          hijri_day: hijriDay,
          reason: textOrNull(reason),
        }),
      { published: true, notice: 'Correction saved.' },
    );
    if (saved) {
      onChanged(saved);
      setDate(null);
      setDay('');
      setReason('');
    }
  };

  const removeOverride = async (override: HijriOverrideDto) => {
    const confirmed = await confirmAction({
      title: 'Remove this correction?',
      message: `${formatLongDate(override.gregorian_date)} will go back to the calculated Islamic date.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    const removed = await action.run(
      async (api) => {
        await api.deleteHijriOverride(override.gregorian_date);
        return true;
      },
      { published: true, notice: 'Correction removed.' },
    );
    if (removed) {
      onReload();
    }
  };

  return (
    <>
      <FormCard title="Today">
        <AppText variant="body">{formatLongDate(hijri.today)}</AppText>
        <AppText variant="headline" color="accent">
          {hijri.today_hijri?.label ?? 'Islamic date not available'}
        </AppText>
        {hijri.today_hijri?.is_override ? (
          <AppText variant="footnote" color="textSecondary">
            Set by a manual correction.
          </AppText>
        ) : null}
      </FormCard>

      <AppText variant="subhead" color="textSecondary" style={styles.note}>
        The app calculates the Islamic date and the committee corrects it after moon sighting. The
        calculation is a starting point, not a ruling.
      </AppText>

      <ActionFeedback action={action} />

      <FormCard title="Moon-sighting adjustment">
        <ChoiceChips
          label="Shift every Islamic date by"
          options={ADJUSTMENT_OPTIONS}
          value={adjustment}
          onChange={setAdjustment}
        />
        {canManage ? (
          <AppButton
            label="Save adjustment"
            onPress={() => void saveAdjustment()}
            disabled={adjustment === hijri.adjustment_days}
            loading={action.busy}
          />
        ) : (
          <AppText variant="footnote" color="textSecondary">
            Only an admin or the owner can change this.
          </AppText>
        )}
      </FormCard>

      {hijri.overrides.length > 0 ? (
        <ListGroup title="Manual corrections" footer={canManage ? 'Tap a correction to remove it.' : undefined}>
          {hijri.overrides.map((override) => (
            <ListRow
              key={override.gregorian_date}
              title={formatLongDate(override.gregorian_date)}
              subtitle={[
                formatHijriDate(override.hijri_day, override.hijri_month, override.hijri_year),
                override.reason,
              ]
                .filter(Boolean)
                .join('\n')}
              onPress={canManage ? () => void removeOverride(override) : undefined}
              accessibilityHint={canManage ? 'Removes this correction after confirmation' : undefined}
            />
          ))}
        </ListGroup>
      ) : null}

      {canManage ? (
        <FormCard title="Correct one day">
          <DateField label="Gregorian date" value={date} onChange={setDate} today={hijri.today} />
          <ChoiceChips label="Islamic month" options={HIJRI_MONTH_OPTIONS} value={month} onChange={setMonth} />
          <View style={styles.row}>
            <View style={styles.cell}>
              <TextField label="Islamic day" value={day} onChangeText={setDay} keyboardType="number-pad" maxLength={2} />
            </View>
            <View style={styles.cell}>
              <TextField label="Hijri year" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
            </View>
          </View>
          <TextField
            label="Reason (optional)"
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            helper="Recorded in the change history, for example: moon sighted on 18 February."
          />
          <AppButton label="Save correction" variant="secondary" onPress={() => void saveOverride()} disabled={action.busy} />
        </FormCard>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingHorizontal: Spacing.lg,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  cell: {
    flex: 1,
  },
});

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { SwitchRow, TimeField } from '@/components/form';
import { ListGroup, ListRow } from '@/components/list';
import type { AdminJumaEntryDto, AdminJumaListDto, AdminJumaSlotDto } from '@/data/admin/admin-dto';
import { buildJumaForm, readJumaForm, type JumaForm, type JumaSlotForm } from '@/domain/admin/forms';
import { addDays, formatLongDate, formatTime12h, getLocalDate, getWeekday, type LocalDate } from '@/domain/time/zoned';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, DateField, FormCard, ResourceGate, type AdminScreenContext } from './admin-ui';
import { useAdminAction, useAdminResource } from './use-admin';

export function JumaScreen() {
  return <AdminScreen capability="content.edit">{(admin) => <JumaEditor admin={admin} />}</AdminScreen>;
}

/** Today if it is a Friday, otherwise the next Friday. */
function upcomingFriday(today: LocalDate): LocalDate {
  return addDays(today, (5 - getWeekday(today) + 7) % 7);
}

function describeSlots(slots: AdminJumaSlotDto[]): string {
  return [...slots]
    .sort((a, b) => a.slot_number - b.slot_number)
    .map((slot) => `Juma ${slot.slot_number}: ${formatTime12h(slot.jamaat_time) ?? '—'}`)
    .join('  ·  ');
}

function JumaEditor({ admin }: { admin: AdminScreenContext }) {
  const today = getLocalDate(new Date());
  const resource = useAdminResource('juma', (api) => api.listJuma());
  const [effectiveDate, setEffectiveDate] = useState<LocalDate>(() => upcomingFriday(today));

  return (
    <ResourceGate resource={resource}>
      {(list) => {
        const entry = list.items.find((item) => item.effective_date === effectiveDate) ?? null;
        return (
          <>
            <AppText variant="subhead" color="textSecondary" style={styles.note}>
              A Juma entry applies to every Friday on or after its start date, until a later entry takes
              over. On Fridays worshippers see Juma in place of Dhuhr.
            </AppText>

            <JumaList list={list} selected={effectiveDate} onSelect={setEffectiveDate} />

            <FormCard title={entry ? 'Edit entry' : 'New entry'}>
              <DateField label="Applies from" value={effectiveDate} onChange={setEffectiveDate} today={today} />
            </FormCard>

            <JumaFormSection
              // A new form whenever another entry is opened.
              key={effectiveDate}
              effectiveDate={effectiveDate}
              entry={entry}
              canPublish={admin.can('content.publish')}
              onReload={resource.reload}
            />
          </>
        );
      }}
    </ResourceGate>
  );
}

function JumaList({
  list,
  selected,
  onSelect,
}: {
  list: AdminJumaListDto;
  selected: LocalDate;
  onSelect: (date: LocalDate) => void;
}) {
  if (list.items.length === 0) {
    return (
      <FormCard>
        <AppText variant="subhead" color="textSecondary">
          No Juma timing has been entered yet. Worshippers see “Juma timing not published” on Fridays
          until one is published.
        </AppText>
      </FormCard>
    );
  }

  return (
    <ListGroup title="Juma entries" footer="Tap an entry to edit it.">
      {list.items.map((item) => {
        const labels = [
          item.effective_date === list.in_force_effective_date ? 'In force' : null,
          item.published.length > 0 ? 'Published' : null,
          item.has_unpublished_changes ? 'Unpublished draft' : null,
        ].filter(Boolean);
        const shown = item.draft.length > 0 ? item.draft : item.published;
        return (
          <ListRow
            key={item.effective_date}
            title={`From ${formatLongDate(item.effective_date)}`}
            subtitle={`${describeSlots(shown)}\n${labels.join(' · ')}`}
            accessory={item.effective_date === selected ? 'selected' : 'none'}
            onPress={() => onSelect(item.effective_date)}
          />
        );
      })}
    </ListGroup>
  );
}

function JumaFormSection({
  effectiveDate,
  entry,
  canPublish,
  onReload,
}: {
  effectiveDate: LocalDate;
  entry: AdminJumaEntryDto | null;
  canPublish: boolean;
  onReload: () => void;
}) {
  const action = useAdminAction();
  const [form, setForm] = useState<JumaForm>(() =>
    buildJumaForm(entry ? (entry.draft.length > 0 ? entry.draft : entry.published) : []),
  );
  const [notify, setNotify] = useState(false);

  const setSlot = (slot: 'first' | 'second', change: Partial<JumaSlotForm>) =>
    setForm((current) => ({ ...current, [slot]: { ...current[slot], ...change } }));

  const save = async () => {
    const result = readJumaForm(form);
    if (!result.ok) {
      action.fail(result.message);
      return;
    }
    const saved = await action.run((api) => api.saveJuma(effectiveDate, result.value), {
      notice: 'Draft saved. Worshippers still see the published Juma timing.',
    });
    if (saved) {
      onReload();
    }
  };

  const publish = async () => {
    const confirmed = await confirmAction({
      title: 'Publish this Juma timing?',
      message: `It will apply to every Friday from ${formatLongDate(effectiveDate)} until a later entry takes over.`,
      confirmLabel: 'Publish',
    });
    if (!confirmed) {
      return;
    }
    const result = await action.run((api) => api.publishJuma(effectiveDate, notify), {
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

  const remove = async () => {
    const confirmed = await confirmAction({
      title: 'Delete this Juma entry?',
      message: `The entry starting ${formatLongDate(effectiveDate)} will be removed, including its published timing. Fridays it covered fall back to the previous entry, if there is one.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    const deleted = await action.run(
      async (api) => {
        await api.deleteJuma(effectiveDate);
        return true;
      },
      { published: true, notice: 'Entry deleted.' },
    );
    if (deleted) {
      setForm(buildJumaForm([]));
      onReload();
    }
  };

  return (
    <>
      <FormCard title="Juma 1">
        <View style={styles.times}>
          <TimeField
            label="Azaan"
            value={form.first.azaan}
            onChangeText={(azaan) => setSlot('first', { azaan })}
            defaultMeridiem="PM"
          />
          <TimeField
            label="Jama'at (required)"
            value={form.first.jamaat}
            onChangeText={(jamaat) => setSlot('first', { jamaat })}
            defaultMeridiem="PM"
          />
        </View>
      </FormCard>
      <FormCard title="Juma 2 (optional)">
        <View style={styles.times}>
          <TimeField
            label="Azaan"
            value={form.second.azaan}
            onChangeText={(azaan) => setSlot('second', { azaan })}
            defaultMeridiem="PM"
          />
          <TimeField
            label="Jama'at"
            value={form.second.jamaat}
            onChangeText={(jamaat) => setSlot('second', { jamaat })}
            defaultMeridiem="PM"
          />
        </View>
        <AppText variant="footnote" color="textSecondary">
          Leave both empty if the masjid holds one Juma.
        </AppText>
      </FormCard>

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
            label="Publish this entry"
            variant="secondary"
            onPress={() => void publish()}
            disabled={action.busy || !entry?.has_unpublished_changes}
          />
          {entry?.has_unpublished_changes ? null : (
            <AppText variant="footnote" color="textSecondary">
              Save a draft first. Publishing sends only saved drafts.
            </AppText>
          )}
          {entry ? (
            <AppButton label="Delete this entry" variant="destructive" onPress={() => void remove()} disabled={action.busy} />
          ) : null}
        </FormCard>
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

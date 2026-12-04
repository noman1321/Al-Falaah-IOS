import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { ChoiceChips } from '@/components/choice-chips';
import { TextField } from '@/components/form';
import { ListGroup, ListRow } from '@/components/list';
import { SegmentedControl } from '@/components/segmented-control';
import type { AdminEventDto, EventInput } from '@/data/admin/admin-dto';
import { readInteger, textOrNull } from '@/domain/admin/forms';
import { EVENT_CATEGORY_LABELS, type EventCategory } from '@/domain/calendar/day-marks';
import { formatHijriDate, HIJRI_MONTH_OPTIONS } from '@/domain/hijri/months';
import { formatLongDate, getLocalDate, type LocalDate } from '@/domain/time/zoned';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, DateField, FormCard, ResourceGate, StatusPill, type AdminScreenContext } from './admin-ui';
import { useAdminAction, useAdminResource } from './use-admin';

type DateKind = 'gregorian' | 'hijri';

const DATE_KIND_OPTIONS = [
  { value: 'gregorian', label: 'One date' },
  { value: 'hijri', label: 'Every Hijri year' },
] as const;

const CATEGORY_OPTIONS = [
  { value: 'islamic', label: EVENT_CATEGORY_LABELS.islamic },
  { value: 'masjid', label: EVENT_CATEGORY_LABELS.masjid },
] as const;

export function EventsScreen() {
  return <AdminScreen capability="content.edit">{(admin) => <EventsManager admin={admin} />}</AdminScreen>;
}

function describeEventDate(event: AdminEventDto): string {
  if (event.gregorian_date) {
    return formatLongDate(event.gregorian_date);
  }
  if (event.hijri_month && event.hijri_day) {
    return `${formatHijriDate(event.hijri_day, event.hijri_month)}, every year`;
  }
  return 'No date';
}

function EventsManager({ admin }: { admin: AdminScreenContext }) {
  const resource = useAdminResource('events', (api) => api.listEvents());
  // `null`: the list. `'new'` or an event: the editor.
  const [editing, setEditing] = useState<AdminEventDto | 'new' | null>(null);

  if (editing) {
    return (
      <EventEditor
        key={editing === 'new' ? 'new' : editing.id}
        event={editing === 'new' ? null : editing}
        canPublish={admin.can('content.publish')}
        onDone={() => {
          setEditing(null);
          resource.reload();
        }}
        onSaved={(event) => {
          setEditing(event);
          resource.reload();
        }}
      />
    );
  }

  return (
    <>
      <AppButton label="Add an event" onPress={() => setEditing('new')} />
      <ResourceGate resource={resource}>
        {(list) =>
          list.items.length === 0 ? (
            <FormCard>
              <AppText variant="subhead" color="textSecondary">
                No events yet. Events appear on the Home screen and the calendar once published.
              </AppText>
            </FormCard>
          ) : (
            <ListGroup title="Events" footer="Only published events are shown to worshippers.">
              {list.items.map((event) => (
                <ListRow
                  key={event.id}
                  title={event.title}
                  subtitle={`${describeEventDate(event)}\n${EVENT_CATEGORY_LABELS[event.category] ?? EVENT_CATEGORY_LABELS.islamic} · ${event.is_published ? 'Published' : 'Draft'}`}
                  accessory="link"
                  onPress={() => setEditing(event)}
                />
              ))}
            </ListGroup>
          )
        }
      </ResourceGate>
    </>
  );
}

function EventEditor({
  event,
  canPublish,
  onDone,
  onSaved,
}: {
  event: AdminEventDto | null;
  canPublish: boolean;
  onDone: () => void;
  onSaved: (event: AdminEventDto) => void;
}) {
  const today = getLocalDate(new Date());
  const action = useAdminAction();
  const [title, setTitle] = useState(event?.title ?? '');
  const [category, setCategory] = useState<EventCategory>(event?.category === 'masjid' ? 'masjid' : 'islamic');
  const [description, setDescription] = useState(event?.description ?? '');
  const [recommendedActs, setRecommendedActs] = useState(event?.recommended_acts ?? '');
  const [kind, setKind] = useState<DateKind>(event && !event.gregorian_date ? 'hijri' : 'gregorian');
  const [date, setDate] = useState<LocalDate | null>(event?.gregorian_date ?? null);
  const [hijriMonth, setHijriMonth] = useState<number | null>(event?.hijri_month ?? null);
  const [hijriDay, setHijriDay] = useState(event?.hijri_day ? String(event.hijri_day) : '');

  const readForm = (): EventInput | null => {
    if (!title.trim()) {
      action.fail('Enter a title.');
      return null;
    }
    const base = {
      title: title.trim(),
      category,
      description: textOrNull(description),
      recommended_acts: textOrNull(recommendedActs),
    };
    if (kind === 'gregorian') {
      if (!date) {
        action.fail('Choose the date of the event.');
        return null;
      }
      return { ...base, gregorian_date: date, hijri_month: null, hijri_day: null };
    }
    const day = readInteger(hijriDay, 1, 30);
    if (!hijriMonth || day === null) {
      action.fail('Choose the Islamic month and enter a day from 1 to 30.');
      return null;
    }
    return { ...base, gregorian_date: null, hijri_month: hijriMonth, hijri_day: day };
  };

  const save = async () => {
    const input = readForm();
    if (!input) {
      return;
    }
    const saved = await action.run((api) => (event ? api.updateEvent(event.id, input) : api.createEvent(input)), {
      published: event?.is_published ?? false,
      notice: event?.is_published ? 'Saved. Worshippers see the change.' : 'Saved as a draft.',
    });
    if (saved) {
      onSaved(saved);
    }
  };

  const setPublished = async (published: boolean) => {
    if (!event) {
      return;
    }
    const confirmed = await confirmAction(
      published
        ? {
            title: 'Publish this event?',
            message: 'It will appear on the Home screen and the calendar. Save your edits first: publishing uses the last saved version.',
            confirmLabel: 'Publish',
          }
        : {
            title: 'Hide this event?',
            message: 'Worshippers will no longer see it. You can publish it again later.',
            confirmLabel: 'Hide',
          },
    );
    if (!confirmed) {
      return;
    }
    const saved = await action.run(
      (api) => (published ? api.publishEvent(event.id) : api.unpublishEvent(event.id)),
      { published: true, notice: published ? 'Published.' : 'Hidden from worshippers.' },
    );
    if (saved) {
      onSaved(saved);
    }
  };

  const remove = async () => {
    if (!event) {
      return;
    }
    const confirmed = await confirmAction({
      title: 'Delete this event?',
      message: 'It is removed from the app. The change history keeps a record of it.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    const removed = await action.run(
      async (api) => {
        await api.deleteEvent(event.id);
        return true;
      },
      { published: true },
    );
    if (removed) {
      onDone();
    }
  };

  return (
    <>
      <AppButton label="Back to all events" variant="secondary" onPress={onDone} />
      {event ? (
        <StatusPill label={event.is_published ? 'Published' : 'Draft'} tone={event.is_published ? 'published' : 'draft'} />
      ) : null}

      <FormCard title={event ? 'Edit event' : 'New event'}>
        <TextField label="Title" value={title} onChangeText={setTitle} maxLength={200} autoCapitalize="sentences" />
        <SegmentedControl options={CATEGORY_OPTIONS} value={category} onChange={setCategory} accessibilityLabel="Kind of event" />
        <AppText variant="footnote" color="textSecondary">
          {category === 'islamic'
            ? 'A date in the Islamic calendar. Shown in purple on the calendar.'
            : 'Something this masjid is holding, such as a lecture. Shown in blue on the calendar.'}
        </AppText>
        <SegmentedControl options={DATE_KIND_OPTIONS} value={kind} onChange={setKind} accessibilityLabel="When the event happens" />
        {kind === 'gregorian' ? (
          <DateField label="Date" value={date} onChange={setDate} today={today} />
        ) : (
          <>
            <ChoiceChips label="Islamic month" options={HIJRI_MONTH_OPTIONS} value={hijriMonth} onChange={setHijriMonth} />
            <TextField
              label="Islamic day"
              value={hijriDay}
              onChangeText={setHijriDay}
              keyboardType="number-pad"
              maxLength={2}
              helper="The event repeats on this Islamic date every year and follows the committee's date corrections."
            />
          </>
        )}
        <TextField
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          maxLength={5000}
          multiline
        />
        <TextField
          label="Recommended acts (optional)"
          value={recommendedActs}
          onChangeText={setRecommendedActs}
          maxLength={5000}
          multiline
          helper="Write one act per line; each line is shown with a tick. Have religious wording approved by the committee before publishing."
        />
      </FormCard>

      <ActionFeedback action={action} />

      <AppButton label={event ? 'Save changes' : 'Save as draft'} onPress={() => void save()} loading={action.busy} />
      {event && canPublish ? (
        <AppButton
          label={event.is_published ? 'Hide from worshippers' : 'Publish'}
          variant="secondary"
          onPress={() => void setPublished(!event.is_published)}
          disabled={action.busy}
        />
      ) : null}
      {event && !canPublish ? (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          Your role can prepare drafts. An admin or the owner publishes them, and edits published events.
        </AppText>
      ) : null}
      {event ? (
        <AppButton label="Delete event" variant="destructive" onPress={() => void remove()} disabled={action.busy} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingHorizontal: Spacing.lg,
  },
});

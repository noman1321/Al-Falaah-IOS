import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { SwitchRow, TextField } from '@/components/form';
import { ListGroup, ListRow } from '@/components/list';
import type { AdminAnnouncementDto, AnnouncementInput } from '@/data/admin/admin-dto';
import { textOrNull } from '@/domain/admin/forms';
import {
  formatLongDate,
  formatShortDate,
  getLocalDate,
  zonedDateTimeToInstant,
  type LocalDate,
} from '@/domain/time/zoned';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, DateField, FormCard, ResourceGate, StatusPill, type AdminScreenContext } from './admin-ui';
import { useAdminAction, useAdminResource } from './use-admin';

const PAGE_SIZE = 50;

/** A masjid wall-clock moment as a UTC ISO timestamp, or null if it cannot be resolved. */
function masjidMoment(date: LocalDate, time: string): string | null {
  return zonedDateTimeToInstant(date, time)?.toISOString() ?? null;
}

function toMasjidDate(iso: string | null): LocalDate | null {
  if (!iso) {
    return null;
  }
  const instant = new Date(iso);
  return Number.isNaN(instant.getTime()) ? null : getLocalDate(instant);
}

export function AnnouncementsAdminScreen() {
  return <AdminScreen capability="content.edit">{(admin) => <AnnouncementsManager admin={admin} />}</AdminScreen>;
}

function describeStatus(item: AdminAnnouncementDto, now: number): string {
  if (!item.is_published) {
    return 'Draft';
  }
  if (item.expires_at && new Date(item.expires_at).getTime() <= now) {
    return 'Expired';
  }
  if (item.publish_at && new Date(item.publish_at).getTime() > now) {
    return 'Scheduled';
  }
  return 'Published';
}

function AnnouncementsManager({ admin }: { admin: AdminScreenContext }) {
  const resource = useAdminResource('announcements', (api) => api.listAnnouncements(PAGE_SIZE, 0));
  const [editing, setEditing] = useState<AdminAnnouncementDto | 'new' | null>(null);

  if (editing) {
    return (
      <AnnouncementEditor
        key={editing === 'new' ? 'new' : editing.id}
        announcement={editing === 'new' ? null : editing}
        canPublish={admin.can('content.publish')}
        onDone={() => {
          setEditing(null);
          resource.reload();
        }}
        onSaved={(announcement) => {
          setEditing(announcement);
          resource.reload();
        }}
      />
    );
  }

  const now = Date.now();

  return (
    <>
      <AppButton label="Write an announcement" onPress={() => setEditing('new')} />
      <ResourceGate resource={resource}>
        {(list) =>
          list.items.length === 0 ? (
            <FormCard>
              <AppText variant="subhead" color="textSecondary">
                No announcements yet.
              </AppText>
            </FormCard>
          ) : (
            <ListGroup
              title="Announcements"
              footer={
                list.total > list.items.length
                  ? `Showing the latest ${list.items.length} of ${list.total}.`
                  : 'Only published announcements are shown to worshippers.'
              }>
              {list.items.map((item) => (
                <ListRow
                  key={item.id}
                  title={item.title}
                  subtitle={[
                    describeStatus(item, now),
                    item.push_sent_at ? 'Notification sent' : null,
                    `Updated ${formatShortDate(getLocalDate(new Date(item.updated_at)))}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  accessory="link"
                  onPress={() => setEditing(item)}
                />
              ))}
            </ListGroup>
          )
        }
      </ResourceGate>
    </>
  );
}

function AnnouncementEditor({
  announcement,
  canPublish,
  onDone,
  onSaved,
}: {
  announcement: AdminAnnouncementDto | null;
  canPublish: boolean;
  onDone: () => void;
  onSaved: (announcement: AdminAnnouncementDto) => void;
}) {
  const today = getLocalDate(new Date());
  const action = useAdminAction();
  const [title, setTitle] = useState(announcement?.title ?? '');
  const [body, setBody] = useState(announcement?.body ?? '');
  const [category, setCategory] = useState(announcement?.category ?? '');
  const [showFrom, setShowFrom] = useState<LocalDate | null>(toMasjidDate(announcement?.publish_at ?? null));
  const [showUntil, setShowUntil] = useState<LocalDate | null>(toMasjidDate(announcement?.expires_at ?? null));
  const [sendPush, setSendPush] = useState(false);

  const alreadyNotified = Boolean(announcement?.push_sent_at);

  const readForm = (): AnnouncementInput | null => {
    if (!title.trim() || !body.trim()) {
      action.fail('Enter a title and the announcement text.');
      return null;
    }
    if (showFrom && showUntil && showUntil < showFrom) {
      action.fail('The last day shown must be on or after the first day shown.');
      return null;
    }
    return {
      title: title.trim(),
      body: body.trim(),
      category: textOrNull(category),
      // Whole masjid days: from the first moment of one to the last moment of the other.
      publish_at: showFrom ? masjidMoment(showFrom, '00:00:00') : null,
      expires_at: showUntil ? masjidMoment(showUntil, '23:59:59') : null,
    };
  };

  const save = async () => {
    const input = readForm();
    if (!input) {
      return;
    }
    const saved = await action.run(
      (api) => (announcement ? api.updateAnnouncement(announcement.id, input) : api.createAnnouncement(input)),
      {
        published: announcement?.is_published ?? false,
        notice: announcement?.is_published ? 'Saved. Worshippers see the change.' : 'Saved as a draft.',
      },
    );
    if (saved) {
      onSaved(saved);
    }
  };

  const publish = async () => {
    if (!announcement) {
      return;
    }
    const willNotify = sendPush && !alreadyNotified;
    const confirmed = await confirmAction({
      title: willNotify ? 'Publish and notify?' : 'Publish this announcement?',
      message: `“${announcement.title}” will be shown to worshippers${
        willNotify ? ', and a push notification will be sent to everyone who allows notifications. This cannot be undone' : ''
      }. Save your edits first: publishing uses the last saved version.`,
      confirmLabel: willNotify ? 'Publish and notify' : 'Publish',
    });
    if (!confirmed) {
      return;
    }
    const result = await action.run((api) => api.publishAnnouncement(announcement.id, willNotify), {
      published: true,
      notice: (outcome) =>
        outcome.push_requested
          ? 'Published. The notification is being sent.'
          : outcome.changed
            ? 'Published.'
            : 'Already published. Nothing changed.',
    });
    if (result) {
      setSendPush(false);
      onSaved(result.announcement);
    }
  };

  const unpublish = async () => {
    if (!announcement) {
      return;
    }
    const confirmed = await confirmAction({
      title: 'Hide this announcement?',
      message: 'Worshippers will no longer see it. A notification that was already sent cannot be recalled.',
      confirmLabel: 'Hide',
    });
    if (!confirmed) {
      return;
    }
    const saved = await action.run((api) => api.unpublishAnnouncement(announcement.id), {
      published: true,
      notice: 'Hidden from worshippers.',
    });
    if (saved) {
      onSaved(saved);
    }
  };

  const remove = async () => {
    if (!announcement) {
      return;
    }
    const confirmed = await confirmAction({
      title: 'Delete this announcement?',
      message: 'It is removed from the app. The change history keeps a record of it.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    const removed = await action.run(
      async (api) => {
        await api.deleteAnnouncement(announcement.id);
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
      <AppButton label="Back to all announcements" variant="secondary" onPress={onDone} />
      {announcement ? (
        <StatusPill
          label={describeStatus(announcement, Date.now())}
          tone={announcement.is_published ? 'published' : 'draft'}
        />
      ) : null}

      <FormCard title={announcement ? 'Edit announcement' : 'New announcement'}>
        <TextField label="Title" value={title} onChangeText={setTitle} maxLength={200} autoCapitalize="sentences" />
        <TextField label="Announcement" value={body} onChangeText={setBody} maxLength={5000} multiline />
        <TextField
          label="Category (optional)"
          value={category}
          onChangeText={setCategory}
          maxLength={50}
          helper="For example: Janazah, Programme, Notice."
        />
        <DateField
          label="First day shown (optional)"
          value={showFrom}
          onChange={setShowFrom}
          onClear={() => setShowFrom(null)}
          today={today}
          placeholder="As soon as it is published"
        />
        <DateField
          label="Last day shown (optional)"
          value={showUntil}
          onChange={setShowUntil}
          onClear={() => setShowUntil(null)}
          today={today}
          placeholder="Until it is hidden or deleted"
        />
      </FormCard>

      <ActionFeedback action={action} />

      <AppButton label={announcement ? 'Save changes' : 'Save as draft'} onPress={() => void save()} loading={action.busy} />

      {announcement && canPublish ? (
        <FormCard title="Publish">
          {alreadyNotified ? (
            <AppText variant="footnote" color="textSecondary">
              A notification for this announcement was sent on{' '}
              {formatLongDate(getLocalDate(new Date(announcement.push_sent_at ?? '')))}. It is sent only once.
            </AppText>
          ) : (
            <SwitchRow
              title="Send a push notification"
              subtitle="Sent once, to worshippers who allow notifications and have not chosen Mute."
              value={sendPush}
              onValueChange={setSendPush}
            />
          )}
          {!announcement.is_published || (sendPush && !alreadyNotified) ? (
            <AppButton
              label={sendPush && !alreadyNotified ? 'Publish and notify' : 'Publish'}
              variant="secondary"
              onPress={() => void publish()}
              disabled={action.busy}
            />
          ) : null}
          {announcement.is_published ? (
            <AppButton label="Hide from worshippers" variant="secondary" onPress={() => void unpublish()} disabled={action.busy} />
          ) : null}
        </FormCard>
      ) : null}
      {announcement && !canPublish ? (
        <AppText variant="footnote" color="textSecondary" style={styles.note}>
          Your role can prepare drafts. An admin or the owner publishes them, and edits published
          announcements.
        </AppText>
      ) : null}
      {announcement ? (
        <AppButton label="Delete announcement" variant="destructive" onPress={() => void remove()} disabled={action.busy} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingHorizontal: Spacing.lg,
  },
});

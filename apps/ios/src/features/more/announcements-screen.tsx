import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { StateView } from '@/components/state-view';
import type { Announcement } from '@/data/models';
import { formatInstant, resolveTimeZone } from '@/domain/time/zoned';
import { ContentBanners } from '@/features/shared/content-banners';
import { ContentGate } from '@/features/shared/content-gate';
import { Spacing } from '@/theme/tokens';

/** Announcements the committee has published and that have not expired, newest first. */
export function AnnouncementsScreen() {
  return (
    <ContentGate>
      {(snapshot) => (
        <>
          <ContentBanners />
          {snapshot.announcements.length === 0 ? (
            <Card>
              <StateView
                kind="empty"
                icon="announcement"
                title="No announcements"
                message="Announcements from the masjid committee will appear here."
              />
            </Card>
          ) : (
            snapshot.announcements.map((announcement) => (
              <AnnouncementCard
                key={announcement.id}
                announcement={announcement}
                timeZone={resolveTimeZone(snapshot.config.masjid.timezone)}
              />
            ))
          )}
        </>
      )}
    </ContentGate>
  );
}

function AnnouncementCard({ announcement, timeZone }: { announcement: Announcement; timeZone: string }) {
  const published = formatInstant(announcement.publishAt, timeZone);

  return (
    <Card style={styles.card}>
      <View style={styles.meta}>
        {announcement.category ? (
          <AppText variant="caption" color="accent">
            {announcement.category.toUpperCase()}
          </AppText>
        ) : null}
        {published ? (
          <AppText variant="caption" color="textSecondary">
            {published}
          </AppText>
        ) : null}
      </View>
      <AppText variant="headline" accessibilityRole="header">
        {announcement.title}
      </AppText>
      <AppText variant="body" selectable>
        {announcement.body}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.sm,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
});

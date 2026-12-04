import { useRouter } from 'expo-router';

import { ListGroup, ListRow } from '@/components/list';
import { Screen } from '@/components/screen';
import { StatusBanner } from '@/components/status-banner';
import { useContent } from '@/data/content-context';
import { useAdminSession } from '@/features/admin/admin-session-context';
import { ALERT_MODE_LABELS } from '@/features/settings/preferences';
import { usePreferences } from '@/features/settings/preferences-context';
import { ContentBanners } from '@/features/shared/content-banners';
import { toSafeExternalUrl } from '@/lib/external-url';
import { openExternalUrl } from '@/lib/open-external-url';

/**
 * The More tab. Settings, About App and Admin sign in work even when the
 * masjid's content has never loaded, so this screen does not wait for it.
 */
export function MoreScreen() {
  const router = useRouter();
  const { snapshot, status, isRefreshing, refresh } = useContent();
  const { preferences } = usePreferences();
  const admin = useAdminSession();

  const masjid = snapshot?.config.masjid ?? null;
  const showRamadan = snapshot ? snapshot.config.ramadanEnabled && snapshot.ramadan.isEnabled : false;
  const youtubeUrl = toSafeExternalUrl(masjid?.youtubeUrl);
  const instagramUrl = toSafeExternalUrl(masjid?.instagramUrl);
  const announcementCount = snapshot?.announcements.length ?? 0;

  return (
    <Screen onRefresh={() => void refresh()} refreshing={isRefreshing}>
      <ContentBanners />
      {!snapshot && status === 'error' ? (
        <StatusBanner
          tone="warning"
          icon="offline"
          title="Masjid content is not available"
          message="Pull down to try again. Settings and admin sign in still work."
        />
      ) : null}

      <ListGroup title="Masjid">
        <ListRow
          icon="announcement"
          title="Announcements"
          value={announcementCount > 0 ? String(announcementCount) : undefined}
          accessory="link"
          onPress={() => router.navigate('/more/announcements')}
        />
        {showRamadan ? (
          <ListRow
            icon="moon"
            title="Ramadan schedule"
            subtitle="Sehri and Iftar times"
            accessory="link"
            onPress={() => router.navigate('/more/ramadan')}
          />
        ) : null}
        <ListRow
          icon="masjid"
          title="About the Masjid"
          accessory="link"
          onPress={() => router.navigate('/more/masjid')}
        />
      </ListGroup>

      {youtubeUrl || instagramUrl ? (
        <ListGroup title="Live and social" footer="These open in YouTube, Instagram or Safari.">
          {youtubeUrl ? (
            <ListRow
              icon="video"
              title="YouTube"
              subtitle="Live broadcasts and recordings"
              accessory="external"
              onPress={() => void openExternalUrl(youtubeUrl)}
            />
          ) : null}
          {instagramUrl ? (
            <ListRow
              icon="camera"
              title="Instagram"
              accessory="external"
              onPress={() => void openExternalUrl(instagramUrl)}
            />
          ) : null}
        </ListGroup>
      ) : null}

      <ListGroup title="App">
        <ListRow
          icon="settings"
          title="Settings"
          value={ALERT_MODE_LABELS[preferences.alertMode]}
          accessory="link"
          onPress={() => router.navigate('/more/settings')}
        />
        <ListRow icon="info" title="About App" accessory="link" onPress={() => router.navigate('/more/about')} />
      </ListGroup>

      <ListGroup
        title="Committee"
        footer="For masjid committee members with an admin account. Worshippers do not need to sign in.">
        <ListRow
          icon="lock"
          title={admin.status === 'signed-in' ? 'Admin' : 'Admin sign in'}
          subtitle={admin.status === 'signed-in' && admin.me ? `Signed in as ${admin.me.email}` : undefined}
          accessory="link"
          onPress={() => router.navigate('/more/admin')}
        />
      </ListGroup>
    </Screen>
  );
}

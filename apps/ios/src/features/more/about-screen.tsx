import Constants from 'expo-constants';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { ListGroup, ListRow } from '@/components/list';
import { Screen } from '@/components/screen';
import { useContent } from '@/data/content-context';
import { describeAge } from '@/domain/sync/freshness';
import { formatInstant } from '@/domain/time/zoned';
import { useNow } from '@/hooks/use-now';
import { toAppStoreReviewUrl, toContactLink } from '@/lib/external-url';
import { openExternalUrl } from '@/lib/open-external-url';
import { PRIVACY_POLICY_URL, SUPPORT_URL } from '@/lib/site-links';
import { Spacing } from '@/theme/tokens';

const PRIVACY_POINTS = [
  'Worshippers do not sign in. Your settings stay on this iPhone.',
  'Your location is used only on the Qibla screen, to work out the direction. A rounded copy is kept on this iPhone and it is never sent anywhere.',
  "If you allow notifications, the app registers a random installation code and a push address with the masjid's online service so announcements can reach this iPhone. Choosing Mute turns that off.",
  'The app does not record which prayers you attend or how you use it.',
];

/** What the app is, which version is installed, and who to contact. Works without masjid content. */
export function AboutScreen() {
  const { snapshot, origin, lastSyncedAt, isRefreshing, refresh } = useContent();
  const now = useNow(60_000);

  const version = Constants.expoConfig?.version ?? null;
  const reviewUrl = toAppStoreReviewUrl(process.env.EXPO_PUBLIC_APP_STORE_ID);
  const developerContact = snapshot?.config.appSettings.developerContact?.trim() || null;
  const contactLink = toContactLink(developerContact);
  const masjidName = snapshot?.config.masjid.name ?? null;

  const syncText =
    origin === 'sample'
      ? 'Sample data (development only)'
      : lastSyncedAt
        ? `${formatInstant(lastSyncedAt) ?? ''} (${describeAge(lastSyncedAt, now)})`
        : 'Not yet';

  return (
    <Screen onRefresh={() => void refresh()} refreshing={isRefreshing}>
      <Card style={styles.card}>
        <AppText variant="title" accessibilityRole="header">
          Al-Falaah
        </AppText>
        <AppText variant="body">
          The companion app for {masjidName ?? 'the masjid'}. It shows the Azaan, Jama&apos;at and Qaza times
          that the masjid committee enters and publishes, along with announcements, the Hijri date, Islamic
          events and the Ramadan schedule.
        </AppText>
        <AppText variant="subhead" color="textSecondary">
          Every timing in this app comes from the committee. The app does not calculate prayer times.
        </AppText>
      </Card>

      <ListGroup title="This app">
        <ListRow title="Version" value={version ?? 'Unknown'} />
        <ListRow title="Last updated from the masjid" subtitle={syncText} />
        {reviewUrl ? (
          <ListRow
            title="Rate on the App Store"
            accessory="external"
            onPress={() => void openExternalUrl(reviewUrl)}
          />
        ) : null}
      </ListGroup>

      {developerContact ? (
        <ListGroup title="Developer contact" footer="For problems with the app itself. For timings, contact the masjid.">
          {contactLink ? (
            <ListRow
              title={contactLink.kind === 'email' ? 'Email' : contactLink.kind === 'phone' ? 'Phone' : 'Website'}
              subtitle={developerContact}
              accessory="external"
              onPress={() => void openExternalUrl(contactLink.url)}
            />
          ) : (
            <ListRow title={developerContact} />
          )}
        </ListGroup>
      ) : null}

      <Card style={styles.card}>
        <AppText variant="headline" accessibilityRole="header">
          Your privacy
        </AppText>
        {PRIVACY_POINTS.map((point) => (
          <View key={point} style={styles.bullet}>
            <AppText variant="subhead" color="textSecondary">
              •
            </AppText>
            <AppText variant="subhead" color="textSecondary" style={styles.bulletText}>
              {point}
            </AppText>
          </View>
        ))}
      </Card>

      <ListGroup footer="These pages open in Safari.">
        <ListRow
          title="Privacy policy"
          accessory="external"
          onPress={() => void openExternalUrl(PRIVACY_POLICY_URL)}
        />
        <ListRow title="Help and support" accessory="external" onPress={() => void openExternalUrl(SUPPORT_URL)} />
      </ListGroup>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.sm,
  },
  bullet: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  bulletText: {
    flex: 1,
  },
});

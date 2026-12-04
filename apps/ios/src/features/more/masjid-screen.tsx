import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { ListGroup, ListRow } from '@/components/list';
import { StateView } from '@/components/state-view';
import type { MasjidProfile } from '@/data/models';
import { ContentBanners } from '@/features/shared/content-banners';
import { ContentGate } from '@/features/shared/content-gate';
import { toMailUrl, toMapsUrl, toPhoneLinks, toSafeExternalUrl } from '@/lib/external-url';
import { openExternalUrl } from '@/lib/open-external-url';
import { Spacing } from '@/theme/tokens';

/** Details the committee has entered about the masjid. Nothing is shown that they have not entered. */
export function MasjidScreen() {
  return <ContentGate>{(snapshot) => <MasjidContent masjid={snapshot.config.masjid} />}</ContentGate>;
}

function MasjidContent({ masjid }: { masjid: MasjidProfile }) {
  const address = masjid.address?.trim() || null;
  const history = masjid.historyText?.trim() || null;
  const mapsUrl = toMapsUrl(address, masjid.latitude, masjid.longitude);
  const phoneLinks = toPhoneLinks(masjid.phone);
  const mailUrl = toMailUrl(masjid.email);
  const websiteUrl = toSafeExternalUrl(masjid.websiteUrl);
  const youtubeUrl = toSafeExternalUrl(masjid.youtubeUrl);
  const instagramUrl = toSafeExternalUrl(masjid.instagramUrl);

  const hasVisit = address !== null || mapsUrl !== null;
  const hasContact = phoneLinks.length > 0 || mailUrl !== null;
  const hasOnline = websiteUrl !== null || youtubeUrl !== null || instagramUrl !== null;
  const isEmpty = !history && !hasVisit && !hasContact && !hasOnline;

  return (
    <>
      <ContentBanners />
      <AppText variant="title" accessibilityRole="header" style={styles.heading}>
        {masjid.name}
      </AppText>

      {isEmpty ? (
        <Card>
          <StateView
            kind="empty"
            icon="masjid"
            title="No details yet"
            message="The masjid committee has not added its history or contact details."
          />
        </Card>
      ) : null}

      {history ? (
        <Card style={styles.card}>
          <AppText variant="headline" accessibilityRole="header">
            History
          </AppText>
          <AppText variant="body" selectable>
            {history}
          </AppText>
        </Card>
      ) : null}

      {hasVisit ? (
        <ListGroup title="Visit">
          {address ? <ListRow icon="location" title="Address" subtitle={address} /> : null}
          {mapsUrl ? (
            <ListRow
              icon="external"
              title="Directions"
              subtitle="Opens Apple Maps"
              accessory="external"
              onPress={() => void openExternalUrl(mapsUrl)}
            />
          ) : null}
        </ListGroup>
      ) : null}

      {hasContact ? (
        <ListGroup title="Contact">
          {phoneLinks.map((link) => (
            <ListRow
              key={link.url}
              title="Phone"
              subtitle={link.label}
              accessory="external"
              accessibilityHint="Calls the masjid"
              onPress={() => void openExternalUrl(link.url)}
            />
          ))}
          {mailUrl ? (
            <ListRow
              title="Email"
              subtitle={masjid.email?.trim()}
              accessory="external"
              accessibilityHint="Opens Mail"
              onPress={() => void openExternalUrl(mailUrl)}
            />
          ) : null}
        </ListGroup>
      ) : null}

      {hasOnline ? (
        <ListGroup title="Online">
          {websiteUrl ? (
            <ListRow title="Website" accessory="external" onPress={() => void openExternalUrl(websiteUrl)} />
          ) : null}
          {youtubeUrl ? (
            <ListRow
              icon="video"
              title="YouTube"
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
    </>
  );
}

const styles = StyleSheet.create({
  heading: {
    paddingHorizontal: Spacing.xs,
  },
  card: {
    gap: Spacing.sm,
  },
});

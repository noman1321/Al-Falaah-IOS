import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Linking, StyleSheet } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { StateView } from '@/components/state-view';
import { StatusBanner } from '@/components/status-banner';
import { useContent } from '@/data/content-context';
import {
  KAABA,
  describeTurn,
  formatBearing,
  getCompassPoint,
  getDistanceKm,
  getQiblaBearing,
  isAligned,
  isValidCoordinates,
  type Coordinates,
} from '@/domain/qibla/bearing';
import { formatInstant } from '@/domain/time/zoned';
import { Spacing } from '@/theme/tokens';

import { CompassDial } from './compass-dial';
import { useCompass, useQiblaLocation, useReduceMotion, type CompassState } from './use-qibla';

type Source = 'current' | 'saved' | 'masjid';

const SOURCE_TEXT: Record<Source, string> = {
  current: 'Worked out from where you are now.',
  saved: 'Worked out from the location saved on this iPhone.',
  masjid: "Worked out from the masjid's location. It is correct only at or near the masjid.",
};

export function QiblaScreen() {
  const location = useQiblaLocation();
  const { snapshot } = useContent();
  const [useMasjid, setUseMasjid] = useState(false);
  const compass = useCompass(location.permission);

  const masjidCoordinates: Coordinates | null =
    snapshot && snapshot.config.masjid.latitude !== null && snapshot.config.masjid.longitude !== null
      ? { latitude: snapshot.config.masjid.latitude, longitude: snapshot.config.masjid.longitude }
      : null;
  const masjid = isValidCoordinates(masjidCoordinates) ? masjidCoordinates : null;

  const source: Source | null = location.current
    ? 'current'
    : location.saved
      ? 'saved'
      : useMasjid && masjid
        ? 'masjid'
        : null;
  const coordinates =
    source === 'current' ? location.current : source === 'saved' ? location.saved : source === 'masjid' ? masjid : null;
  const bearing = getQiblaBearing(coordinates);

  if (!location.ready) {
    return (
      <Screen>
        <Card>
          <StateView kind="loading" title="Getting the compass ready" />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      {source !== null && coordinates && bearing !== null ? (
        <Direction
          bearing={bearing}
          distanceKm={getDistanceKm(coordinates, KAABA)}
          source={source}
          savedAt={source === 'saved' ? (location.saved?.savedAt ?? null) : null}
          compass={compass}
        />
      ) : source !== null ? (
        <Card>
          <StateView
            kind="empty"
            icon="info"
            title="No direction from here"
            message="The Qibla direction cannot be worked out from this location."
          />
        </Card>
      ) : null}

      <LocationCard
        permission={location.permission}
        source={source}
        locating={location.locating}
        locateFailed={location.locateFailed}
        hasMasjid={masjid !== null}
        onAllow={() => void location.allowAndLocate()}
        onLocate={() => void location.locate()}
        onUseMasjid={() => setUseMasjid(true)}
      />

      <AppText variant="footnote" color="textSecondary" style={styles.note}>
        Magnets, phone cases with metal, cars and electronics can throw the compass off. If the direction looks
        wrong, move away from them and calibrate. Inside the masjid, follow the direction of the prayer hall.
      </AppText>
    </Screen>
  );
}

interface DirectionProps {
  bearing: number;
  distanceKm: number;
  source: Source;
  savedAt: string | null;
  compass: CompassState;
}

function Direction({ bearing, distanceKm, source, savedAt, compass }: DirectionProps) {
  const reduceMotion = useReduceMotion();
  const heading = compass.status === 'active' ? compass.heading : null;
  const aligned = heading !== null && isAligned(heading.degrees, bearing);
  const point = getCompassPoint(bearing);
  const bearingText = formatBearing(bearing);
  const turnText = heading ? describeTurn(heading.degrees, bearing) : null;

  // One tap and one spoken confirmation each time the iPhone comes to face the Qibla.
  useEffect(() => {
    if (!aligned) {
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    AccessibilityInfo.announceForAccessibility('You are facing the Qibla');
  }, [aligned]);

  const savedText = savedAt ? formatInstant(savedAt) : null;

  return (
    <>
      <Card style={styles.center}>
        <AppText variant="caption" color="textSecondary">
          QIBLA
        </AppText>
        <AppText variant="largeTitle" accessibilityLabel={`Qibla is ${Math.round(bearing)} degrees, ${point.long}`}>
          {bearingText}
        </AppText>
        <AppText variant="footnote" color="textSecondary" style={styles.centerText}>
          Degrees clockwise from true north. About {Math.round(distanceKm / 10) * 10} km to Makkah.
        </AppText>

        {heading ? (
          <>
            <CompassDial
              bearing={bearing}
              heading={reduceMotion ? null : heading.degrees}
              aligned={aligned}
              accessibilityLabel={`Compass. Qibla is at ${Math.round(bearing)} degrees, ${point.long}. ${turnText ?? ''}`}
            />
            <AppText variant="title" color={aligned ? 'accent' : 'text'} style={styles.centerText}>
              {turnText}
            </AppText>
            <AppText variant="footnote" color="textSecondary" style={styles.centerText}>
              {reduceMotion
                ? `Reduce Motion is on, so the dial stays still with north at the top. You are facing ${formatBearing(heading.degrees)}.`
                : 'Hold the iPhone flat. You are facing the Qibla when the gold marker is under the pointer.'}
            </AppText>
          </>
        ) : compass.status === 'starting' ? (
          <StateView kind="loading" title="Starting the compass" />
        ) : (
          <>
            <CompassDial
              bearing={bearing}
              heading={null}
              aligned={false}
              accessibilityLabel={`Fixed diagram with north at the top. Qibla is at ${Math.round(bearing)} degrees, ${point.long}.`}
            />
            <AppText variant="subhead" color="textSecondary" style={styles.centerText}>
              The compass is not available on this device, so the dial cannot turn. Use another compass and
              face {bearingText}.
            </AppText>
          </>
        )}
      </Card>

      {heading && heading.accuracy < 2 ? (
        <StatusBanner
          tone="warning"
          icon="warning"
          title="Compass needs calibrating"
          message="Move the iPhone in a figure of eight a few times, away from metal and magnets, until this message goes away."
        />
      ) : null}
      {heading && heading.reference === 'magnetic' ? (
        <StatusBanner
          tone="info"
          icon="info"
          title="Using magnetic north"
          message="Without location access iOS cannot correct for true north, so the dial may be off by a degree or two."
        />
      ) : null}

      <AppText variant="footnote" color="textSecondary" style={styles.note}>
        {SOURCE_TEXT[source]}
        {savedText ? ` Saved ${savedText}.` : ''}
      </AppText>
    </>
  );
}

interface LocationCardProps {
  permission: 'granted' | 'denied' | 'undetermined' | 'unsupported';
  source: Source | null;
  locating: boolean;
  locateFailed: boolean;
  hasMasjid: boolean;
  onAllow: () => void;
  onLocate: () => void;
  onUseMasjid: () => void;
}

function LocationCard({
  permission,
  source,
  locating,
  locateFailed,
  hasMasjid,
  onAllow,
  onLocate,
  onUseMasjid,
}: LocationCardProps) {
  const masjidButton =
    hasMasjid && source === null ? (
      <AppButton label="Use the masjid's location" variant="secondary" onPress={onUseMasjid} />
    ) : null;

  if (permission === 'granted') {
    return (
      <Card style={styles.stack}>
        {locateFailed ? (
          <AppText variant="subhead" color="textSecondary">
            {source === 'saved'
              ? 'Your location could not be read just now, so the saved location is being used.'
              : 'Your location could not be read. Check that Location Services are on and try again.'}
          </AppText>
        ) : null}
        <AppButton
          label={source === 'current' ? 'Update my location' : 'Use my location'}
          variant="secondary"
          loading={locating}
          onPress={onLocate}
        />
        {masjidButton}
      </Card>
    );
  }

  if (permission === 'undetermined') {
    return (
      <Card style={styles.stack}>
        <AppText variant="headline">
          {source === null ? 'Find the Qibla from where you are' : 'Use your own location'}
        </AppText>
        <AppText variant="subhead" color="textSecondary">
          The direction of the Kaaba depends on where you are standing. Al-Falaah reads your location once,
          only while this screen is open. A rounded copy is kept on this iPhone so the direction still works
          offline. It is never sent to the masjid or anyone else. iOS will ask for your permission next.
        </AppText>
        <AppButton label="Continue" loading={locating} onPress={onAllow} />
        {masjidButton}
      </Card>
    );
  }

  if (permission === 'denied') {
    return (
      <Card style={styles.stack}>
        <AppText variant="headline">Location is off for Al-Falaah</AppText>
        <AppText variant="subhead" color="textSecondary">
          {source === 'saved'
            ? 'The direction above uses the location saved earlier. To update it, allow location in iPhone Settings.'
            : 'To find the Qibla from where you are, allow location While Using the App in iPhone Settings.'}
        </AppText>
        <AppButton
          label="Open iPhone Settings"
          variant="secondary"
          onPress={() => void Linking.openSettings().catch(() => undefined)}
        />
        {masjidButton}
      </Card>
    );
  }

  return (
    <Card style={styles.stack}>
      <AppText variant="headline">Location is not available</AppText>
      <AppText variant="subhead" color="textSecondary">
        This device cannot provide a location.
        {hasMasjid ? '' : " The masjid's location has not been set either, so no direction can be shown."}
      </AppText>
      {masjidButton}
    </Card>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    gap: Spacing.sm,
  },
  centerText: {
    textAlign: 'center',
  },
  stack: {
    gap: Spacing.md,
  },
  note: {
    paddingHorizontal: Spacing.lg,
  },
});

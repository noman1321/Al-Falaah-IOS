import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { SwitchRow, TextField } from '@/components/form';
import { StateView } from '@/components/state-view';
import { useContent } from '@/data/content-context';
import type { AppSettings, MasjidProfile, PublicConfig } from '@/data/models';
import { readDecimal, textOrNull } from '@/domain/admin/forms';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, FormCard } from './admin-ui';
import { useAdminAction } from './use-admin';

/**
 * The masjid profile and app settings are public content, so the forms start
 * from what the app has already loaded. Saving refreshes that content.
 */
function WithConfig({ children }: { children: (config: PublicConfig) => ReactNode }) {
  const { snapshot, origin, status, refresh } = useContent();

  if (!snapshot || origin === 'sample') {
    return (
      <Card>
        <StateView
          kind={status === 'loading' ? 'loading' : 'error'}
          title={status === 'loading' ? 'Loading current details' : 'Current details could not be loaded'}
          message={status === 'loading' ? undefined : 'Connect to the internet and try again before editing.'}
          actionLabel={status === 'loading' ? undefined : 'Try again'}
          onAction={() => void refresh()}
        />
      </Card>
    );
  }
  return <>{children(snapshot.config)}</>;
}

// ---------------------------------------------------------------- masjid

export function MasjidAdminScreen() {
  return (
    <AdminScreen capability="settings.manage">
      {() => <WithConfig>{(config) => <MasjidForm key={config.masjid.id} masjid={config.masjid} />}</WithConfig>}
    </AdminScreen>
  );
}

function MasjidForm({ masjid }: { masjid: MasjidProfile }) {
  const action = useAdminAction();
  const [name, setName] = useState(masjid.name);
  const [address, setAddress] = useState(masjid.address ?? '');
  const [latitude, setLatitude] = useState(masjid.latitude === null ? '' : String(masjid.latitude));
  const [longitude, setLongitude] = useState(masjid.longitude === null ? '' : String(masjid.longitude));
  const [history, setHistory] = useState(masjid.historyText ?? '');
  const [phone, setPhone] = useState(masjid.phone ?? '');
  const [email, setEmail] = useState(masjid.email ?? '');
  const [website, setWebsite] = useState(masjid.websiteUrl ?? '');
  const [youtube, setYoutube] = useState(masjid.youtubeUrl ?? '');
  const [instagram, setInstagram] = useState(masjid.instagramUrl ?? '');

  const save = async () => {
    if (!name.trim()) {
      action.fail('Enter the masjid name.');
      return;
    }
    const hasCoordinates = latitude.trim() !== '' || longitude.trim() !== '';
    const lat = hasCoordinates ? readDecimal(latitude, -90, 90) : null;
    const lng = hasCoordinates ? readDecimal(longitude, -180, 180) : null;
    if (hasCoordinates && (lat === null || lng === null)) {
      action.fail('Enter both latitude and longitude as decimal numbers, for example 19.0760 and 72.8777, or leave both empty.');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Save masjid details?',
      message: 'These details are shown to every worshipper straight away.',
      confirmLabel: 'Save',
    });
    if (!confirmed) {
      return;
    }
    await action.run(
      (api) =>
        api.updateMasjid({
          name: name.trim(),
          address: textOrNull(address),
          latitude: lat,
          longitude: lng,
          history_text: textOrNull(history),
          phone: textOrNull(phone),
          email: textOrNull(email),
          website_url: textOrNull(website),
          youtube_url: textOrNull(youtube),
          instagram_url: textOrNull(instagram),
        }),
      { published: true, notice: 'Masjid details saved.' },
    );
  };

  return (
    <>
      <FormCard title="Masjid">
        <TextField label="Name" value={name} onChangeText={setName} maxLength={200} autoCapitalize="words" />
        <TextField label="Address" value={address} onChangeText={setAddress} maxLength={1000} multiline />
        <View style={styles.row}>
          <View style={styles.cell}>
            <TextField label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" />
          </View>
          <View style={styles.cell}>
            <TextField label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" />
          </View>
        </View>
        <AppText variant="footnote" color="textSecondary">
          The location is used only for the “Directions” link. Qibla direction is worked out from each
          worshipper's own location.
        </AppText>
      </FormCard>

      <FormCard title="Contact">
        <TextField
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="numbers-and-punctuation"
          maxLength={50}
          helper="For two numbers, put a slash between them."
        />
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          maxLength={254}
        />
      </FormCard>

      <FormCard title="Links">
        <TextField
          label="Website"
          value={website}
          onChangeText={setWebsite}
          keyboardType="url"
          autoCapitalize="none"
          placeholder="https://"
          maxLength={500}
        />
        <TextField
          label="YouTube (live stream or channel)"
          value={youtube}
          onChangeText={setYoutube}
          keyboardType="url"
          autoCapitalize="none"
          placeholder="https://"
          maxLength={500}
        />
        <TextField
          label="Instagram"
          value={instagram}
          onChangeText={setInstagram}
          keyboardType="url"
          autoCapitalize="none"
          placeholder="https://"
          maxLength={500}
          helper="Links must start with https://"
        />
      </FormCard>

      <FormCard title="About the masjid">
        <TextField label="History" value={history} onChangeText={setHistory} maxLength={20000} multiline />
      </FormCard>

      <ActionFeedback action={action} />
      <AppButton label="Save masjid details" onPress={() => void save()} loading={action.busy} />
    </>
  );
}

// ---------------------------------------------------------------- app settings

export function AppSettingsAdminScreen() {
  return (
    <AdminScreen capability="settings.manage">
      {() => <WithConfig>{(config) => <AppSettingsForm settings={config.appSettings} />}</WithConfig>}
    </AdminScreen>
  );
}

const VERSION_PATTERN = /^\d+(\.\d+){0,3}$/;

function AppSettingsForm({ settings }: { settings: AppSettings }) {
  const action = useAdminAction();
  const [bannerEnabled, setBannerEnabled] = useState(settings.updateBanner.enabled);
  const [bannerTitle, setBannerTitle] = useState(settings.updateBanner.title ?? '');
  const [bannerBody, setBannerBody] = useState(settings.updateBanner.body ?? '');
  const [bannerUrl, setBannerUrl] = useState(settings.updateBanner.url ?? '');
  const [latest, setLatest] = useState(settings.latestAppVersion ?? '');
  const [minimum, setMinimum] = useState(settings.minimumSupportedAppVersion ?? '');
  const [developerContact, setDeveloperContact] = useState(settings.developerContact ?? '');

  const save = async () => {
    for (const [label, value] of [
      ['Latest version', latest],
      ['Minimum supported version', minimum],
    ] as const) {
      if (value.trim() && !VERSION_PATTERN.test(value.trim())) {
        action.fail(`${label}: use numbers and dots, for example 1.2.0.`);
        return;
      }
    }
    if (bannerEnabled && !bannerTitle.trim()) {
      action.fail('Add a banner title before turning the update banner on.');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Save app settings?',
      message: bannerEnabled
        ? 'The update banner will be shown to worshippers straight away.'
        : 'The change applies to every worshipper straight away.',
      confirmLabel: 'Save',
    });
    if (!confirmed) {
      return;
    }
    await action.run(
      (api) =>
        api.updateAppSettings({
          minimum_supported_app_version: textOrNull(minimum),
          latest_app_version: textOrNull(latest),
          update_banner_title: textOrNull(bannerTitle),
          update_banner_body: textOrNull(bannerBody),
          update_banner_url: textOrNull(bannerUrl),
          is_update_banner_enabled: bannerEnabled,
          developer_contact: textOrNull(developerContact),
        }),
      { published: true, notice: 'App settings saved.' },
    );
  };

  return (
    <>
      <FormCard title="Update banner">
        <SwitchRow
          title="Show the banner"
          subtitle="A notice at the top of the Home screen, for example when a new version is available."
          value={bannerEnabled}
          onValueChange={setBannerEnabled}
        />
        <TextField label="Banner title" value={bannerTitle} onChangeText={setBannerTitle} maxLength={200} />
        <TextField label="Banner text (optional)" value={bannerBody} onChangeText={setBannerBody} maxLength={1000} multiline />
        <TextField
          label="Link (optional)"
          value={bannerUrl}
          onChangeText={setBannerUrl}
          keyboardType="url"
          autoCapitalize="none"
          placeholder="https://"
          maxLength={500}
          helper="Usually the App Store page. Must start with https://"
        />
      </FormCard>

      <FormCard title="App versions">
        <TextField
          label="Latest version (optional)"
          value={latest}
          onChangeText={setLatest}
          keyboardType="numbers-and-punctuation"
          placeholder="1.0.0"
        />
        <TextField
          label="Minimum supported version (optional)"
          value={minimum}
          onChangeText={setMinimum}
          keyboardType="numbers-and-punctuation"
          placeholder="1.0.0"
          helper="Older versions are asked to update. Leave empty unless an old version must stop being used."
        />
      </FormCard>

      <FormCard title="About App">
        <TextField
          label="Developer contact (optional)"
          value={developerContact}
          onChangeText={setDeveloperContact}
          autoCapitalize="none"
          maxLength={254}
          helper="An email address or phone number shown on the About App screen."
        />
      </FormCard>

      <ActionFeedback action={action} />
      <AppButton label="Save app settings" onPress={() => void save()} loading={action.busy} />
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  cell: {
    flex: 1,
  },
});

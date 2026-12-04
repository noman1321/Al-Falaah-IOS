import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { ListGroup, ListRow } from '@/components/list';
import { Screen } from '@/components/screen';
import { AlertModeSection } from '@/features/notifications/alert-mode-section';
import {
  APPEARANCE_LABELS,
  APPEARANCE_OPTIONS,
  FONT_SCALE_LABELS,
  FONT_SCALE_OPTIONS,
} from '@/features/settings/preferences';
import { usePreferences } from '@/features/settings/preferences-context';
import { Spacing } from '@/theme/tokens';

/** Worshipper settings. They are stored on this iPhone only. */
export function SettingsScreen() {
  const { preferences, setPreference } = usePreferences();

  return (
    <Screen>
      <ListGroup title="Appearance">
        {APPEARANCE_OPTIONS.map((option) => (
          <ListRow
            key={option}
            title={APPEARANCE_LABELS[option]}
            accessory={option === preferences.appearance ? 'selected' : 'none'}
            onPress={() => setPreference('appearance', option)}
          />
        ))}
      </ListGroup>

      <ListGroup
        title="Text size"
        footer="This is applied on top of the text size chosen in iPhone Settings.">
        {FONT_SCALE_OPTIONS.map((option) => (
          <ListRow
            key={option}
            title={FONT_SCALE_LABELS[option]}
            accessory={option === preferences.fontScale ? 'selected' : 'none'}
            onPress={() => setPreference('fontScale', option)}
          />
        ))}
      </ListGroup>
      <Card>
        <AppText variant="body">Sample text at the chosen size.</AppText>
        <AppText variant="footnote" color="textSecondary">
          Timings and announcements use this size.
        </AppText>
      </Card>

      <AlertModeSection />

      <AppText variant="footnote" color="textSecondary" style={styles.note}>
        These settings are kept on this iPhone. There is no worshipper account.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingHorizontal: Spacing.lg,
  },
});

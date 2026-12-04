import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { StatusBar } from 'expo-status-bar';

import { ContentProvider } from '@/data/content-context';
import { AdminSessionProvider } from '@/features/admin/admin-session-context';
import { NotificationsProvider } from '@/features/notifications/notifications-context';
import { PreferencesProvider } from '@/features/settings/preferences-context';
import { AppThemeProvider, useTheme } from '@/theme/theme-context';

export default function RootLayout() {
  return (
    <PreferencesProvider>
      <AppThemeProvider>
        <ContentProvider>
          <NotificationsProvider>
            <AdminSessionProvider>
              <AppTabs />
            </AdminSessionProvider>
          </NotificationsProvider>
        </ContentProvider>
      </AppThemeProvider>
    </PreferencesProvider>
  );
}

function AppTabs() {
  const { scheme, colors } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;

  return (
    <ThemeProvider
      value={{
        ...base,
        colors: {
          ...base.colors,
          primary: colors.tint,
          background: colors.background,
          card: colors.background,
          text: colors.text,
          border: colors.border,
        },
      }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <NativeTabs tintColor={colors.tint}>
        <NativeTabs.Trigger name="(home)">
          <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="namaz">
          <NativeTabs.Trigger.Label>Namaz</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'clock', selected: 'clock.fill' }} md="schedule" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="azaan">
          <NativeTabs.Trigger.Label>Azaan</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{ default: 'speaker.wave.2', selected: 'speaker.wave.2.fill' }}
            md="volume_up"
          />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="qibla">
          <NativeTabs.Trigger.Label>Qibla</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'safari', selected: 'safari.fill' }} md="explore" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="more">
          <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            sf={{ default: 'ellipsis.circle', selected: 'ellipsis.circle.fill' }}
            md="more_horiz"
          />
        </NativeTabs.Trigger>
      </NativeTabs>
    </ThemeProvider>
  );
}

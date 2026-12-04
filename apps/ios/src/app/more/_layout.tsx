import { Stack } from 'expo-router';

import { TabStack } from '@/components/tab-stack';

/** Pushed screens use a standard (not large) title so forms start near the top. */
const PUSHED = { headerLargeTitleEnabled: false } as const;

export default function MoreLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'More' }} />
      <Stack.Screen name="announcements" options={{ title: 'Announcements' }} />
      <Stack.Screen name="ramadan" options={{ title: 'Ramadan' }} />
      <Stack.Screen name="masjid" options={{ title: 'About the Masjid' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Screen name="about" options={{ title: 'About App' }} />
      <Stack.Screen name="admin/index" options={{ title: 'Admin' }} />
      <Stack.Screen name="admin/reset-password" options={{ ...PUSHED, title: 'Reset Password' }} />
      <Stack.Screen name="admin/account" options={{ ...PUSHED, title: 'Change Password' }} />
      <Stack.Screen name="admin/schedule" options={{ ...PUSHED, title: 'Prayer Timings' }} />
      <Stack.Screen name="admin/juma" options={{ ...PUSHED, title: 'Juma' }} />
      <Stack.Screen name="admin/periods" options={{ ...PUSHED, title: 'Prayer Periods' }} />
      <Stack.Screen name="admin/ramadan" options={{ ...PUSHED, title: 'Ramadan' }} />
      <Stack.Screen name="admin/announcements" options={{ ...PUSHED, title: 'Announcements' }} />
      <Stack.Screen name="admin/events" options={{ ...PUSHED, title: 'Islamic Events' }} />
      <Stack.Screen name="admin/hijri" options={{ ...PUSHED, title: 'Hijri Date' }} />
      <Stack.Screen name="admin/masjid" options={{ ...PUSHED, title: 'Masjid Details' }} />
      <Stack.Screen name="admin/app-settings" options={{ ...PUSHED, title: 'App Settings' }} />
      <Stack.Screen name="admin/users" options={{ ...PUSHED, title: 'Admin Accounts' }} />
      <Stack.Screen name="admin/audit" options={{ ...PUSHED, title: 'Change History' }} />
    </TabStack>
  );
}

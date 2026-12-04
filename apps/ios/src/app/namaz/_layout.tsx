import { Stack } from 'expo-router';

import { TabStack } from '@/components/tab-stack';
import { useTheme } from '@/theme/theme-context';

/** Keeps the timetable underneath when the day card is opened from a link. */
export const unstable_settings = {
  anchor: 'index',
};

export default function NamazLayout() {
  const { colors, glass } = useTheme();

  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Namaz' }} />
      <Stack.Screen
        name="day"
        options={{
          // An iOS sheet that opens at half height and can be dragged to full height.
          presentation: 'formSheet',
          headerShown: false,
          sheetAllowedDetents: [0.5, 1],
          sheetGrabberVisible: true,
          sheetCornerRadius: 32,
          contentStyle: { backgroundColor: colors.background, backgroundImage: glass.backdrop },
        }}
      />
    </TabStack>
  );
}

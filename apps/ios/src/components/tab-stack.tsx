import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Stack } from 'expo-router';
import type { ReactNode } from 'react';

import { useTheme } from '@/theme/theme-context';

/**
 * The navigation stack used inside every tab: native iOS header with a large
 * title on the first screen and a standard back button on pushed screens.
 *
 * Every screen sits on the same soft gradient. Where iOS has Liquid Glass the
 * header is left to the system, which makes it a glass bar the content scrolls
 * under. On older iOS the header is solid, in the colour the gradient starts
 * with, so the two join without a visible line.
 */
export function TabStack({ children }: { children?: ReactNode }) {
  const { colors, glass } = useTheme();
  const solidHeader = isLiquidGlassAvailable()
    ? null
    : {
        headerStyle: { backgroundColor: colors.backgroundTop },
        headerLargeStyle: { backgroundColor: colors.backgroundTop },
      };

  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerShadowVisible: false,
        headerTintColor: colors.tint,
        ...solidHeader,
        headerTitleStyle: { color: colors.text },
        headerLargeTitleStyle: { color: colors.text },
        headerBackButtonDisplayMode: 'minimal',
        // The plain colour shows if the gradient cannot be drawn.
        contentStyle: { backgroundColor: colors.background, backgroundImage: glass.backdrop },
      }}>
      {children}
    </Stack>
  );
}

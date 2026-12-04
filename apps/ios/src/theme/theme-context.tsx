import { createContext, use, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { usePreferences } from '@/features/settings/preferences-context';

import { Colors, type ColorSchemeName, type ThemeColors } from './colors';
import { Glass, type ThemeGlass } from './glass';

export interface Theme {
  scheme: ColorSchemeName;
  colors: ThemeColors;
  /** See-through fills, edges and shadows for the glass look. */
  glass: ThemeGlass;
  /** In-app text size multiplier, applied on top of iOS Dynamic Type. */
  fontScale: number;
}

const ThemeContext = createContext<Theme>({
  scheme: 'light',
  colors: Colors.light,
  glass: Glass.light,
  fontScale: 1,
});

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const { preferences } = usePreferences();

  const scheme: ColorSchemeName =
    preferences.appearance === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : preferences.appearance;

  return (
    <ThemeContext
      value={{ scheme, colors: Colors[scheme], glass: Glass[scheme], fontScale: preferences.fontScale }}>
      {children}
    </ThemeContext>
  );
}

export function useTheme(): Theme {
  return use(ThemeContext);
}

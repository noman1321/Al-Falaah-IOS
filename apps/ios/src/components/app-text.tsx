import { Text, type TextProps } from 'react-native';

import type { ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/theme-context';
import { Typography, type TextVariant } from '@/theme/tokens';

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: keyof ThemeColors;
}

/**
 * Text that follows the theme, the in-app text size and iOS Dynamic Type.
 * Large numerals are capped so the countdown cannot overflow its card.
 */
export function AppText({ variant = 'body', color = 'text', style, ...rest }: AppTextProps) {
  const { colors, fontScale } = useTheme();
  const base = Typography[variant];

  return (
    <Text
      maxFontSizeMultiplier={variant === 'countdown' ? 1.3 : 2}
      style={[
        {
          fontSize: base.fontSize * fontScale,
          lineHeight: base.lineHeight * fontScale,
          fontWeight: base.fontWeight,
          fontVariant: base.fontVariant,
          color: colors[color],
        },
        style,
      ]}
      {...rest}
    />
  );
}

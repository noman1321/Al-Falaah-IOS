import { StyleSheet, View, type ViewProps } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { Radius, Spacing } from '@/theme/tokens';

export interface CardProps extends ViewProps {
  /** `hero` is the emerald card used for the Next Jama'at countdown. */
  tone?: 'surface' | 'hero';
  padded?: boolean;
}

/** A glass panel: see-through, with a light edge and a soft shadow. */
export function Card({ tone = 'surface', padded = true, style, ...rest }: CardProps) {
  const { colors, glass } = useTheme();

  return (
    <View
      style={[
        styles.card,
        padded && styles.padded,
        tone === 'hero'
          ? {
              // The plain colour shows if the gradient cannot be drawn.
              backgroundColor: colors.hero,
              backgroundImage: glass.hero,
              borderColor: glass.heroBorder,
              boxShadow: glass.heroShadow,
            }
          : { backgroundColor: glass.panel, borderColor: glass.panelBorder, boxShadow: glass.panelShadow },
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  padded: {
    padding: Spacing.lg,
  },
});

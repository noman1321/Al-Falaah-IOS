import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { Radius, Spacing } from '@/theme/tokens';

import { AppText } from './app-text';
import { Icon, type IconName } from './icon';

export interface StatusBannerProps {
  tone: 'warning' | 'info';
  icon: IconName;
  title: string;
  message?: string;
}

/** Inline notice such as sample data, offline, or stale schedule. */
export function StatusBanner({ tone, icon, title, message }: StatusBannerProps) {
  const { colors, glass } = useTheme();
  const background = tone === 'warning' ? colors.warningBackground : colors.infoBackground;
  const textColor = tone === 'warning' ? 'warningText' : 'infoText';

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={message ? `${title}. ${message}` : title}
      style={[styles.banner, { backgroundColor: background, borderColor: glass.panelBorder }]}>
      <Icon name={icon} size={18} color={colors[textColor]} />
      <View style={styles.text}>
        <AppText variant="footnote" color={textColor} style={styles.title}>
          {title}
        </AppText>
        {message ? (
          <AppText variant="footnote" color={textColor}>
            {message}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontWeight: '700',
  },
});

import { Children, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Radius, Spacing } from '@/theme/tokens';

import { AppText } from './app-text';
import { Icon, type IconName } from './icon';

export interface ListGroupProps {
  title?: string;
  footer?: string;
  children: ReactNode;
}

/** iOS inset-grouped list section, drawn as a glass panel. */
export function ListGroup({ title, footer, children }: ListGroupProps) {
  const { colors, glass } = useTheme();
  const rows = Children.toArray(children);

  return (
    <View style={styles.group}>
      {title ? (
        <AppText variant="footnote" color="textSecondary" style={styles.groupTitle} accessibilityRole="header">
          {title.toUpperCase()}
        </AppText>
      ) : null}
      <View
        style={[
          styles.groupBody,
          { backgroundColor: glass.panel, borderColor: glass.panelBorder, boxShadow: glass.panelShadow },
        ]}>
        {rows.map((row, index) => (
          <View key={index}>
            {index > 0 ? <View style={[styles.separator, { backgroundColor: colors.border }]} /> : null}
            {row}
          </View>
        ))}
      </View>
      {footer ? (
        <AppText variant="footnote" color="textSecondary" style={styles.groupFooter}>
          {footer}
        </AppText>
      ) : null}
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Short value shown on the trailing side. */
  value?: string;
  icon?: IconName;
  /** `link` shows a chevron, `external` an arrow, `selected` a checkmark. */
  accessory?: 'link' | 'external' | 'selected' | 'none';
  onPress?: () => void;
  destructive?: boolean;
  accessibilityHint?: string;
}

export function ListRow({
  title,
  subtitle,
  value,
  icon,
  accessory = 'none',
  onPress,
  destructive = false,
  accessibilityHint,
}: ListRowProps) {
  const { colors, glass } = useTheme();
  const isSelected = accessory === 'selected';

  const content = (
    <>
      {icon ? (
        <View style={[styles.iconBubble, { backgroundColor: glass.track }]}>
          <Icon name={icon} size={17} color={colors.accent} />
        </View>
      ) : null}
      <View style={styles.rowText}>
        <AppText variant="body" color={destructive ? 'dangerText' : 'text'}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="footnote" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="body" color="textSecondary">
          {value}
        </AppText>
      ) : null}
      {accessory === 'link' ? <Icon name="chevronRight" size={14} color={colors.textSecondary} /> : null}
      {accessory === 'external' ? <Icon name="external" size={14} color={colors.textSecondary} /> : null}
      {isSelected ? <Icon name="check" size={16} color={colors.tint} /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole={accessory === 'external' ? 'link' : 'button'}
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: glass.track }]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: Spacing.xs,
  },
  groupTitle: {
    paddingHorizontal: Spacing.lg,
  },
  groupFooter: {
    paddingHorizontal: Spacing.lg,
  },
  groupBody: {
    borderRadius: Radius.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  iconBubble: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: Spacing.lg,
  },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
});

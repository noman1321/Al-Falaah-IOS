import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Radius, Spacing } from '@/theme/tokens';

import { AppText } from './app-text';

export interface ChoiceChipsProps<T extends string | number> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}

/** One choice from a wrapping set of options, for lists too long for a segmented control. */
export function ChoiceChips<T extends string | number>({ label, options, value, onChange }: ChoiceChipsProps<T>) {
  const { colors, glass } = useTheme();

  return (
    <View style={styles.field}>
      <AppText variant="footnote" color="textSecondary" style={styles.label}>
        {label}
      </AppText>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: selected ? colors.tint : glass.control,
                  borderColor: selected ? colors.tint : colors.border,
                },
                pressed && styles.pressed,
              ]}>
              <AppText variant="subhead" color={selected ? 'onTint' : 'text'} style={selected ? styles.selectedText : undefined}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: Spacing.xs,
  },
  label: {
    fontWeight: '600',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  selectedText: {
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
});

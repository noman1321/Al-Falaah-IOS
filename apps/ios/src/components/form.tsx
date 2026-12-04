import { useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View, type TextInputProps } from 'react-native';

import {
  formatTimeInput,
  joinTimeInput,
  parseTimeInput,
  previewTimeInput,
  splitTimeInput,
  type Meridiem,
  type TimeDraft,
} from '@/domain/admin/time-input';
import { useTheme } from '@/theme/theme-context';
import { MIN_TOUCH_TARGET, Radius, Spacing, Typography } from '@/theme/tokens';

import { AppText } from './app-text';

export interface TextFieldProps
  extends Pick<
    TextInputProps,
    | 'placeholder'
    | 'keyboardType'
    | 'secureTextEntry'
    | 'autoCapitalize'
    | 'autoComplete'
    | 'textContentType'
    | 'maxLength'
    | 'editable'
    | 'returnKeyType'
    | 'onSubmitEditing'
    | 'inputMode'
  > {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Guidance shown under the field. */
  helper?: string;
  /** Shown under the field in the error colour and announced by VoiceOver. */
  error?: string | null;
  multiline?: boolean;
}

/** Labelled text input that follows the theme and the in-app text size. */
export function TextField({
  label,
  value,
  onChangeText,
  helper,
  error,
  multiline = false,
  editable = true,
  ...input
}: TextFieldProps) {
  const { colors, glass, fontScale } = useTheme();

  return (
    <View style={styles.field}>
      <AppText variant="footnote" color="textSecondary" style={styles.label}>
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? helper}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        multiline={multiline}
        autoCorrect={multiline}
        placeholderTextColor={colors.textSecondary}
        selectionColor={colors.tint}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.text,
            backgroundColor: glass.control,
            borderColor: error ? colors.dangerText : colors.border,
            fontSize: Typography.body.fontSize * fontScale,
            opacity: editable ? 1 : 0.6,
          },
        ]}
        {...input}
      />
      {error ? (
        <AppText variant="footnote" color="dangerText" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : helper ? (
        <AppText variant="footnote" color="textSecondary">
          {helper}
        </AppText>
      ) : null}
    </View>
  );
}

export interface TimeFieldProps {
  label: string;
  /** The form value: 24-hour `HH:mm` once complete, empty when not set. */
  value: string;
  onChangeText: (text: string) => void;
  editable?: boolean;
  /** Which half of the day is selected while the field is still empty. */
  defaultMeridiem?: Meridiem;
}

const MERIDIEMS: readonly Meridiem[] = ['AM', 'PM'];

/**
 * A time typed on the number pad as hours and minutes, with AM or PM chosen
 * underneath. The colon is inserted automatically. The form receives the
 * 24-hour value, so nothing else needs to know about AM and PM.
 */
export function TimeField({ label, value, onChangeText, editable = true, defaultMeridiem = 'AM' }: TimeFieldProps) {
  const { colors, glass, fontScale } = useTheme();
  const [draft, setDraft] = useState<TimeDraft>(() => splitTimeInput(value, defaultMeridiem));
  const [seenValue, setSeenValue] = useState(value);

  // The form may replace the value (a reload, a copied day). Follow it unless
  // it is simply what this field last reported.
  if (value !== seenValue) {
    setSeenValue(value);
    if (value !== joinTimeInput(draft)) {
      setDraft(splitTimeInput(value, draft.meridiem));
    }
  }

  const preview = previewTimeInput(value);
  const isInvalid = preview === null;

  const change = (next: TimeDraft) => {
    const joined = joinTimeInput(next);
    // A complete time is shown back in 12-hour form, so "1810" becomes 06:10 PM.
    setDraft(parseTimeInput(joined).kind === 'valid' ? splitTimeInput(joined) : next);
    onChangeText(joined);
  };

  return (
    <View style={styles.timeField}>
      <AppText variant="caption" color="textSecondary" style={styles.label}>
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint="Hours then minutes. Choose AM or PM below."
        accessibilityValue={{ text: preview || 'empty' }}
        value={draft.text}
        onChangeText={(text) => change({ text: formatTimeInput(text), meridiem: draft.meridiem })}
        editable={editable}
        keyboardType="number-pad"
        placeholder="--:--"
        maxLength={5}
        placeholderTextColor={colors.textSecondary}
        selectionColor={colors.tint}
        style={[
          styles.input,
          styles.timeInput,
          {
            color: colors.text,
            backgroundColor: glass.control,
            borderColor: isInvalid ? colors.dangerText : colors.border,
            fontSize: Typography.body.fontSize * fontScale,
            opacity: editable ? 1 : 0.6,
          },
        ]}
      />
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={`${label}, AM or PM`}
        style={[styles.meridiemTrack, { backgroundColor: glass.track, opacity: editable ? 1 : 0.6 }]}>
        {MERIDIEMS.map((meridiem) => {
          const selected = draft.meridiem === meridiem;
          return (
            <Pressable
              key={meridiem}
              accessibilityRole="radio"
              // Read with the field name, as several time fields sit side by side.
              accessibilityLabel={`${label} ${meridiem}`}
              accessibilityState={{ selected, checked: selected, disabled: !editable }}
              disabled={!editable}
              onPress={() => change({ text: draft.text, meridiem })}
              style={[styles.meridiem, selected && { backgroundColor: glass.thumb, boxShadow: glass.thumbShadow }]}>
              <AppText
                variant="footnote"
                color={selected ? 'text' : 'textSecondary'}
                style={selected ? styles.meridiemSelectedText : undefined}>
                {meridiem}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {isInvalid ? (
        <AppText variant="caption" color="dangerText" accessibilityLiveRegion="polite" style={styles.preview}>
          Not a time
        </AppText>
      ) : null}
    </View>
  );
}

export interface SwitchRowProps {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

export function SwitchRow({ title, subtitle, value, onValueChange, disabled = false }: SwitchRowProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.switchRow}>
      <View style={styles.switchText}>
        <AppText variant="body">{title}</AppText>
        {subtitle ? (
          <AppText variant="footnote" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityHint={subtitle}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ true: colors.tint }}
      />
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
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: Radius.sm,
    borderCurve: 'continuous',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  multiline: {
    minHeight: 110,
    textAlignVertical: 'top',
  },
  timeField: {
    flex: 1,
    gap: 2,
  },
  timeInput: {
    textAlign: 'center',
    paddingHorizontal: Spacing.xs,
    fontVariant: ['tabular-nums'],
  },
  preview: {
    textAlign: 'center',
  },
  meridiemTrack: {
    flexDirection: 'row',
    padding: 3,
    marginTop: Spacing.xs,
    borderRadius: Radius.pill,
  },
  meridiem: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET - 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
  },
  meridiemSelectedText: {
    fontWeight: '700',
  },
  switchRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
});

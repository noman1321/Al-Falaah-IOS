import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useTheme } from '@/theme/theme-context';

const SIZE = 280;
const MARKER = 28;
const CARDINALS = ['N', 'E', 'S', 'W'] as const;
const TICKS = Array.from({ length: 24 }, (_, index) => index * 15);

export interface CompassDialProps {
  /** Qibla bearing in degrees clockwise from north. */
  bearing: number;
  /**
   * Where the top of the iPhone points, in degrees from north. Null draws a
   * fixed dial with north at the top.
   */
  heading: number | null;
  aligned: boolean;
  accessibilityLabel: string;
}

/**
 * A compass card that turns with the iPhone. The gold marker sits at the
 * Qibla bearing; the user is facing the Qibla when it is under the pointer at
 * the top. The direction is also always given in words next to the dial.
 */
export function CompassDial({ bearing, heading, aligned, accessibilityLabel }: CompassDialProps) {
  const { colors, glass } = useTheme();
  const rotation = heading === null ? 0 : -heading;

  return (
    <View style={styles.frame} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <View
        style={[
          styles.pointer,
          { borderTopColor: aligned ? colors.accent : colors.text },
        ]}
      />
      <View
        style={[
          styles.dial,
          {
            backgroundColor: glass.control,
            borderColor: aligned ? colors.accent : colors.border,
            boxShadow: glass.controlShadow,
            transform: [{ rotate: `${rotation}deg` }],
          },
        ]}>
        {TICKS.map((angle) => (
          <View key={angle} style={[styles.spoke, { transform: [{ rotate: `${angle}deg` }] }]}>
            <View
              style={[
                angle % 90 === 0 ? styles.tickMajor : styles.tick,
                { backgroundColor: colors.textSecondary },
              ]}
            />
          </View>
        ))}
        {CARDINALS.map((label, index) => (
          <View key={label} style={[styles.spoke, { transform: [{ rotate: `${index * 90}deg` }] }]}>
            <AppText
              variant="headline"
              color={label === 'N' ? 'dangerText' : 'textSecondary'}
              maxFontSizeMultiplier={1.2}
              style={styles.cardinal}>
              {label}
            </AppText>
          </View>
        ))}
        <View style={[styles.spoke, { transform: [{ rotate: `${bearing}deg` }] }]}>
          <View style={[styles.marker, { backgroundColor: colors.accent, borderColor: colors.surface }]} />
          <View style={[styles.needle, { backgroundColor: colors.accent }]} />
        </View>
        <View style={[styles.hub, { backgroundColor: colors.text }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: SIZE,
    height: SIZE + 18,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  pointer: {
    width: 0,
    height: 0,
    borderLeftWidth: 10,
    borderRightWidth: 10,
    borderTopWidth: 16,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginBottom: 2,
  },
  dial: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spoke: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
  },
  tick: {
    width: 1,
    height: 6,
    marginTop: 2,
  },
  tickMajor: {
    width: 2,
    height: 10,
    marginTop: 2,
  },
  cardinal: {
    marginTop: 16,
  },
  marker: {
    width: MARKER,
    height: MARKER,
    borderRadius: MARKER / 2,
    borderWidth: 3,
    marginTop: -MARKER / 2,
  },
  needle: {
    width: 3,
    height: SIZE / 2 - MARKER / 2 - 3,
    borderRadius: 2,
  },
  hub: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});

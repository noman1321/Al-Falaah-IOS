import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

type SymbolName = Exclude<SymbolViewProps['name'], string>;

/**
 * SF Symbols used by the app. The `web` names are Material Symbols and exist
 * only so the browser preview on Windows can render something.
 */
const ICONS = {
  announcement: { ios: 'megaphone.fill', web: 'campaign' },
  bell: { ios: 'bell.fill', web: 'notifications' },
  bellOff: { ios: 'bell.slash.fill', web: 'notifications_off' },
  calendar: { ios: 'calendar', web: 'calendar_month' },
  camera: { ios: 'camera.fill', web: 'photo_camera' },
  check: { ios: 'checkmark', web: 'check' },
  chevronLeft: { ios: 'chevron.left', web: 'chevron_left' },
  chevronRight: { ios: 'chevron.right', web: 'chevron_right' },
  external: { ios: 'arrow.up.right', web: 'open_in_new' },
  info: { ios: 'info.circle.fill', web: 'info' },
  location: { ios: 'location.fill', web: 'my_location' },
  lock: { ios: 'lock.fill', web: 'lock' },
  masjid: { ios: 'building.columns.fill', web: 'account_balance' },
  moon: { ios: 'moon.stars.fill', web: 'dark_mode' },
  offline: { ios: 'wifi.slash', web: 'wifi_off' },
  person: { ios: 'person.crop.circle.fill', web: 'account_circle' },
  play: { ios: 'play.fill', web: 'play_arrow' },
  refresh: { ios: 'arrow.clockwise', web: 'refresh' },
  settings: { ios: 'gearshape.fill', web: 'settings' },
  speaker: { ios: 'speaker.wave.2.fill', web: 'volume_up' },
  stop: { ios: 'stop.fill', web: 'stop' },
  video: { ios: 'play.rectangle.fill', web: 'smart_display' },
  warning: { ios: 'exclamationmark.triangle.fill', web: 'warning' },
} as const satisfies Record<string, SymbolName>;

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  size?: number;
  color: ColorValue;
}

/** Decorative icon. Meaning must always be carried by adjacent text. */
export function Icon({ name, size = 20, color }: IconProps) {
  return (
    <SymbolView
      name={ICONS[name]}
      size={size}
      tintColor={color}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

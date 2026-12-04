/** Brand palette from the PRD. */
export const Palette = {
  emerald: '#102E25',
  forest: '#25483B',
  gold: '#B89550',
  cream: '#F5EFDF',
} as const;

export interface ThemeColors {
  /** Screen background. With the glass theme this is the lower end of the screen gradient. */
  background: string;
  /** The upper end of the screen gradient, and the header colour where iOS has no Liquid Glass. */
  backgroundTop: string;
  /** Cards and grouped list rows. */
  surface: string;
  /** Pressed rows and subtle fills. */
  surfaceMuted: string;
  /** The Next Jama'at hero card. With the glass theme this is the darker end of its gradient. */
  hero: string;
  /** The lighter end of the hero card gradient. */
  heroTop: string;
  heroText: string;
  heroTextSecondary: string;
  heroAccent: string;
  text: string;
  textSecondary: string;
  /** Gold tone that is readable as text on `background` and `surface`. */
  accent: string;
  /** Interactive elements: links, buttons, selected controls. */
  tint: string;
  onTint: string;
  border: string;
  warningBackground: string;
  warningText: string;
  infoBackground: string;
  infoText: string;
  dangerText: string;
  /**
   * Calendar day highlights. Each `Fill` is the day's background and must keep
   * `text` and `accent` readable on it; each `Mark` is the stronger tone used
   * for the dot under the day and the swatch in the colour key.
   */
  calendarJumaFill: string;
  calendarJumaMark: string;
  calendarIslamicFill: string;
  calendarIslamicMark: string;
  calendarMasjidFill: string;
  calendarMasjidMark: string;
}

export const LightColors: ThemeColors = {
  background: Palette.cream,
  backgroundTop: '#D7E7DA',
  surface: '#FFFCF4',
  surfaceMuted: '#EBE3CE',
  hero: Palette.emerald,
  heroTop: '#1B3D31',
  heroText: Palette.cream,
  heroTextSecondary: '#C9D3CB',
  heroAccent: '#C9A765',
  text: Palette.emerald,
  textSecondary: '#4A5E55',
  accent: '#77591F',
  tint: Palette.forest,
  onTint: Palette.cream,
  border: '#D9CFB6',
  warningBackground: '#F6E3B4',
  warningText: '#5A3E00',
  infoBackground: '#DDE7DF',
  infoText: Palette.emerald,
  dangerText: '#9B2C1F',
  calendarJumaFill: '#D7E6DB',
  calendarJumaMark: '#2F6B52',
  calendarIslamicFill: '#E6DDF2',
  calendarIslamicMark: '#6A4C9C',
  calendarMasjidFill: '#D8E7F3',
  calendarMasjidMark: '#2C6690',
};

export const DarkColors: ThemeColors = {
  background: '#0A1E18',
  backgroundTop: '#11302A',
  surface: Palette.emerald,
  surfaceMuted: '#1B3A30',
  hero: Palette.forest,
  heroTop: '#2A5142',
  heroText: Palette.cream,
  heroTextSecondary: '#C9D3CB',
  heroAccent: '#D9BC7F',
  text: Palette.cream,
  textSecondary: '#B5C2B9',
  accent: '#D0B273',
  tint: '#D0B273',
  onTint: '#0A1E18',
  border: '#2B4A3E',
  warningBackground: '#4A3A12',
  warningText: '#F6E3B4',
  infoBackground: '#1B3A30',
  infoText: Palette.cream,
  dangerText: '#FFB4A8',
  calendarJumaFill: '#1F4A3A',
  calendarJumaMark: '#86C7A8',
  calendarIslamicFill: '#3B3058',
  calendarIslamicMark: '#BCA6E8',
  calendarMasjidFill: '#1E3F57',
  calendarMasjidMark: '#93C4E5',
};

export type ColorSchemeName = 'light' | 'dark';

export const Colors: Record<ColorSchemeName, ThemeColors> = {
  light: LightColors,
  dark: DarkColors,
};

function channelToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function parseHex(hex: string): [red: number, green: number, blue: number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) {
    throw new Error(`Expected a #RRGGBB color, received "${hex}"`);
  }
  const value = match[1];
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

/** A see-through colour: an opaque `#RRGGBB` colour and how much of it shows, from 0 to 1. */
export interface Tint {
  color: string;
  alpha: number;
}

/** The tint as a style value. */
export function toRgba(tint: Tint): string {
  const [r, g, b] = parseHex(tint.color);
  return `rgba(${r}, ${g}, ${b}, ${tint.alpha})`;
}

/** The opaque `#RRGGBB` colour seen when the tint lies over an opaque backdrop. */
export function blend(tint: Tint, backdrop: string): string {
  const over = parseHex(tint.color);
  const under = parseHex(backdrop);
  return `#${over
    .map((channel, index) => Math.round(channel * tint.alpha + (under[index] ?? 0) * (1 - tint.alpha)))
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** WCAG 2 contrast ratio between two opaque `#RRGGBB` colors. */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

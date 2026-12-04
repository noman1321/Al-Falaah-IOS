/**
 * The glass look: a soft gradient behind every screen, and see-through panels
 * with a light edge and a soft shadow on top of it. The brand colours stay as
 * they are in `colors.ts`; this file only says how see-through each layer is.
 *
 * Nothing here blurs what is behind a panel. The backdrop is a smooth
 * gradient, so a see-through panel already looks frosted, and the app keeps
 * working the same on every iOS version. The navigation bar and the tab bar
 * are drawn by iOS and use real Liquid Glass where iOS has it.
 */

import { Colors, Palette, toRgba, type ColorSchemeName, type ThemeColors, type Tint } from './colors';

/**
 * How see-through each layer is. Kept as numbers, not only as style strings,
 * so the tests can work out the colour text really sits on.
 */
export interface GlassTints {
  /** Cards and grouped lists. */
  panel: Tint;
  /** Things that sit on a panel and take input: text fields, secondary buttons, chips. */
  control: Tint;
  /** Tracks of segmented controls, round icon buttons and pressed rows. */
  track: Tint;
  /** The row that is current: the next Jama'at, today in the Ramadan table. */
  highlight: Tint;
  /** The soft light near the top of the screen. */
  glow: Tint;
  /** The small tiles on the hero card. */
  heroChip: Tint;
}

export const GlassTintsByScheme: Record<ColorSchemeName, GlassTints> = {
  light: {
    panel: { color: '#FFFCF4', alpha: 0.66 },
    control: { color: '#FFFFFF', alpha: 0.55 },
    track: { color: Palette.emerald, alpha: 0.07 },
    highlight: { color: Palette.forest, alpha: 0.1 },
    glow: { color: '#FFFCF4', alpha: 0.7 },
    heroChip: { color: '#FFFFFF', alpha: 0.09 },
  },
  dark: {
    panel: { color: '#FFFFFF', alpha: 0.06 },
    control: { color: '#FFFFFF', alpha: 0.06 },
    track: { color: '#FFFFFF', alpha: 0.07 },
    highlight: { color: '#D0B273', alpha: 0.1 },
    glow: { color: '#D0B273', alpha: 0.1 },
    heroChip: { color: '#FFFFFF', alpha: 0.08 },
  },
};

/** Ready-to-use style values for one colour scheme. */
export interface ThemeGlass {
  /** `backgroundImage` for a screen. Put `colors.background` under it as the fallback. */
  backdrop: string;
  panel: string;
  /** The light edge that makes a panel read as glass. */
  panelBorder: string;
  panelShadow: string;
  control: string;
  controlShadow: string;
  track: string;
  /** The selected segment that sits on a track. */
  thumb: string;
  thumbShadow: string;
  highlight: string;
  /** `backgroundImage` for the hero card. Put `colors.hero` under it as the fallback. */
  hero: string;
  heroBorder: string;
  heroShadow: string;
  heroChip: string;
  /** Shadow under a filled button. */
  tintShadow: string;
}

function buildGlass(scheme: ColorSchemeName): ThemeGlass {
  const colors: ThemeColors = Colors[scheme];
  const tints = GlassTintsByScheme[scheme];
  const isLight = scheme === 'light';
  const glowEdge = toRgba({ color: tints.glow.color, alpha: 0 });

  return {
    backdrop: [
      // The glow fades out before the top edge, so the header joins the screen without a line.
      `radial-gradient(ellipse 85% 18% at 100% 24%, ${toRgba(tints.glow)} 0%, ${glowEdge} 100%)`,
      `linear-gradient(180deg, ${colors.backgroundTop} 0%, ${colors.background} 72%)`,
    ].join(', '),
    panel: toRgba(tints.panel),
    panelBorder: isLight ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 255, 255, 0.12)',
    panelShadow: isLight ? '0 10px 30px rgba(16, 46, 37, 0.1)' : '0 10px 30px rgba(0, 0, 0, 0.35)',
    control: toRgba(tints.control),
    controlShadow: isLight ? '0 2px 8px rgba(16, 46, 37, 0.08)' : '0 2px 8px rgba(0, 0, 0, 0.25)',
    track: toRgba(tints.track),
    thumb: isLight ? colors.surface : 'rgba(255, 255, 255, 0.16)',
    thumbShadow: isLight ? '0 2px 6px rgba(16, 46, 37, 0.14)' : '0 2px 6px rgba(0, 0, 0, 0.3)',
    highlight: toRgba(tints.highlight),
    hero: `linear-gradient(150deg, ${colors.heroTop} 0%, ${colors.hero} 100%)`,
    heroBorder: 'rgba(255, 255, 255, 0.14)',
    heroShadow: isLight ? '0 14px 34px rgba(16, 46, 37, 0.28)' : '0 14px 34px rgba(0, 0, 0, 0.45)',
    heroChip: toRgba(tints.heroChip),
    tintShadow: isLight ? '0 6px 16px rgba(37, 72, 59, 0.28)' : '0 6px 16px rgba(0, 0, 0, 0.35)',
  };
}

export const Glass: Record<ColorSchemeName, ThemeGlass> = {
  light: buildGlass('light'),
  dark: buildGlass('dark'),
};

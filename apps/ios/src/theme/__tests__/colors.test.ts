import { blend, Colors, contrastRatio, toRgba, type ColorSchemeName, type ThemeColors } from '../colors';
import { Glass, GlassTintsByScheme } from '../glass';

/** WCAG AA for normal-size text. */
const AA_TEXT = 4.5;

type Pair = [foreground: keyof ThemeColors, background: keyof ThemeColors];

const TEXT_PAIRS: Pair[] = [
  ['text', 'background'],
  ['text', 'surface'],
  ['text', 'surfaceMuted'],
  ['textSecondary', 'background'],
  ['textSecondary', 'surface'],
  ['accent', 'background'],
  ['accent', 'surface'],
  ['tint', 'background'],
  ['tint', 'surface'],
  ['onTint', 'tint'],
  // The top of the screen gradient, where headings and notes sit straight on it.
  ['text', 'backgroundTop'],
  ['textSecondary', 'backgroundTop'],
  ['accent', 'backgroundTop'],
  ['tint', 'backgroundTop'],
  ['dangerText', 'backgroundTop'],
  ['heroText', 'hero'],
  ['heroTextSecondary', 'hero'],
  ['heroAccent', 'hero'],
  ['heroText', 'heroTop'],
  ['heroTextSecondary', 'heroTop'],
  ['heroAccent', 'heroTop'],
  ['warningText', 'warningBackground'],
  ['infoText', 'infoBackground'],
  ['dangerText', 'background'],
  ['dangerText', 'surface'],
  // Calendar days: the date and the Islamic day number sit on each highlight.
  ['text', 'calendarJumaFill'],
  ['accent', 'calendarJumaFill'],
  ['text', 'calendarIslamicFill'],
  ['accent', 'calendarIslamicFill'],
  ['text', 'calendarMasjidFill'],
  ['accent', 'calendarMasjidFill'],
];

/** WCAG AA for graphics: the dots and colour-key swatches against the card. */
const AA_GRAPHIC = 3;

const MARKS: (keyof ThemeColors)[] = ['calendarJumaMark', 'calendarIslamicMark', 'calendarMasjidMark'];

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
});

describe.each<ColorSchemeName>(['light', 'dark'])('%s theme', (scheme) => {
  it.each(TEXT_PAIRS)('%s on %s meets WCAG AA for text', (foreground, background) => {
    const ratio = contrastRatio(Colors[scheme][foreground], Colors[scheme][background]);
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(MARKS)('%s stands out on the card', (mark) => {
    expect(contrastRatio(Colors[scheme][mark], Colors[scheme].surface)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });
});

describe('blend', () => {
  it('returns the tint colour when nothing shows through', () => {
    expect(blend({ color: '#102E25', alpha: 1 }, '#FFFFFF')).toBe('#102e25');
  });

  it('returns the backdrop when the tint is fully see-through', () => {
    expect(blend({ color: '#102E25', alpha: 0 }, '#F5EFDF')).toBe('#f5efdf');
  });

  it('mixes the two in proportion', () => {
    expect(blend({ color: '#000000', alpha: 0.5 }, '#FFFFFF')).toBe('#808080');
  });
});

describe('toRgba', () => {
  it('writes the tint as a style value', () => {
    expect(toRgba({ color: '#102E25', alpha: 0.07 })).toBe('rgba(16, 46, 37, 0.07)');
  });
});

/**
 * Glass panels are see-through, so the colour text sits on depends on where
 * the panel is on the screen gradient. Each case below is worked out at both
 * ends of the gradient.
 */
describe.each<ColorSchemeName>(['light', 'dark'])('%s glass', (scheme) => {
  const colors = Colors[scheme];
  const tints = GlassTintsByScheme[scheme];
  const ENDS: (keyof ThemeColors)[] = ['backgroundTop', 'background'];
  const ON_PANEL: (keyof ThemeColors)[] = ['text', 'textSecondary', 'accent', 'tint', 'dangerText'];

  describe.each(ENDS)('over %s', (end) => {
    const backdrop = colors[end];
    const panel = blend(tints.panel, backdrop);

    it.each(ON_PANEL)('%s is readable on a panel', (foreground) => {
      expect(contrastRatio(colors[foreground], panel)).toBeGreaterThanOrEqual(AA_TEXT);
    });

    it.each(ON_PANEL)('%s is readable on a control that sits on a panel', (foreground) => {
      expect(contrastRatio(colors[foreground], blend(tints.control, panel))).toBeGreaterThanOrEqual(AA_TEXT);
    });

    // Segmented controls sit on the screen or on a panel; their labels use these two colours.
    it.each<keyof ThemeColors>(['text', 'textSecondary'])('%s is readable on a track', (foreground) => {
      expect(contrastRatio(colors[foreground], blend(tints.track, backdrop))).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrastRatio(colors[foreground], blend(tints.track, panel))).toBeGreaterThanOrEqual(AA_TEXT);
    });

    // The round icon bubbles in lists hold a gold icon on a track tint.
    it('the accent icon stands out on a track that sits on a panel', () => {
      expect(contrastRatio(colors.accent, blend(tints.track, panel))).toBeGreaterThanOrEqual(AA_GRAPHIC);
    });

    // The current row: the prayer name, its times and the gold NEXT or TODAY label.
    it.each<keyof ThemeColors>(['text', 'textSecondary', 'accent'])(
      '%s is readable on the highlighted row',
      (foreground) => {
        expect(contrastRatio(colors[foreground], blend(tints.highlight, panel))).toBeGreaterThanOrEqual(AA_TEXT);
      },
    );

    it.each<keyof ThemeColors>(['text', 'textSecondary', 'accent'])(
      '%s is readable where the glow lies on the screen',
      (foreground) => {
        expect(contrastRatio(colors[foreground], blend(tints.glow, backdrop))).toBeGreaterThanOrEqual(AA_TEXT);
      },
    );

    it.each(MARKS)('%s stands out on a panel', (mark) => {
      expect(contrastRatio(colors[mark], panel)).toBeGreaterThanOrEqual(AA_GRAPHIC);
    });
  });

  it.each<keyof ThemeColors>(['hero', 'heroTop'])('hero text is readable on a tile over %s', (end) => {
    const tile = blend(tints.heroChip, colors[end]);
    expect(contrastRatio(colors.heroText, tile)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(colors.heroTextSecondary, tile)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('builds the backdrop and the hero from the theme colours', () => {
    expect(Glass[scheme].backdrop).toContain(`${colors.backgroundTop} 0%`);
    expect(Glass[scheme].backdrop).toContain(colors.background);
    expect(Glass[scheme].hero).toContain(colors.heroTop);
    expect(Glass[scheme].hero).toContain(colors.hero);
  });
});

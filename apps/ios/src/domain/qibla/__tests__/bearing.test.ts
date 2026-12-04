import {
  KAABA,
  coarsenCoordinates,
  describeTurn,
  formatBearing,
  getBearing,
  getCompassPoint,
  getDistanceKm,
  getQiblaBearing,
  getTurn,
  isAligned,
  isValidCoordinates,
  normalizeDegrees,
  parseStoredCoordinates,
  resolveHeading,
} from '../bearing';

const MUMBAI = { latitude: 19.076, longitude: 72.8777 };

describe('getQiblaBearing', () => {
  it('points a little north of due west from Mumbai', () => {
    const bearing = getQiblaBearing(MUMBAI);
    expect(bearing).not.toBeNull();
    expect(bearing ?? 0).toBeGreaterThan(279.5);
    expect(bearing ?? 0).toBeLessThan(281);
  });

  it.each([
    ['London', 51.5074, -0.1278, 118.5, 119.5],
    ['New York', 40.7128, -74.006, 58, 59],
    ['Jakarta', -6.2088, 106.8456, 294.5, 295.6],
    ['Cape Town', -33.9249, 18.4241, 23, 24],
  ])('matches the published Qibla direction for %s', (_city, latitude, longitude, low, high) => {
    const bearing = getQiblaBearing({ latitude, longitude });
    expect(bearing ?? -1).toBeGreaterThan(low);
    expect(bearing ?? -1).toBeLessThan(high);
  });

  it('returns null for missing or invalid coordinates', () => {
    expect(getQiblaBearing(null)).toBeNull();
    expect(getQiblaBearing({ latitude: 91, longitude: 0 })).toBeNull();
    expect(getQiblaBearing({ latitude: Number.NaN, longitude: 0 })).toBeNull();
  });

  it('returns null at the Kaaba itself, where there is no direction', () => {
    expect(getQiblaBearing(KAABA)).toBeNull();
  });
});

describe('getBearing and getDistanceKm', () => {
  it('gives the four cardinal directions along the equator and a meridian', () => {
    expect(getBearing({ latitude: 0, longitude: 0 }, { latitude: 10, longitude: 0 })).toBeCloseTo(0, 6);
    expect(getBearing({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 10 })).toBeCloseTo(90, 6);
    expect(getBearing({ latitude: 10, longitude: 0 }, { latitude: 0, longitude: 0 })).toBeCloseTo(180, 6);
    expect(getBearing({ latitude: 0, longitude: 10 }, { latitude: 0, longitude: 0 })).toBeCloseTo(270, 6);
  });

  it('handles the antimeridian', () => {
    expect(getBearing({ latitude: 0, longitude: 179 }, { latitude: 0, longitude: -179 })).toBeCloseTo(90, 6);
  });

  it('measures roughly 3,500 km from Mumbai to Makkah', () => {
    const distance = getDistanceKm(MUMBAI, KAABA);
    expect(distance).toBeGreaterThan(3450);
    expect(distance).toBeLessThan(3560);
  });
});

describe('normalizeDegrees and getTurn', () => {
  it('wraps angles into 0 to 360', () => {
    expect(normalizeDegrees(370)).toBe(10);
    expect(normalizeDegrees(-10)).toBe(350);
    expect(normalizeDegrees(360)).toBe(0);
    expect(normalizeDegrees(0)).toBe(0);
  });

  it('turns the short way round', () => {
    expect(getTurn(0, 280)).toBe(-80);
    expect(getTurn(350, 10)).toBe(20);
    expect(getTurn(10, 350)).toBe(-20);
    expect(getTurn(100, 280)).toBe(180);
    expect(getTurn(280, 280)).toBe(0);
  });

  it('detects alignment within the tolerance, across north', () => {
    expect(isAligned(278, 280)).toBe(true);
    expect(isAligned(286, 280)).toBe(false);
    expect(isAligned(358, 2)).toBe(true);
  });
});

describe('formatting', () => {
  it('names the nearest compass point', () => {
    expect(getCompassPoint(0)).toEqual({ short: 'N', long: 'north' });
    expect(getCompassPoint(280)).toEqual({ short: 'W', long: 'west' });
    expect(getCompassPoint(300)).toEqual({ short: 'NW', long: 'north-west' });
    expect(getCompassPoint(359)).toEqual({ short: 'N', long: 'north' });
  });

  it('formats a bearing', () => {
    expect(formatBearing(280.2)).toBe('280° W');
    expect(formatBearing(359.7)).toBe('0° N');
  });

  it('describes which way to turn', () => {
    expect(describeTurn(0, 280)).toBe('Turn left 80°');
    expect(describeTurn(200, 280)).toBe('Turn right 80°');
    expect(describeTurn(282, 280)).toBe('You are facing the Qibla');
  });
});

describe('resolveHeading', () => {
  it('prefers true north', () => {
    expect(resolveHeading(120, 121)).toEqual({ degrees: 120, reference: 'true' });
  });

  it('falls back to magnetic north when iOS reports no true heading', () => {
    expect(resolveHeading(-1, 121)).toEqual({ degrees: 121, reference: 'magnetic' });
  });

  it('returns null when the sensor gives nothing usable', () => {
    expect(resolveHeading(-1, -1)).toBeNull();
    expect(resolveHeading(null, undefined)).toBeNull();
    expect(resolveHeading(Number.NaN, Number.NaN)).toBeNull();
  });
});

describe('stored coordinates', () => {
  it('coarsens coordinates to two decimal places', () => {
    expect(coarsenCoordinates({ latitude: 19.07598, longitude: 72.87766 })).toEqual({
      latitude: 19.08,
      longitude: 72.88,
    });
  });

  it('barely changes the Qibla bearing when coarsened', () => {
    const exact = getQiblaBearing(MUMBAI) ?? 0;
    const coarse = getQiblaBearing(coarsenCoordinates(MUMBAI)) ?? 0;
    expect(Math.abs(exact - coarse)).toBeLessThan(0.05);
  });

  it('reads back what was saved', () => {
    const saved = JSON.stringify({ latitude: 19.08, longitude: 72.88, savedAt: '2026-11-30T06:00:00.000Z' });
    expect(parseStoredCoordinates(saved)).toEqual({
      latitude: 19.08,
      longitude: 72.88,
      savedAt: '2026-11-30T06:00:00.000Z',
    });
  });

  it.each([
    [null],
    ['not json'],
    ['null'],
    [JSON.stringify({ latitude: '19', longitude: 72, savedAt: '2026-11-30T06:00:00.000Z' })],
    [JSON.stringify({ latitude: 190, longitude: 72, savedAt: '2026-11-30T06:00:00.000Z' })],
    [JSON.stringify({ latitude: 19, longitude: 72, savedAt: 'yesterday' })],
    [JSON.stringify({ latitude: 19, longitude: 72 })],
  ])('rejects unreadable stored value %s', (raw) => {
    expect(parseStoredCoordinates(raw)).toBeNull();
  });

  it('validates coordinates', () => {
    expect(isValidCoordinates(MUMBAI)).toBe(true);
    expect(isValidCoordinates({ latitude: 0, longitude: 181 })).toBe(false);
    expect(isValidCoordinates(undefined)).toBe(false);
  });
});

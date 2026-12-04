/** Qibla direction maths. Pure functions; no sensors or permissions here. */

/** The Kaaba in Makkah. */
export const KAABA = { latitude: 21.4225, longitude: 39.8262 } as const;

const EARTH_RADIUS_KM = 6371;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

export function isValidCoordinates(value: Coordinates | null | undefined): value is Coordinates {
  return (
    value !== null &&
    value !== undefined &&
    Number.isFinite(value.latitude) &&
    Number.isFinite(value.longitude) &&
    Math.abs(value.latitude) <= 90 &&
    Math.abs(value.longitude) <= 180
  );
}

/** Wraps any angle into 0 (inclusive) to 360 (exclusive). */
export function normalizeDegrees(degrees: number): number {
  const wrapped = degrees % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

/**
 * Initial great-circle bearing from `from` to `to`, in degrees clockwise from
 * true north. This is the shortest path over the Earth's surface.
 */
export function getBearing(from: Coordinates, to: Coordinates): number {
  const phi1 = toRadians(from.latitude);
  const phi2 = toRadians(to.latitude);
  const deltaLambda = toRadians(to.longitude - from.longitude);
  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  return normalizeDegrees(toDegrees(Math.atan2(y, x)));
}

/** Qibla bearing from true north, or null for invalid coordinates or at the Kaaba itself. */
export function getQiblaBearing(from: Coordinates | null | undefined): number | null {
  if (!isValidCoordinates(from)) {
    return null;
  }
  if (getDistanceKm(from, KAABA) < 0.05) {
    return null;
  }
  return getBearing(from, KAABA);
}

/** Great-circle distance in kilometres. */
export function getDistanceKm(from: Coordinates, to: Coordinates): number {
  const phi1 = toRadians(from.latitude);
  const phi2 = toRadians(to.latitude);
  const deltaPhi = toRadians(to.latitude - from.latitude);
  const deltaLambda = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(deltaPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * How far to turn from `heading` to face `bearing`: negative is left
 * (anticlockwise), positive is right, always within -180 to 180.
 */
export function getTurn(heading: number, bearing: number): number {
  const difference = normalizeDegrees(bearing - heading);
  return difference > 180 ? difference - 360 : difference;
}

/** Within this many degrees counts as facing the Qibla. */
export const ALIGNMENT_TOLERANCE_DEGREES = 5;

export function isAligned(heading: number, bearing: number, tolerance: number = ALIGNMENT_TOLERANCE_DEGREES): boolean {
  return Math.abs(getTurn(heading, bearing)) <= tolerance;
}

const COMPASS_POINTS = [
  ['N', 'north'],
  ['NE', 'north-east'],
  ['E', 'east'],
  ['SE', 'south-east'],
  ['S', 'south'],
  ['SW', 'south-west'],
  ['W', 'west'],
  ['NW', 'north-west'],
] as const;

export interface CompassPoint {
  short: string;
  long: string;
}

/** The nearest of the eight compass points. */
export function getCompassPoint(degrees: number): CompassPoint {
  const index = Math.round(normalizeDegrees(degrees) / 45) % 8;
  const point = COMPASS_POINTS[index] ?? COMPASS_POINTS[0];
  return { short: point[0], long: point[1] };
}

/** For example `280° W`. */
export function formatBearing(degrees: number): string {
  const rounded = Math.round(normalizeDegrees(degrees)) % 360;
  return `${rounded}° ${getCompassPoint(rounded).short}`;
}

/** Spoken or written turn instruction, for example `Turn left 35°`. */
export function describeTurn(heading: number, bearing: number): string {
  const turn = getTurn(heading, bearing);
  const amount = Math.round(Math.abs(turn));
  if (amount <= ALIGNMENT_TOLERANCE_DEGREES) {
    return 'You are facing the Qibla';
  }
  return `Turn ${turn < 0 ? 'left' : 'right'} ${amount}°`;
}

/**
 * The compass heading to use from a sensor reading. True north is preferred;
 * iOS reports it as a negative number when it cannot be determined, in which
 * case the magnetic heading is used and flagged.
 */
export function resolveHeading(
  trueHeading: number | null | undefined,
  magneticHeading: number | null | undefined,
): { degrees: number; reference: 'true' | 'magnetic' } | null {
  if (typeof trueHeading === 'number' && Number.isFinite(trueHeading) && trueHeading >= 0) {
    return { degrees: normalizeDegrees(trueHeading), reference: 'true' };
  }
  if (typeof magneticHeading === 'number' && Number.isFinite(magneticHeading) && magneticHeading >= 0) {
    return { degrees: normalizeDegrees(magneticHeading), reference: 'magnetic' };
  }
  return null;
}

/**
 * Rounds coordinates before they are saved on the device. About 1 km is far
 * more precise than a Qibla bearing needs and avoids storing an exact position.
 */
export function coarsenCoordinates(value: Coordinates): Coordinates {
  return {
    latitude: Math.round(value.latitude * 100) / 100,
    longitude: Math.round(value.longitude * 100) / 100,
  };
}

/** Reads coordinates saved earlier. Returns null for anything unreadable. */
export function parseStoredCoordinates(raw: string | null): (Coordinates & { savedAt: string }) | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const candidate = { latitude: record.latitude as number, longitude: record.longitude as number };
    if (
      typeof record.latitude !== 'number' ||
      typeof record.longitude !== 'number' ||
      !isValidCoordinates(candidate) ||
      typeof record.savedAt !== 'string' ||
      Number.isNaN(Date.parse(record.savedAt))
    ) {
      return null;
    }
    return { ...candidate, savedAt: record.savedAt };
  } catch {
    return null;
  }
}

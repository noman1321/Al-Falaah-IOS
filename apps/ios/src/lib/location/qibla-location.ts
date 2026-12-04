/**
 * The only file that talks to iOS location and the compass sensor.
 *
 * Location is read once, on request, while the Qibla screen is open. It is
 * never watched, never read in the background and never sent anywhere. What
 * is saved on the device is rounded to about a kilometre.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Platform } from 'react-native';

import {
  coarsenCoordinates,
  parseStoredCoordinates,
  resolveHeading,
  type Coordinates,
} from '@/domain/qibla/bearing';

const SAVED_KEY = 'alfalaah.qibla-coordinates.v1';
/** A position this recent is reused instead of asking the GPS again. */
const LAST_KNOWN_MAX_AGE_MS = 10 * 60_000;
const LOCATE_TIMEOUT_MS = 20_000;

export type LocationPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export interface SavedCoordinates extends Coordinates {
  /** ISO 8601 timestamp of when the position was read. */
  savedAt: string;
}

function toPermission(response: Location.LocationPermissionResponse): LocationPermission {
  if (response.granted) {
    return 'granted';
  }
  return response.canAskAgain ? 'undetermined' : 'denied';
}

export async function getLocationPermission(): Promise<LocationPermission> {
  try {
    return toPermission(await Location.getForegroundPermissionsAsync());
  } catch {
    return 'unsupported';
  }
}

/** Shows the iOS "While Using the App" prompt. Call only after explaining why. */
export async function requestLocationPermission(): Promise<LocationPermission> {
  try {
    return toPermission(await Location.requestForegroundPermissionsAsync());
  } catch {
    return 'unsupported';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('location failed'));
      },
    );
  });
}

/** Reads the position once. Low accuracy is plenty for a Qibla bearing. */
export async function readCurrentCoordinates(): Promise<Coordinates | null> {
  try {
    const recent = await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS });
    const position =
      recent ??
      (await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Low }),
        LOCATE_TIMEOUT_MS,
      ));
    return { latitude: position.coords.latitude, longitude: position.coords.longitude };
  } catch {
    return null;
  }
}

export async function loadSavedCoordinates(): Promise<SavedCoordinates | null> {
  try {
    return parseStoredCoordinates(await AsyncStorage.getItem(SAVED_KEY));
  } catch {
    return null;
  }
}

/** Saves a rounded copy on this device so the direction can be shown offline later. */
export async function saveCoordinates(coordinates: Coordinates, now: Date): Promise<SavedCoordinates> {
  const saved: SavedCoordinates = { ...coarsenCoordinates(coordinates), savedAt: now.toISOString() };
  try {
    await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(saved));
  } catch {
    // The direction still works for this session.
  }
  return saved;
}

export async function forgetSavedCoordinates(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SAVED_KEY);
  } catch {
    // Nothing to remove.
  }
}

export interface HeadingReading {
  /** Degrees clockwise from north, 0 to 360. */
  degrees: number;
  /** `magnetic` when iOS could not give true north. */
  reference: 'true' | 'magnetic';
  /** 0 (none) to 3 (high), as reported by iOS. */
  accuracy: number;
}

/**
 * Starts compass updates. Resolves to a function that stops them, or to null
 * when this device has no usable compass (for example the browser preview).
 */
export async function watchHeading(onReading: (reading: HeadingReading) => void): Promise<(() => void) | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    const subscription = await Location.watchHeadingAsync((heading) => {
      const resolved = resolveHeading(heading.trueHeading, heading.magHeading);
      if (resolved) {
        onReading({ ...resolved, accuracy: heading.accuracy });
      }
    });
    return () => subscription.remove();
  } catch {
    return null;
  }
}

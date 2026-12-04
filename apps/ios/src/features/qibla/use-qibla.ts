import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import type { Coordinates } from '@/domain/qibla/bearing';
import {
  getLocationPermission,
  loadSavedCoordinates,
  readCurrentCoordinates,
  requestLocationPermission,
  saveCoordinates,
  watchHeading,
  type HeadingReading,
  type LocationPermission,
  type SavedCoordinates,
} from '@/lib/location/qibla-location';

/** With no reading after this long, the compass is treated as unavailable. */
const HEADING_TIMEOUT_MS = 4000;

export interface QiblaLocationState {
  /** False until the saved position and the permission have been read. */
  ready: boolean;
  permission: LocationPermission;
  /** Position read during this visit, if any. */
  current: Coordinates | null;
  /** Rounded position saved on this iPhone from an earlier visit, if any. */
  saved: SavedCoordinates | null;
  locating: boolean;
  /** True when the last attempt to read the position failed. */
  locateFailed: boolean;
  /** Explains, asks iOS, then reads the position. */
  allowAndLocate: () => Promise<void>;
  /** Reads the position again (permission already granted). */
  locate: () => Promise<void>;
}

export function useQiblaLocation(): QiblaLocationState {
  const [ready, setReady] = useState(false);
  const [permission, setPermission] = useState<LocationPermission>('undetermined');
  const [current, setCurrent] = useState<Coordinates | null>(null);
  const [saved, setSaved] = useState<SavedCoordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateFailed, setLocateFailed] = useState(false);

  const locate = async () => {
    setLocating(true);
    setLocateFailed(false);
    const coordinates = await readCurrentCoordinates();
    if (coordinates) {
      setCurrent(coordinates);
      setSaved(await saveCoordinates(coordinates, new Date()));
    } else {
      setLocateFailed(true);
    }
    setLocating(false);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [stored, status] = await Promise.all([loadSavedCoordinates(), getLocationPermission()]);
      if (cancelled) {
        return;
      }
      setSaved(stored);
      setPermission(status);
      setReady(true);
      if (status === 'granted') {
        // Already allowed on an earlier visit: one reading, no prompt.
        setLocating(true);
        const coordinates = await readCurrentCoordinates();
        if (cancelled) {
          return;
        }
        if (coordinates) {
          setCurrent(coordinates);
          setSaved(await saveCoordinates(coordinates, new Date()));
        } else {
          setLocateFailed(true);
        }
        setLocating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const allowAndLocate = async () => {
    const status = await requestLocationPermission();
    setPermission(status);
    if (status === 'granted') {
      await locate();
    }
  };

  return { ready, permission, current, saved, locating, locateFailed, allowAndLocate, locate };
}

export interface CompassState {
  status: 'starting' | 'active' | 'unavailable';
  heading: HeadingReading | null;
}

/**
 * Compass readings while the Qibla screen is on screen. The sensor is stopped
 * when the user leaves the tab. `restartKey` restarts it, which is needed
 * after location permission is granted so iOS can report true north.
 */
export function useCompass(restartKey: string): CompassState {
  const [state, setState] = useState<CompassState>({ status: 'starting', heading: null });

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      let stop: (() => void) | null = null;
      let received = false;
      // Referenced so the sensor restarts when the key changes.
      void restartKey;

      setState({ status: 'starting', heading: null });
      const timer = setTimeout(() => {
        if (!cancelled && !received) {
          setState({ status: 'unavailable', heading: null });
        }
      }, HEADING_TIMEOUT_MS);

      void watchHeading((reading) => {
        if (cancelled) {
          return;
        }
        received = true;
        const rounded = { ...reading, degrees: Math.round(reading.degrees) % 360 };
        setState((previous) =>
          previous.status === 'active' &&
          previous.heading?.degrees === rounded.degrees &&
          previous.heading.accuracy === rounded.accuracy &&
          previous.heading.reference === rounded.reference
            ? previous
            : { status: 'active', heading: rounded },
        );
      }).then((unsubscribe) => {
        if (cancelled) {
          unsubscribe?.();
          return;
        }
        if (!unsubscribe) {
          clearTimeout(timer);
          setState({ status: 'unavailable', heading: null });
          return;
        }
        stop = unsubscribe;
      });

      return () => {
        cancelled = true;
        clearTimeout(timer);
        stop?.();
      };
    }, [restartKey]),
  );

  return state;
}

/** Follows the iOS Reduce Motion setting. */
export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!cancelled) {
          setReduceMotion(enabled);
        }
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  return reduceMotion;
}

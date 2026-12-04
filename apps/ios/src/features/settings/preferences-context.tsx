import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { Appearance, Platform } from 'react-native';

import { DEFAULT_PREFERENCES, parsePreferences, type Preferences } from './preferences';

const STORAGE_KEY = 'alfalaah.preferences.v1';

interface PreferencesContextValue {
  preferences: Preferences;
  /** False until stored preferences have been read from the device. */
  isLoaded: boolean;
  setPreference: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function applyAppearance(appearance: Preferences['appearance']): void {
  // Native controls such as the tab bar and alerts only follow the native
  // interface style, so the choice is applied there as well as in the theme.
  if (Platform.OS === 'ios') {
    Appearance.setColorScheme(appearance === 'system' ? 'unspecified' : appearance);
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (cancelled) {
          return;
        }
        const stored = parsePreferences(raw);
        setPreferences(stored);
        applyAppearance(stored.appearance);
      })
      .catch(() => {
        // Unreadable storage: keep the defaults.
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setPreference: PreferencesContextValue['setPreference'] = (key, value) => {
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    if (key === 'appearance') {
      applyAppearance(next.appearance);
    }
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {
      // The choice still applies for this session if it cannot be saved.
    });
  };

  return (
    <PreferencesContext value={{ preferences, isLoaded, setPreference }}>
      {children}
    </PreferencesContext>
  );
}

export function usePreferences(): PreferencesContextValue {
  const value = use(PreferencesContext);
  if (!value) {
    throw new Error('usePreferences must be used inside PreferencesProvider');
  }
  return value;
}

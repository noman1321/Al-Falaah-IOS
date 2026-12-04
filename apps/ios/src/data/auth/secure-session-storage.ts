import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { SessionStorage } from './session-manager';

const KEY = 'alfalaah.admin.session.v1';

const OPTIONS: SecureStore.SecureStoreOptions = {
  // Readable only while the iPhone is unlocked, and never copied to another
  // device through a backup or iCloud Keychain.
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** The admin session in the iOS Keychain. */
const keychainStorage: SessionStorage = {
  load: () => SecureStore.getItemAsync(KEY, OPTIONS),
  save: (value) => SecureStore.setItemAsync(KEY, value, OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTIONS),
};

/**
 * The browser preview has no Keychain. The session is kept in memory only, so
 * it is never written to browser storage and ends when the page is reloaded.
 */
function createMemoryStorage(): SessionStorage {
  let stored: string | null = null;
  return {
    load: () => Promise.resolve(stored),
    save: (value) => {
      stored = value;
      return Promise.resolve();
    },
    clear: () => {
      stored = null;
      return Promise.resolve();
    },
  };
}

export const adminSessionStorage: SessionStorage =
  Platform.OS === 'web' ? createMemoryStorage() : keychainStorage;

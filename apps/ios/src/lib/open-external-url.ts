import { Alert, Linking } from 'react-native';

import { toSafeExternalUrl } from './external-url';

/**
 * Opens a link through iOS. An https link to YouTube or Instagram opens the
 * installed app when there is one and Safari otherwise.
 */
export async function openExternalUrl(url: string | null | undefined): Promise<void> {
  const safe = toSafeExternalUrl(url);
  if (!safe) {
    Alert.alert('Link unavailable', 'This link is missing or not valid.');
    return;
  }
  try {
    await Linking.openURL(safe);
  } catch {
    Alert.alert('Could not open link', 'Nothing on this iPhone can open this link.');
  }
}

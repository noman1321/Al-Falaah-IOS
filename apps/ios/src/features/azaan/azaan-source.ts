/**
 * Where the Azaan recording comes from.
 *
 * The recording is bundled with the app at `assets/audio/azaan.mp3`, so it
 * plays without a connection. It must be one the masjid has the right to use.
 * To change it, replace that file and make a new build.
 *
 * With `BUNDLED_RECORDING` set to null the app falls back to a hosted file:
 * set `EXPO_PUBLIC_AZAAN_AUDIO_URL` to its https address (needs a connection
 * to play). With neither, the app says no recording has been added.
 */

import { toSafeExternalUrl } from '@/lib/external-url';

// Metro turns the file into an asset number that expo-audio can load.
const BUNDLED_RECORDING: number | null = require('../../../assets/audio/azaan.mp3');

function readHostedRecording(): string | null {
  const url = toSafeExternalUrl(process.env.EXPO_PUBLIC_AZAAN_AUDIO_URL);
  return url && url.toLowerCase().startsWith('https://') ? url : null;
}

export type AzaanRecording = { kind: 'bundled'; source: number } | { kind: 'hosted'; source: string };

export function getAzaanRecording(): AzaanRecording | null {
  if (BUNDLED_RECORDING !== null) {
    return { kind: 'bundled', source: BUNDLED_RECORDING };
  }
  const hosted = readHostedRecording();
  return hosted ? { kind: 'hosted', source: hosted } : null;
}

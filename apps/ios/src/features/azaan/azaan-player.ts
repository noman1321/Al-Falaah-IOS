/**
 * Plays the Azaan recording. One player for the whole app, so the Azaan tab
 * and the automatic start at Azaan time can never play over each other.
 *
 * What iOS allows, and what this does:
 * - Playback starts only while the app is open (a tap, or Azaan time arriving
 *   with the app in the foreground). Nothing here can start audio from a
 *   closed or suspended app.
 * - It plays once and stops at the end of the recording.
 * - If a call, Siri or another app interrupts it, it stops and does not
 *   resume by itself.
 * - An automatic start respects the iPhone's silent switch and stops when the
 *   screen locks or the app is left. A tap on Play ignores the silent switch,
 *   because the user asked for sound, and may continue if the screen locks.
 */

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { getAzaanRecording } from './azaan-source';

export type AzaanStartedBy = 'user' | 'auto';

export interface AzaanPlayback {
  /** `unavailable` means no recording has been added to the app. */
  status: 'unavailable' | 'idle' | 'starting' | 'playing' | 'error';
  startedBy: AzaanStartedBy | null;
  positionSeconds: number;
  durationSeconds: number | null;
}

const recording = getAzaanRecording();

let state: AzaanPlayback = {
  status: recording ? 'idle' : 'unavailable',
  startedBy: null,
  positionSeconds: 0,
  durationSeconds: null,
};
const listeners = new Set<() => void>();

let player: AudioPlayer | null = null;
/** True once the current run has moved past its first moment, so a later pause is an interruption. */
let hasStarted = false;

function setState(next: Partial<AzaanPlayback>): void {
  state = { ...state, ...next };
  for (const listener of listeners) {
    listener();
  }
}

/** A recording that has not produced sound after this long is reported as failed. */
const START_TIMEOUT_MS = 15_000;
let startTimer: ReturnType<typeof setTimeout> | null = null;

function clearStartTimer(): void {
  if (startTimer !== null) {
    clearTimeout(startTimer);
    startTimer = null;
  }
}

function reset(status: 'idle' | 'error'): void {
  hasStarted = false;
  clearStartTimer();
  try {
    player?.pause();
    void player?.seekTo(0).catch(() => undefined);
  } catch {
    // The player is already gone or was never loaded.
  }
  setState({ status, startedBy: null, positionSeconds: 0 });
}

function handleStatus(status: AudioStatus): void {
  if (state.status !== 'starting' && state.status !== 'playing') {
    // iOS resumes a player it paused when the app left the screen. This app
    // has already stopped by then, so keep it stopped.
    if (status.playing) {
      try {
        player?.pause();
      } catch {
        // The player is already gone.
      }
    }
    return;
  }
  const duration = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : null;

  if (status.didJustFinish) {
    reset('idle');
    return;
  }
  if (status.playing) {
    // Sound has begun only once the position moves. A player can report
    // "playing" as soon as play is requested and "not playing" again while it
    // loads, which must not be mistaken for an interruption.
    if (status.currentTime > 0) {
      hasStarted = true;
      clearStartTimer();
      setState({ status: 'playing', positionSeconds: status.currentTime, durationSeconds: duration });
    }
    return;
  }
  if (hasStarted && !status.isBuffering) {
    // Paused by something other than this app: a call, Siri, another app's
    // audio or unplugged headphones. Stop instead of resuming unexpectedly.
    reset('idle');
  }
}

function ensurePlayer(): AudioPlayer | null {
  if (!recording) {
    return null;
  }
  if (!player) {
    player = createAudioPlayer(recording.source, { updateInterval: 500 });
    player.loop = false;
    player.addListener('playbackStatusUpdate', handleStatus);
  }
  return player;
}

/** Starts the Azaan from the beginning. Returns false when it could not start. */
export async function playAzaan(startedBy: AzaanStartedBy): Promise<boolean> {
  if (!recording) {
    return false;
  }
  if (state.status === 'starting' || state.status === 'playing') {
    return true;
  }
  setState({ status: 'starting', startedBy, positionSeconds: 0 });
  hasStarted = false;
  try {
    // iOS rejects background playback together with following the silent
    // switch, so only a tap on Play may carry on after the screen locks.
    const byUser = startedBy === 'user';
    await setAudioModeAsync({
      playsInSilentMode: byUser,
      interruptionMode: 'doNotMix',
      shouldPlayInBackground: byUser,
      allowsRecording: false,
    });
    const active = ensurePlayer();
    if (!active) {
      reset('error');
      return false;
    }
    await active.seekTo(0);
    // Stop may have been pressed while the audio session was being set up.
    if (getSnapshot().status !== 'starting') {
      return false;
    }
    active.play();
    clearStartTimer();
    startTimer = setTimeout(() => {
      if (getSnapshot().status === 'starting') {
        reset('error');
      }
    }, START_TIMEOUT_MS);
    return true;
  } catch {
    reset('error');
    return false;
  }
}

export function stopAzaan(): void {
  if (state.status === 'starting' || state.status === 'playing') {
    reset('idle');
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AzaanPlayback {
  return state;
}

export function useAzaanPlayback(): AzaanPlayback {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export const azaanRecordingKind = recording?.kind ?? null;

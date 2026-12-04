import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * The current time, refreshed every `intervalMs` while the app is active.
 *
 * iOS suspends JavaScript timers in the background, so the timer is stopped
 * when the app leaves the foreground and the time is re-read immediately on
 * resume. Anything derived from this value is therefore recalculated on
 * resume instead of relying on a timer that kept running.
 */
export function useNow(intervalMs: number = 1000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const start = () => {
      if (timer === null) {
        timer = setInterval(() => setNow(new Date()), intervalMs);
      }
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    if (AppState.currentState !== 'background') {
      start();
    }
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        setNow(new Date());
        start();
      } else if (next === 'background') {
        stop();
      }
    });

    return () => {
      stop();
      subscription.remove();
    };
  }, [intervalMs]);

  return now;
}

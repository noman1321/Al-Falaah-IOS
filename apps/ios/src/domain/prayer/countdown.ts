export interface CountdownParts {
  totalSeconds: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** True once the target has been reached. */
  isDone: boolean;
}

/** Time remaining from `now` until `target`. Never negative. */
export function getCountdownParts(target: Date, now: Date): CountdownParts {
  const remainingMs = target.getTime() - now.getTime();
  const totalSeconds = remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000);
  return {
    totalSeconds,
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    isDone: totalSeconds === 0,
  };
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** `1:05:09` when an hour or more remains, otherwise `05:09`. */
export function formatCountdown(parts: CountdownParts): string {
  if (parts.hours > 0) {
    return `${parts.hours}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
  }
  return `${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
}

function plural(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? '' : 's'}`;
}

/** Spoken form for VoiceOver, for example `1 hour 5 minutes`. */
export function describeCountdown(parts: CountdownParts): string {
  if (parts.isDone) {
    return 'now';
  }
  if (parts.hours > 0) {
    return parts.minutes > 0
      ? `${plural(parts.hours, 'hour')} ${plural(parts.minutes, 'minute')}`
      : plural(parts.hours, 'hour');
  }
  if (parts.minutes > 0) {
    return plural(parts.minutes, 'minute');
  }
  return plural(parts.seconds, 'second');
}

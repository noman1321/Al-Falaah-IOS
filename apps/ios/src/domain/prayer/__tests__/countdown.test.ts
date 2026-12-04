import { describeCountdown, formatCountdown, getCountdownParts } from '../countdown';

const target = new Date('2026-12-03T08:00:00Z');

function before(seconds: number, extraMs = 0): Date {
  return new Date(target.getTime() - seconds * 1000 - extraMs);
}

describe('getCountdownParts', () => {
  it('splits the remaining time into hours, minutes and seconds', () => {
    expect(getCountdownParts(target, before(3909))).toEqual({
      totalSeconds: 3909,
      hours: 1,
      minutes: 5,
      seconds: 9,
      isDone: false,
    });
  });

  it('rounds partial seconds up so it reaches zero exactly at the target', () => {
    expect(getCountdownParts(target, before(0, 400)).totalSeconds).toBe(1);
    expect(getCountdownParts(target, target).totalSeconds).toBe(0);
  });

  it('never goes negative once the target has passed', () => {
    const parts = getCountdownParts(target, new Date(target.getTime() + 60_000));
    expect(parts).toMatchObject({ totalSeconds: 0, isDone: true });
  });

  it('handles countdowns longer than a day', () => {
    expect(getCountdownParts(target, before(90_000)).hours).toBe(25);
  });
});

describe('formatCountdown', () => {
  it('shows hours only when at least an hour remains', () => {
    expect(formatCountdown(getCountdownParts(target, before(3909)))).toBe('1:05:09');
    expect(formatCountdown(getCountdownParts(target, before(309)))).toBe('05:09');
    expect(formatCountdown(getCountdownParts(target, before(9)))).toBe('00:09');
    expect(formatCountdown(getCountdownParts(target, target))).toBe('00:00');
  });
});

describe('describeCountdown', () => {
  it('produces a spoken description', () => {
    expect(describeCountdown(getCountdownParts(target, before(3909)))).toBe('1 hour 5 minutes');
    expect(describeCountdown(getCountdownParts(target, before(7200)))).toBe('2 hours');
    expect(describeCountdown(getCountdownParts(target, before(60)))).toBe('1 minute');
    expect(describeCountdown(getCountdownParts(target, before(45)))).toBe('45 seconds');
    expect(describeCountdown(getCountdownParts(target, target))).toBe('now');
  });
});

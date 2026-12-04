import { getNextRamadanMoment, getRamadanDayForToday, type RamadanDay } from '../next-moment';

/** Test-only values, not masjid timings. */
const days: RamadanDay[] = [
  { ramadanDay: 1, date: '2027-02-08', sehriEndTime: '05:40', iftarTime: '18:35' },
  { ramadanDay: 2, date: '2027-02-09', sehriEndTime: '05:39', iftarTime: '18:36' },
  // Day 3 is deliberately missing.
  { ramadanDay: 4, date: '2027-02-11', sehriEndTime: '05:38', iftarTime: '18:37' },
];

function ist(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+05:30`);
}

describe('getNextRamadanMoment', () => {
  it('returns Sehri before dawn', () => {
    const next = getNextRamadanMoment(days, ist('2027-02-08', '04:00'));
    expect(next).toMatchObject({ kind: 'sehri', label: 'Sehri ends', time: '05:40' });
    expect(next?.day.ramadanDay).toBe(1);
  });

  it('returns Iftar after Sehri has ended', () => {
    const next = getNextRamadanMoment(days, ist('2027-02-08', '12:00'));
    expect(next).toMatchObject({ kind: 'iftar', label: 'Iftar', time: '18:35' });
  });

  it('crosses from one Ramadan day to the next after Iftar', () => {
    const next = getNextRamadanMoment(days, ist('2027-02-08', '19:00'));
    expect(next).toMatchObject({ kind: 'sehri', time: '05:39' });
    expect(next?.day.ramadanDay).toBe(2);
  });

  it('skips a missing day instead of inventing times', () => {
    const next = getNextRamadanMoment(days, ist('2027-02-09', '19:00'));
    expect(next?.day.ramadanDay).toBe(4);
    expect(next?.at.toISOString()).toBe('2027-02-11T00:08:00.000Z');
  });

  it('uses updated times on the next call', () => {
    const changed = [{ ...days[0]!, iftarTime: '18:40' }];
    expect(getNextRamadanMoment(changed, ist('2027-02-08', '12:00'))?.time).toBe('18:40');
  });

  it('returns null with no schedule or when Ramadan is over', () => {
    expect(getNextRamadanMoment([], ist('2027-02-08', '12:00'))).toBeNull();
    expect(getNextRamadanMoment(days, ist('2027-02-11', '19:00'))).toBeNull();
  });
});

describe('getRamadanDayForToday', () => {
  it('finds today by the masjid date', () => {
    expect(getRamadanDayForToday(days, ist('2027-02-09', '00:05'))?.ramadanDay).toBe(2);
  });

  it('returns null on a missing day', () => {
    expect(getRamadanDayForToday(days, ist('2027-02-10', '12:00'))).toBeNull();
  });
});

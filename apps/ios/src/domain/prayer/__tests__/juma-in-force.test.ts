import { getJumaEffectiveDate } from '../juma-in-force';

const THURSDAY = '2026-12-03';
const FRIDAY = '2026-12-04';
const NEXT_FRIDAY = '2026-12-11';

describe('getJumaEffectiveDate', () => {
  it('applies an entry from its effective date to later Fridays', () => {
    expect(getJumaEffectiveDate([THURSDAY], FRIDAY)).toBe(THURSDAY);
    expect(getJumaEffectiveDate([THURSDAY], NEXT_FRIDAY)).toBe(THURSDAY);
    expect(getJumaEffectiveDate([THURSDAY], '2027-06-04')).toBe(THURSDAY);
  });

  it('applies an entry on the Friday it takes effect', () => {
    expect(getJumaEffectiveDate([FRIDAY], FRIDAY)).toBe(FRIDAY);
  });

  it('gives nothing before the first entry takes effect', () => {
    expect(getJumaEffectiveDate([NEXT_FRIDAY], FRIDAY)).toBeNull();
    expect(getJumaEffectiveDate([], FRIDAY)).toBeNull();
  });

  it('lets a newer entry take over from its own effective date', () => {
    const dates = [NEXT_FRIDAY, THURSDAY, '2026-06-05'];
    expect(getJumaEffectiveDate(dates, FRIDAY)).toBe(THURSDAY);
    expect(getJumaEffectiveDate(dates, NEXT_FRIDAY)).toBe(NEXT_FRIDAY);
    expect(getJumaEffectiveDate(dates, '2026-12-18')).toBe(NEXT_FRIDAY);
    expect(getJumaEffectiveDate(dates, '2026-11-27')).toBe('2026-06-05');
  });

  it('gives nothing on any other weekday', () => {
    for (const date of ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) {
      expect(getJumaEffectiveDate([THURSDAY], date)).toBeNull();
    }
  });

  it('ignores effective dates that cannot be read', () => {
    expect(getJumaEffectiveDate(['', 'soon', '2026-13-01', THURSDAY], FRIDAY)).toBe(THURSDAY);
    expect(getJumaEffectiveDate([THURSDAY], 'not-a-date')).toBeNull();
  });
});

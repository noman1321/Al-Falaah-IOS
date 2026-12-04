import { formatHijriDate, getHijriMonthName, HIJRI_MONTH_OPTIONS } from '../../hijri/months';
import { formatInstant } from '../../time/zoned';
import { describeAuditEntry, formatAuditData } from '../audit';
import {
  buildJumaForm,
  buildPeriodForm,
  buildPrayerForm,
  buildRamadanForm,
  checkRange,
  layoutRamadanDays,
  readDecimal,
  readInteger,
  readJumaForm,
  readPeriodForm,
  readPrayerForm,
  readRamadanForm,
  textOrNull,
} from '../forms';
import { checkNewPassword } from '../password';
import {
  formatTimeInput,
  joinTimeInput,
  parseTimeInput,
  previewTimeInput,
  readOptionalTime,
  splitTimeInput,
  toTimeInput,
} from '../time-input';

describe('time input', () => {
  it('inserts the colon while typing', () => {
    expect(formatTimeInput('')).toBe('');
    expect(formatTimeInput('5')).toBe('5');
    expect(formatTimeInput('05')).toBe('05');
    expect(formatTimeInput('051')).toBe('05:1');
    expect(formatTimeInput('0515')).toBe('05:15');
    expect(formatTimeInput('05:15')).toBe('05:15');
    expect(formatTimeInput('051599')).toBe('05:15');
    expect(formatTimeInput('5.15pm')).toBe('51:5');
  });

  it('lets a digit be deleted across the colon', () => {
    // "05:1" with the "1" deleted arrives as "05:".
    expect(formatTimeInput('05:')).toBe('05');
  });

  it('parses complete times and rejects impossible ones', () => {
    expect(parseTimeInput('')).toEqual({ kind: 'empty' });
    expect(parseTimeInput('   ')).toEqual({ kind: 'empty' });
    expect(parseTimeInput('05:15')).toEqual({ kind: 'valid', time: '05:15' });
    expect(parseTimeInput('5:15')).toEqual({ kind: 'valid', time: '05:15' });
    expect(parseTimeInput('1840')).toEqual({ kind: 'valid', time: '18:40' });
    expect(parseTimeInput('00:00')).toEqual({ kind: 'valid', time: '00:00' });
    expect(parseTimeInput('24:00')).toEqual({ kind: 'invalid' });
    expect(parseTimeInput('12:60')).toEqual({ kind: 'invalid' });
    expect(parseTimeInput('05:1')).toEqual({ kind: 'invalid' });
    expect(parseTimeInput('5')).toEqual({ kind: 'invalid' });
  });

  it('shows the 12-hour reading so an AM/PM slip is visible', () => {
    expect(previewTimeInput('05:15')).toBe('5:15 AM');
    expect(previewTimeInput('17:15')).toBe('5:15 PM');
    expect(previewTimeInput('')).toBe('');
    expect(previewTimeInput('25:00')).toBeNull();
  });

  it('shows a stored time as 12-hour text with AM or PM', () => {
    expect(splitTimeInput('05:37')).toEqual({ text: '05:37', meridiem: 'AM' });
    expect(splitTimeInput('17:59')).toEqual({ text: '05:59', meridiem: 'PM' });
    expect(splitTimeInput('12:55')).toEqual({ text: '12:55', meridiem: 'PM' });
    expect(splitTimeInput('00:10')).toEqual({ text: '12:10', meridiem: 'AM' });
    expect(splitTimeInput('')).toEqual({ text: '', meridiem: 'AM' });
    expect(splitTimeInput('', 'PM')).toEqual({ text: '', meridiem: 'PM' });
    expect(splitTimeInput('05:1', 'PM')).toEqual({ text: '05:1', meridiem: 'PM' });
  });

  it('turns the typed time and AM/PM into the 24-hour value that is sent', () => {
    expect(joinTimeInput({ text: '05:37', meridiem: 'AM' })).toBe('05:37');
    expect(joinTimeInput({ text: '05:59', meridiem: 'PM' })).toBe('17:59');
    expect(joinTimeInput({ text: '12:55', meridiem: 'PM' })).toBe('12:55');
    expect(joinTimeInput({ text: '12:10', meridiem: 'AM' })).toBe('00:10');
    expect(joinTimeInput({ text: '01:44', meridiem: 'AM' })).toBe('01:44');
    expect(joinTimeInput({ text: '', meridiem: 'PM' })).toBe('');
  });

  it('keeps a time typed in 24-hour form whatever AM/PM says', () => {
    expect(joinTimeInput({ text: '18:40', meridiem: 'AM' })).toBe('18:40');
    expect(joinTimeInput({ text: '00:30', meridiem: 'PM' })).toBe('00:30');
  });

  it('never turns unfinished or impossible text into a time', () => {
    for (const text of ['5', '05', '05:1', '25:00', '05:75']) {
      const joined = joinTimeInput({ text, meridiem: 'PM' });
      expect(joined).toBe(text);
      expect(readOptionalTime(joined)).toBeUndefined();
    }
  });

  it('round-trips every minute of the day', () => {
    for (let minutes = 0; minutes < 24 * 60; minutes += 1) {
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      expect(joinTimeInput(splitTimeInput(time))).toBe(time);
    }
  });

  it('converts stored times to field text and back', () => {
    expect(toTimeInput('05:15:00')).toBe('05:15');
    expect(toTimeInput('18:40')).toBe('18:40');
    expect(toTimeInput(null)).toBe('');
    expect(toTimeInput('nonsense')).toBe('');
    expect(readOptionalTime('')).toBeNull();
    expect(readOptionalTime('05:15')).toBe('05:15');
    expect(readOptionalTime('05:1')).toBeUndefined();
  });
});

describe('prayer form', () => {
  const published = [
    { prayer_name: 'fajr' as const, azaan_time: '05:15:00', jamaat_time: '05:30:00', qaza_time: '06:40:00' },
    { prayer_name: 'isha' as const, azaan_time: '20:00:00', jamaat_time: '20:15:00', qaza_time: null },
  ];
  const draft = [{ prayer_name: 'fajr' as const, azaan_time: '05:20:00', jamaat_time: '05:35:00', qaza_time: null }];

  it('starts from the draft where there is one, otherwise from what is published', () => {
    const form = buildPrayerForm(draft, published);
    expect(form.fajr).toEqual({ azaan: '05:20', jamaat: '05:35', qaza: '' });
    expect(form.isha).toEqual({ azaan: '20:00', jamaat: '20:15', qaza: '' });
    expect(form.asr).toEqual({ azaan: '', jamaat: '', qaza: '' });
  });

  it('sends only prayers with a time, in prayer order', () => {
    const form = buildPrayerForm([], []);
    form.maghrib = { azaan: '', jamaat: '18:10', qaza: '' };
    form.fajr = { azaan: '05:15', jamaat: '05:30', qaza: '' };
    expect(readPrayerForm(form, [])).toEqual({
      ok: true,
      value: [
        { prayer_name: 'fajr', azaan_time: '05:15', jamaat_time: '05:30', qaza_time: null },
        { prayer_name: 'maghrib', azaan_time: null, jamaat_time: '18:10', qaza_time: null },
      ],
    });
  });

  it('sends a cleared prayer when it was saved before, so the times are removed', () => {
    const form = buildPrayerForm([], published);
    form.isha = { azaan: '', jamaat: '', qaza: '' };
    const result = readPrayerForm(form, ['fajr', 'isha']);
    expect(result.ok && result.value.find((row) => row.prayer_name === 'isha')).toEqual({
      prayer_name: 'isha',
      azaan_time: null,
      jamaat_time: null,
      qaza_time: null,
    });
  });

  it('stops on an unreadable time and names the field', () => {
    const form = buildPrayerForm([], []);
    form.asr = { azaan: '16:', jamaat: '', qaza: '' };
    const result = readPrayerForm(form, []);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('Asr Azaan');
  });

  it('refuses an empty form', () => {
    expect(readPrayerForm(buildPrayerForm([], []), []).ok).toBe(false);
  });
});

describe('Juma form', () => {
  it('round-trips one or two Juma slots', () => {
    const form = buildJumaForm([
      { slot_number: 2, azaan_time: null, jamaat_time: '14:00:00' },
      { slot_number: 1, azaan_time: '12:45:00', jamaat_time: '13:15:00' },
    ]);
    expect(form).toEqual({ first: { azaan: '12:45', jamaat: '13:15' }, second: { azaan: '', jamaat: '14:00' } });
    expect(readJumaForm(form)).toEqual({
      ok: true,
      value: [
        { slot_number: 1, azaan_time: '12:45', jamaat_time: '13:15' },
        { slot_number: 2, azaan_time: null, jamaat_time: '14:00' },
      ],
    });
  });

  it('leaves out Juma 2 when it is empty', () => {
    const form = buildJumaForm([{ slot_number: 1, azaan_time: null, jamaat_time: '13:15:00' }]);
    expect(readJumaForm(form)).toEqual({
      ok: true,
      value: [{ slot_number: 1, azaan_time: null, jamaat_time: '13:15' }],
    });
  });

  it("requires Juma 1 Jama'at and a complete Juma 2", () => {
    expect(readJumaForm(buildJumaForm([])).ok).toBe(false);
    const halfSecond = { first: { azaan: '', jamaat: '13:15' }, second: { azaan: '13:45', jamaat: '' } };
    const result = readJumaForm(halfSecond);
    expect(!result.ok && result.message).toContain('Juma 2');
  });
});

describe('period form', () => {
  it('uses the draft as the complete set when one exists', () => {
    const form = buildPeriodForm(
      [{ period_name: 'zawaal', start_time: '12:20:00', end_time: '12:35:00', description: null }],
      [{ period_name: 'tulu', start_time: '06:50:00', end_time: null, description: 'Sunrise' }],
    );
    expect(form.zawaal.start).toBe('12:20');
    expect(form.tulu.start).toBe('');
  });

  it('sends periods that have a start time and trims descriptions', () => {
    const form = buildPeriodForm([], []);
    form.tulu = { start: '06:50', end: '', description: '  Sunrise  ' };
    form.zawaal = { start: '12:20', end: '12:35', description: '' };
    expect(readPeriodForm(form)).toEqual({
      ok: true,
      value: [
        { period_name: 'tulu', start_time: '06:50', end_time: null, description: 'Sunrise' },
        { period_name: 'zawaal', start_time: '12:20', end_time: '12:35', description: null },
      ],
    });
  });

  it('refuses details without a start time, and an empty form', () => {
    const form = buildPeriodForm([], []);
    form.gurub = { start: '', end: '18:05', description: '' };
    const result = readPeriodForm(form);
    expect(!result.ok && result.message).toContain('Gurub');
    expect(readPeriodForm(buildPeriodForm([], [])).ok).toBe(false);
  });
});

describe('Ramadan form', () => {
  it('lays out consecutive days and keeps typed times by Ramadan day', () => {
    const typed = [{ ramadanDay: 2, date: '2027-02-09', sehri: '05:30', iftar: '18:40' }];
    const rows = layoutRamadanDays('2027-02-27', 30, typed);
    expect(rows).toHaveLength(30);
    expect(rows[0]).toEqual({ ramadanDay: 1, date: '2027-02-27', sehri: '', iftar: '' });
    expect(rows[1]).toEqual({ ramadanDay: 2, date: '2027-02-28', sehri: '05:30', iftar: '18:40' });
    expect(rows[2]?.date).toBe('2027-03-01');
    expect(rows[29]).toMatchObject({ ramadanDay: 30, date: '2027-03-28' });
    expect(layoutRamadanDays('2027-02-27', 29, rows)).toHaveLength(29);
  });

  it('ignores an invalid first day and limits the length to 30', () => {
    const rows = [{ ramadanDay: 1, date: '2027-02-27', sehri: '', iftar: '' }];
    expect(layoutRamadanDays('not-a-date', 30, rows)).toBe(rows);
    expect(layoutRamadanDays('2027-02-27', 45, [])).toHaveLength(30);
  });

  it('sorts loaded days and needs both times on every day when saving', () => {
    const rows = buildRamadanForm([
      { ramadan_day: 2, gregorian_date: '2027-02-28', sehri_end_time: '05:29:00', iftar_time: '18:41:00' },
      { ramadan_day: 1, gregorian_date: '2027-02-27', sehri_end_time: '05:30:00', iftar_time: '18:40:00' },
    ]);
    expect(rows.map((row) => row.ramadanDay)).toEqual([1, 2]);
    expect(readRamadanForm(rows)).toEqual({
      ok: true,
      value: [
        { ramadan_day: 1, gregorian_date: '2027-02-27', sehri_end_time: '05:30', iftar_time: '18:40' },
        { ramadan_day: 2, gregorian_date: '2027-02-28', sehri_end_time: '05:29', iftar_time: '18:41' },
      ],
    });

    const missing = readRamadanForm([{ ...rows[0]!, iftar: '' }]);
    expect(!missing.ok && missing.message).toContain('Day 1 Iftar');
    expect(readRamadanForm([]).ok).toBe(false);
  });
});

describe('small form helpers', () => {
  it('checks a date range against the backend limit', () => {
    expect(checkRange('2026-12-01', '2026-12-31')).toBeNull();
    expect(checkRange('2026-12-01', '2026-12-01')).toBeNull();
    expect(checkRange('2026-12-01', '2027-01-31')).toBeNull();
    expect(checkRange('2026-12-01', '2027-02-01')).toContain('62');
    expect(checkRange('2026-12-02', '2026-12-01')).toContain('on or after');
    expect(checkRange(null, '2026-12-01')).toContain('Choose');
  });

  it('reads numbers strictly', () => {
    expect(readInteger('14', 1, 30)).toBe(14);
    expect(readInteger(' 14 ', 1, 30)).toBe(14);
    expect(readInteger('31', 1, 30)).toBeNull();
    expect(readInteger('1.5', 1, 30)).toBeNull();
    expect(readInteger('', 1, 30)).toBeNull();
    expect(readDecimal('19.0760', -90, 90)).toBe(19.076);
    expect(readDecimal('-72.5', -180, 180)).toBe(-72.5);
    expect(readDecimal('91', -90, 90)).toBeNull();
    expect(readDecimal('19,07', -90, 90)).toBeNull();
  });

  it('turns blank text into null', () => {
    expect(textOrNull('   ')).toBeNull();
    expect(textOrNull('  hello ')).toBe('hello');
  });

  it('checks a new password', () => {
    expect(checkNewPassword('short', 'short')).toContain('12');
    expect(checkNewPassword('a-long-enough-password', 'a-different-password')).toContain('match');
    expect(checkNewPassword('x'.repeat(73), 'x'.repeat(73))).toContain('72');
    expect(checkNewPassword('a-long-enough-password', 'a-long-enough-password')).toBeNull();
  });
});

describe('Hijri month names', () => {
  it('matches the backend spelling and numbering', () => {
    expect(HIJRI_MONTH_OPTIONS).toHaveLength(12);
    expect(getHijriMonthName(1)).toBe('Muharram');
    expect(getHijriMonthName(9)).toBe('Ramadan');
    expect(getHijriMonthName(12)).toBe('Dhu al-Hijjah');
    expect(getHijriMonthName(13)).toBe('');
    expect(getHijriMonthName(null)).toBe('');
    expect(formatHijriDate(14, 9)).toBe('14 Ramadan');
    expect(formatHijriDate(1, 10, 1448)).toBe('1 Shawwal 1448 AH');
  });
});

describe('change history', () => {
  it('describes entries in plain language', () => {
    expect(describeAuditEntry({ action: 'publish', entity_type: 'prayer_schedule', entity_id: '2026-12-04' })).toBe(
      'Published prayer timings (2026-12-04)',
    );
    expect(describeAuditEntry({ action: 'update', entity_type: 'announcement', entity_id: 'a-uuid' })).toBe(
      'Updated announcement',
    );
    expect(describeAuditEntry({ action: 'archive', entity_type: 'new_thing', entity_id: '1' })).toBe('archive new thing');
  });

  it('formats recorded values', () => {
    expect(formatAuditData(null)).toBe('Nothing');
    expect(formatAuditData({ role: 'editor' })).toBe('{\n  "role": "editor"\n}');
    expect(formatAuditData('text')).toBe('text');
  });
});

describe('formatInstant', () => {
  it('shows the masjid wall-clock time, not UTC or the device zone', () => {
    // 19:00 UTC on 30 November is 00:30 on 1 December in Mumbai.
    expect(formatInstant('2026-11-30T19:00:00Z')).toBe('1 Dec 2026, 12:30 AM');
    expect(formatInstant(new Date('2026-12-04T12:35:00Z'))).toBe('4 Dec 2026, 6:05 PM');
    expect(formatInstant('not a date')).toBeNull();
  });
});

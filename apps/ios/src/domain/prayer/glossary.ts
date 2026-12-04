import type { PeriodName } from '@/domain/prayer/types';

/**
 * Plain meanings of the timetable terms, as supplied for the masjid.
 *
 * These are short definitions only. Detailed rulings are deliberately left
 * out: where the committee publishes its own description for a period, that
 * text is shown instead of the meaning below.
 */
export const PERIOD_MEANINGS: Record<PeriodName, string> = {
  tahajjud: 'Voluntary night prayer, offered after Isha and after sleeping, before Fajr.',
  tulu: 'Sunrise, as the sun begins to appear above the horizon. Salah is not offered during this time.',
  ishraq: 'Voluntary prayer offered after sunrise, once the sunrise period has passed.',
  zawaal: 'The sun is at its highest point, before it begins to decline. Salah is not offered during this time.',
  gurub: 'Sunset, as the sun goes below the horizon. Salah is not offered during this time.',
};

/** What the Qaza column of the timetable means. */
export const QAZA_MEANING =
  'Qaza is when the time for that prayer ends. A compulsory prayer not offered by then has to be made up afterwards. It is not a separate prayer.';

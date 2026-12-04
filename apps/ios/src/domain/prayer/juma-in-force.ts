import { isFriday, isValidLocalDate, type LocalDate } from '@/domain/time/zoned';

/**
 * Which published Juma entry applies on a date.
 *
 * A Juma entry applies from its effective date to every later Friday, until a
 * newer published entry takes effect. So the entry in force on a Friday is the
 * one with the latest effective date on or before that Friday.
 *
 * Returns that effective date, or null when the date is not a Friday or no
 * entry has taken effect yet.
 */
export function getJumaEffectiveDate(
  publishedEffectiveDates: readonly LocalDate[],
  date: LocalDate,
): LocalDate | null {
  if (!isValidLocalDate(date) || !isFriday(date)) {
    return null;
  }
  let latest: LocalDate | null = null;
  for (const candidate of publishedEffectiveDates) {
    // ISO dates sort the same way as text.
    if (isValidLocalDate(candidate) && candidate <= date && (latest === null || candidate > latest)) {
      latest = candidate;
    }
  }
  return latest;
}

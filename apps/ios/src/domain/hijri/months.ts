/**
 * Hijri month names as the app spells them, in admin forms and in the Hijri
 * date shown to worshippers (`umm-al-qura.ts`).
 */
export const HIJRI_MONTH_NAMES = [
  'Muharram',
  'Safar',
  'Rabi al-Awwal',
  'Rabi al-Thani',
  'Jumada al-Awwal',
  'Jumada al-Thani',
  'Rajab',
  "Sha'ban",
  'Ramadan',
  'Shawwal',
  "Dhu al-Qa'dah",
  'Dhu al-Hijjah',
] as const;

export const HIJRI_MONTH_OPTIONS = HIJRI_MONTH_NAMES.map((label, index) => ({ value: index + 1, label }));

/** Month number 1–12 → name. Empty string for anything else. */
export function getHijriMonthName(month: number | null | undefined): string {
  return typeof month === 'number' ? (HIJRI_MONTH_NAMES[month - 1] ?? '') : '';
}

/** `14 Ramadan` or `14 Ramadan 1448 AH`. */
export function formatHijriDate(day: number, month: number, year?: number | null): string {
  const base = `${day} ${getHijriMonthName(month)}`;
  return year ? `${base} ${year} AH` : base;
}

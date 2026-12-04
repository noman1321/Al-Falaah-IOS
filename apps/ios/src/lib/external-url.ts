/** Pure helpers for committee-entered links. No native code in this file. */

const ALLOWED_SCHEMES = ['https:', 'http:', 'mailto:', 'tel:'];

/**
 * Committee-entered links are opened only when they use a scheme the app
 * expects. Returns the trimmed URL, or null when it must not be opened.
 */
export function toSafeExternalUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) {
    return null;
  }
  const scheme = /^([a-z][a-z0-9+.-]*:)/i.exec(trimmed)?.[1]?.toLowerCase();
  return scheme && ALLOWED_SCHEMES.includes(scheme) ? trimmed : null;
}

export function toTelUrl(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/[^\d+]/g, '') ?? '';
  return digits.length >= 5 ? `tel:${digits}` : null;
}

export interface PhoneLink {
  /** The number as the committee wrote it. */
  label: string;
  url: string;
}

/**
 * The committee may enter more than one number in the phone field, separated
 * by a slash, comma or semicolon. Each usable number becomes its own link.
 */
export function toPhoneLinks(phone: string | null | undefined): PhoneLink[] {
  return (phone ?? '').split(/[/,;]/).flatMap((part) => {
    const label = part.trim();
    const url = toTelUrl(label);
    return url ? [{ label, url }] : [];
  });
}

export function toMailUrl(email: string | null | undefined): string | null {
  const trimmed = email?.trim() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? `mailto:${trimmed}` : null;
}

/**
 * The App Store "write a review" page for a numeric App Store ID, or null
 * when no valid ID is configured (the app has no listing yet).
 */
export function toAppStoreReviewUrl(appStoreId: string | null | undefined): string | null {
  const id = appStoreId?.trim().replace(/^id/i, '') ?? '';
  return /^\d{6,12}$/.test(id) ? `https://apps.apple.com/app/id${id}?action=write-review` : null;
}

export type ContactLink = { kind: 'email' | 'phone' | 'web'; url: string } | null;

/** Works out how a free-text contact (email, phone number or web address) can be opened. */
export function toContactLink(contact: string | null | undefined): ContactLink {
  const trimmed = contact?.trim() ?? '';
  if (!trimmed) {
    return null;
  }
  const mail = toMailUrl(trimmed);
  if (mail) {
    return { kind: 'email', url: mail };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { kind: 'web', url: trimmed };
  }
  if (/^\+?[\d\s()-]+$/.test(trimmed)) {
    const tel = toTelUrl(trimmed);
    return tel ? { kind: 'phone', url: tel } : null;
  }
  return null;
}

/** Apple Maps link for an address or coordinates. */
export function toMapsUrl(
  address: string | null | undefined,
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): string | null {
  const hasCoordinates =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude);
  const query = address?.trim();
  if (hasCoordinates) {
    const label = query ? `&q=${encodeURIComponent(query)}` : '';
    return `https://maps.apple.com/?ll=${latitude},${longitude}${label}`;
  }
  return query ? `https://maps.apple.com/?q=${encodeURIComponent(query)}` : null;
}

import {
  toAppStoreReviewUrl,
  toContactLink,
  toMailUrl,
  toMapsUrl,
  toPhoneLinks,
  toSafeExternalUrl,
  toTelUrl,
} from '../external-url';
import { PRIVACY_POLICY_URL, SUPPORT_URL } from '../site-links';

describe('website links', () => {
  it('are secure links the app is allowed to open', () => {
    for (const url of [PRIVACY_POLICY_URL, SUPPORT_URL]) {
      expect(url.startsWith('https://')).toBe(true);
      expect(toSafeExternalUrl(url)).toBe(url);
    }
    expect(PRIVACY_POLICY_URL).not.toBe(SUPPORT_URL);
  });
});

describe('toSafeExternalUrl', () => {
  it('allows web, mail and phone links', () => {
    expect(toSafeExternalUrl(' https://www.youtube.com/@example ')).toBe('https://www.youtube.com/@example');
    expect(toSafeExternalUrl('http://example.org')).toBe('http://example.org');
    expect(toSafeExternalUrl('mailto:info@example.org')).toBe('mailto:info@example.org');
    expect(toSafeExternalUrl('tel:+912200000000')).toBe('tel:+912200000000');
  });

  it('rejects other schemes and empty values', () => {
    expect(toSafeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(toSafeExternalUrl('file:///etc/passwd')).toBeNull();
    expect(toSafeExternalUrl('someapp://open')).toBeNull();
    expect(toSafeExternalUrl('www.example.org')).toBeNull();
    expect(toSafeExternalUrl('')).toBeNull();
    expect(toSafeExternalUrl(null)).toBeNull();
  });
});

describe('contact links', () => {
  it('builds a tel link from a formatted phone number', () => {
    expect(toTelUrl('+91 22 0000 0000')).toBe('tel:+912200000000');
    expect(toTelUrl('n/a')).toBeNull();
    expect(toTelUrl(null)).toBeNull();
  });

  it('gives each number in the phone field its own link', () => {
    expect(toPhoneLinks('80000 00001 / 90000 00002')).toEqual([
      { label: '80000 00001', url: 'tel:8000000001' },
      { label: '90000 00002', url: 'tel:9000000002' },
    ]);
    expect(toPhoneLinks('+91 22 0000 0000')).toEqual([{ label: '+91 22 0000 0000', url: 'tel:+912200000000' }]);
    expect(toPhoneLinks('022 0000 0000, n/a')).toEqual([{ label: '022 0000 0000', url: 'tel:02200000000' }]);
    expect(toPhoneLinks('')).toEqual([]);
    expect(toPhoneLinks(null)).toEqual([]);
  });

  it('builds a mailto link only for a plausible address', () => {
    expect(toMailUrl(' info@example.org ')).toBe('mailto:info@example.org');
    expect(toMailUrl('not an email')).toBeNull();
    expect(toMailUrl(null)).toBeNull();
  });

  it('builds an Apple Maps link from coordinates or an address', () => {
    expect(toMapsUrl('1 Sample Road, Mumbai', 19.076, 72.8777)).toBe(
      'https://maps.apple.com/?ll=19.076,72.8777&q=1%20Sample%20Road%2C%20Mumbai',
    );
    expect(toMapsUrl('1 Sample Road', null, null)).toBe('https://maps.apple.com/?q=1%20Sample%20Road');
    expect(toMapsUrl(null, 19.076, 72.8777)).toBe('https://maps.apple.com/?ll=19.076,72.8777');
    expect(toMapsUrl('  ', null, null)).toBeNull();
  });

  it('builds an App Store review link only from a numeric App Store ID', () => {
    expect(toAppStoreReviewUrl('1234567890')).toBe('https://apps.apple.com/app/id1234567890?action=write-review');
    expect(toAppStoreReviewUrl(' id1234567890 ')).toBe('https://apps.apple.com/app/id1234567890?action=write-review');
    expect(toAppStoreReviewUrl('')).toBeNull();
    expect(toAppStoreReviewUrl(undefined)).toBeNull();
    expect(toAppStoreReviewUrl('https://evil.example')).toBeNull();
    expect(toAppStoreReviewUrl('12')).toBeNull();
  });

  it('recognises how a free-text contact can be opened', () => {
    expect(toContactLink(' dev@example.org ')).toEqual({ kind: 'email', url: 'mailto:dev@example.org' });
    expect(toContactLink('https://example.org/contact')).toEqual({ kind: 'web', url: 'https://example.org/contact' });
    expect(toContactLink('+91 22 0000 0000')).toEqual({ kind: 'phone', url: 'tel:+912200000000' });
    expect(toContactLink('Ask at the masjid office')).toBeNull();
    expect(toContactLink('javascript:alert(1)')).toBeNull();
    expect(toContactLink(null)).toBeNull();
  });
});

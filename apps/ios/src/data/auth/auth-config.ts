import { isPublishableKey } from './supabase-auth';

export interface SupabaseAuthConfig {
  url: string;
  publishableKey: string;
}

/**
 * Reads the Supabase project address and its publishable (anon) key. They are
 * used to read published content, to sign a phone up for pushes, and for
 * admin sign-in and the admin tools.
 * Returns null when either is missing, when the address is not https, or when
 * the key is not a publishable one: a secret or service-role key must never be
 * used from the app, so it is treated as "not configured".
 */
export function readSupabaseAuthConfig(
  url: string | undefined,
  key: string | undefined,
): SupabaseAuthConfig | null {
  const trimmedUrl = url?.trim().replace(/\/+$/, '') ?? '';
  const trimmedKey = key?.trim() ?? '';
  if (!/^https:\/\/[^\s/]+/i.test(trimmedUrl) || !isPublishableKey(trimmedKey)) {
    return null;
  }
  return { url: trimmedUrl, publishableKey: trimmedKey };
}

export function getSupabaseAuthConfig(): SupabaseAuthConfig | null {
  return readSupabaseAuthConfig(
    process.env.EXPO_PUBLIC_SUPABASE_URL,
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

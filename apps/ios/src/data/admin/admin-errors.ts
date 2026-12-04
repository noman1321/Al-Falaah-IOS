import { ApiError, NetworkError } from '../api/http';
import { AuthError } from '../auth/supabase-auth';

export type AdminFailureKind =
  /** The sign-in is no longer valid: the admin must sign in again. */
  | 'signed-out'
  /** Signed in, but this account is not an active admin for this masjid. */
  | 'not-authorized'
  /** Signed in as an admin whose role does not allow this action. */
  | 'forbidden'
  | 'offline'
  | 'validation'
  | 'other';

export interface AdminFailure {
  kind: AdminFailureKind;
  /** One or more lines that can be shown to the administrator as they are. */
  message: string;
}

const NOTHING_SAVED = 'The request could not be completed. Nothing was saved. Please try again.';

/**
 * Turns anything thrown by the admin client or the session into a plain
 * message. A sentence is shown as it is only when the masjid's own database
 * functions wrote it; anything technical from Supabase is replaced.
 */
export function describeAdminError(error: unknown): AdminFailure {
  if (error instanceof AuthError) {
    if (error.kind === 'session_expired') {
      return { kind: 'signed-out', message: error.message };
    }
    return { kind: error.kind === 'offline' ? 'offline' : 'other', message: error.message };
  }
  if (error instanceof NetworkError) {
    return {
      kind: 'offline',
      message:
        "The masjid's online service could not be reached. Nothing was saved. Check your connection and try again.",
    };
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return { kind: 'signed-out', message: 'Your sign-in has expired. Please sign in again.' };
    }
    const readable = error.hasReadableMessage && error.message.trim() !== '';
    if (error.status === 403) {
      return {
        kind: 'forbidden',
        message: readable ? error.message : 'Your admin role does not allow this action.',
      };
    }
    if (error.status === 429) {
      return { kind: 'other', message: 'Too many changes in a short time. Wait a minute and try again.' };
    }
    if (!readable) {
      return { kind: 'other', message: NOTHING_SAVED };
    }
    return { kind: error.status === 422 || error.status === 400 ? 'validation' : 'other', message: error.message };
  }
  return { kind: 'other', message: 'Something went wrong. Please try again.' };
}

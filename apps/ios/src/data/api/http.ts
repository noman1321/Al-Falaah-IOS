/**
 * The two ways a request to the masjid's Supabase project can fail. Screens
 * treat them differently:
 * - `NetworkError`: the request never got an answer (offline, timeout).
 * - `ApiError`: an answer arrived, and it was an error.
 */

export const DEFAULT_TIMEOUT_MS = 15_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class NetworkError extends Error {
  constructor(message: string = "The masjid's online service could not be reached.") {
    super(message);
    this.name = 'NetworkError';
  }
}

export class ApiError extends Error {
  /** HTTP status of the answer. */
  readonly status: number;
  /**
   * A short machine-readable reason: `validation_error` and the like from the
   * masjid's own database functions, or whatever Supabase sent (for example
   * `PGRST202` or `42501`).
   */
  readonly code: string;
  /**
   * True only when `message` was written for people by the masjid's own
   * database functions. Every other message is technical and must not be
   * shown on screen.
   */
  readonly hasReadableMessage: boolean;

  constructor(status: number, code: string, message: string, hasReadableMessage: boolean = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.hasReadableMessage = hasReadableMessage;
  }
}

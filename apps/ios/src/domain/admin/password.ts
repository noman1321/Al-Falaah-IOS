/** The shortest admin password the app accepts. The backend and Supabase enforce their own limits too. */
export const MIN_PASSWORD_LENGTH = 12;

/** Returns the problem with a new password, or null when it can be sent. */
export function checkNewPassword(password: string, confirmation: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > 72) {
    return 'Use 72 characters or fewer.';
  }
  if (password !== confirmation) {
    return 'The two passwords do not match.';
  }
  return null;
}

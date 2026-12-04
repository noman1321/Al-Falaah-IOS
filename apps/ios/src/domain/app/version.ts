function parseVersion(version: string): number[] | null {
  const trimmed = version.trim();
  if (!/^\d+(\.\d+)*$/.test(trimmed)) {
    return null;
  }
  return trimmed.split('.').map(Number);
}

/**
 * True when `candidate` is a higher dotted version than `current`
 * (`1.10.0` is newer than `1.9.3`). Unparseable versions are never newer.
 */
export function isNewerVersion(candidate: string | null, current: string | null): boolean {
  if (!candidate || !current) {
    return false;
  }
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) {
    return false;
  }
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) {
      return left > right;
    }
  }
  return false;
}

export interface UpdateNoticeInput {
  enabled: boolean;
  title: string | null;
  latestAppVersion: string | null;
  currentAppVersion: string | null;
}

/**
 * Whether to show the committee-configured update notice. With a latest
 * version set, the notice is hidden once the installed app is up to date.
 */
export function shouldShowUpdateNotice(input: UpdateNoticeInput): boolean {
  if (!input.enabled || !input.title?.trim()) {
    return false;
  }
  if (!input.latestAppVersion) {
    return true;
  }
  return isNewerVersion(input.latestAppVersion, input.currentAppVersion);
}
